# Security

## The rules this application must not break

| #   | Rule                                                           | Enforced by                                                                  |
| --- | -------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1   | Nobody sees another person's vote before the reveal            | `serializeRound`; event payloads carry no values                             |
| 2   | Nobody votes on someone else's behalf                          | Votes are keyed `(roundId, userId)` from the session, never from the request |
| 3   | Only a moderator reveals, resets, re-votes, finalises or skips | `canModerateSession`, checked in every service                               |
| 4   | A finalised estimate is not changed silently                   | Reopening is an explicit moderator action, audited, and opens a new round    |
| 5   | Nobody reads a session they are not part of                    | `canViewSession` on the snapshot, stream, summary and export                 |
| 6   | A completed session is immutable                               | Permission predicates return false for `COMPLETED`/`CANCELLED`               |

Each has at least one test asserting the negative case
(`tests/integration/authorization.test.ts`, `tests/unit/vote-secrecy.test.ts`).

---

## Hidden voting

The product's central promise, so it is worth being precise about where it
lives.

**It is a property of the server, not of the UI.** `serializeRound` in
`lib/session/serialize.ts` is the only function that turns a stored vote into a
wire value:

```ts
votes: isRevealed ? serializeRevealedVotes(...) : null,
statistics: isRevealed ? calculateRoundStatistics(...) : null,
```

Statistics are withheld too, not just raw values - an average plus a count is
enough to derive a missing vote.

The single exception is the viewer's own card (`myVote`), so their selection
survives a reload.

`wasRevealed` keys on `revealedAt`, not on the round's state. A round is also
`CLOSED` once the estimate is finalised, and the team must still see the cards
that produced it; a round closed _without_ being revealed (the story was
skipped mid-vote) has no `revealedAt` and stays hidden forever.

**The realtime layer preserves this by construction.** One `session_events` row
is replayed to every participant, so payloads must be viewer-independent -
which means they cannot contain a vote value even in principle.
`VOTE_SUBMITTED` carries `{roundId, userId, voteCount, eligibleVoterCount}`.

**Anonymous voting** additionally drops the identities _and_ sorts the revealed
list by card value. Leaving insertion order would let anyone who watched the
"voted" ticks re-attach names to values.

---

## Authentication

- **Argon2id** (`@node-rs/argon2`) at OWASP parameters: 19 MiB memory, 2
  iterations, 1 thread.
- **Timing equalisation.** A sign-in for an unknown address still performs a
  hash (`fakeVerifyPassword`), so response timing does not disclose which
  addresses are registered.
- **Uniform failure messages.** Wrong password, unknown account and deactivated
  account all produce the same sentence. The deactivated check runs _after_ the
  hash comparison so it is not distinguishable by timing either.
- **Registration** returns the same conflict message whatever the reason, so it
  is not an "is this person a colleague?" oracle.
- **Sessions** are JWTs in httpOnly, SameSite=Lax cookies, marked Secure in
  production, 30-day expiry.

### Identity vs authorization

The token proves _who_. It never grants _what_. `requireActor` re-reads the
user row on every authorized request, so:

- deactivating an account revokes access immediately;
- removing admin takes effect immediately;
- a deleted user's token stops working immediately.

Cost: one primary-key lookup.

### Middleware is not the security boundary

`src/middleware.ts` redirects anonymous visitors for the sake of UX. It sees
only a URL and a decoded token - it cannot know whether _this_ person may read
_this_ session. Every page and every API route authorizes independently, and
the admin page uses `notFound()` rather than a redirect so it does not confirm
its own existence.

---

## Authorization model

Pure predicates in `lib/auth/permissions.ts`, used by the server to decide and
by the client only to decide what to _render_.

| Role      | Can                                                                                       |
| --------- | ----------------------------------------------------------------------------------------- |
| Admin     | Administer users, teams and settings; view, export and delete any session                 |
| Team lead | Manage their team's membership and details                                                |
| Moderator | Everything in the room: reveal, reset, re-vote, finalise, skip, navigate, timer, complete |
| Voter     | Vote, change their vote before the reveal, see results                                    |
| Observer  | Watch. Never vote                                                                         |
| Guest     | Vote in the one session they joined. Owns nothing                                         |

**Admin scope is deliberately narrow.** An application admin can list, see,
export and delete any session because they administer the product - but they
cannot seize the moderator controls of a meeting they are not part of. That
would let them reveal votes in a session they were never invited to.

Listing every session is an explicit opt-in (`scope=all`), refused with `403`
for anyone else rather than quietly narrowed, and every deletion is written to
the audit log with the session's name and code before the row disappears.

Two invariants protect against lockout: a team cannot lose its last lead, and
the instance cannot lose its last administrator.

Team invite links carry the invitation instead of the database holding it: a
team id and an expiry, signed with `AUTH_SECRET`. A valid token grants one
thing - membership of that team, as a MEMBER, to whoever is signed in when
they accept. It is never a login: the landing page asks an anonymous visitor
to register or sign in first, and a guest account is refused, because a guest
exists only for the session it joined. Accepting is a POST behind a button, so
following a link can never be what changes your memberships, and the token is
never written to the audit log.

The trade is that nothing is stored, so an invite cannot be revoked before it
expires. Seven days is therefore the whole of the control, and the link is as
shareable as whoever holds it chooses to make it - the same property the
session join link has.

Deleting a team is narrower than running one: a lead administers the team's
membership, but only the person who created it - or an admin - can delete it.
That right survives an empty team. A team you created stays on your list even
once you are not a member of it, so a team whose people are all gone can still
be cleared away by its creator rather than only by an admin, and the deletion
is written to the audit log with the team's name. The sessions it ran are kept:
their `teamId` is `ON DELETE SET NULL`, so history outlives the team.

---

## Input validation

Every endpoint declares Zod schemas for its body, query and params; the
`route()` wrapper parses before the handler runs, and a failure is a `422` with
field-level messages. The same schemas back the browser forms, so client
feedback and server enforcement cannot drift.

Two validations matter more than the rest:

- **A vote's card face must be on that session's own deck** (`isValidCardValue`).
  A crafted request cannot introduce a value the team never agreed to use.
- **A final estimate must likewise be a real card**, so the recorded number is
  always one the team could have voted for.

---

## Rate limiting

Fixed-window, keyed by user id where known and by IP otherwise - several
colleagues behind one office NAT should not exhaust each other's budget.

| Action                  | Limit        |
| ----------------------- | ------------ |
| Login / change password | 10 per 5 min |
| Register                | 20 per hour  |
| Join a session          | 20 per 5 min |
| Vote                    | 120 per min  |
| Other mutations         | 240 per min  |
| Export                  | 10 per min   |

In-memory by default. **On a serverless platform that is per-instance, which
means effectively no limit** - set `UPSTASH_REDIS_REST_URL` and
`UPSTASH_REDIS_REST_TOKEN` there. A limiter outage falls back to the local
counter and logs, rather than taking the app down.

---

## Data protection

- **Passwords** are hashed, never recoverable.
- **Session passwords** are hashed too. The API exposes only
  `settings.hasPassword`.
- **Jira API tokens** must be reversible to call the API, so they are encrypted
  at rest with AES-256-GCM (`lib/crypto/secret-box.ts`), versioned as
  `v1.<iv>.<tag>.<ciphertext>`. GCM gives tamper detection: a modified
  ciphertext fails to decrypt rather than silently returning garbage. Plaintext
  tokens are never returned by any endpoint.
- **`ENCRYPTION_KEY`** must be a base64 32-byte key. The environment validator
  rejects anything else at startup rather than writing unreadable tokens.
- **Whose tracker is whose.** A connection belongs to the person who made it,
  and to their team if they chose one. `/api/integrations` and the settings
  page list only those, administrators included, and using a connection is
  owner-or-team-member only: acting through someone else's token writes to
  Jira under their name, and no amount of local authority makes that anything
  but confusing in the tracker's own history. An administrator can see every
  connection and disconnect any of them from Admin → Trackers, where each row
  is attributed - see `tests/integration/integration-access.test.ts`.

---

## Audit log

Recorded in the same transaction as the change it describes, so the trail and
the change commit or roll back together.

**Deliberately never logged:** passwords or hashes, API tokens, and vote
values. A "vote submitted" entry records _that_ someone voted - the value would
otherwise sit in a table that outlives the reveal and defeats hidden voting.
There is a test asserting this.

---

## Error handling

`toErrorResponse` is the only thing that builds an error body. Known
`AppError`s carry a message written for the end user; anything else collapses
to a generic 500 while the real error is logged server-side. Stack traces,
table names and query fragments never reach the client. The route-level error
boundary shows a sentence and the digest, never `error.message`.

---

## Web platform

| Concern       | Handling                                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| SQL injection | Prisma parameterises everything; the few raw queries use tagged templates with bound values                                                      |
| XSS           | React escapes by default; no `dangerouslySetInnerHTML` anywhere                                                                                  |
| CSRF          | Auth.js CSRF tokens on auth routes; SameSite=Lax cookies; mutations are JSON-only, which browsers will not send cross-origin as a simple request |
| Clickjacking  | Set a frame-ancestors policy at your proxy or host                                                                                               |
| Secrets       | Environment only, validated at startup; `.env` is git-ignored                                                                                    |

---

## Known limitations

Stated plainly rather than left to be discovered:

- **No email verification.** Registration is open, which suits an internal
  tool on a private network. On a public host, put it behind SSO or switch to
  invite-only.
- **No CSP headers.** Add them at the proxy or in `next.config.ts` for your
  deployment; the app does not need `unsafe-inline` for scripts.
- **Guest rows accumulate.** `pruneStaleGuests` exists and removes guests older
  than a day who never joined anything; wire it to a scheduled job.
- **The in-memory rate limiter is per-instance.** See above.
