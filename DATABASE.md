# Database

PostgreSQL, accessed through Prisma 7 with the `pg` driver adapter. Models are
PascalCase; tables are snake_case via `@@map`.

## A note on the name `Session`

The Auth.js Prisma adapter requires models named exactly `User`, `Account`,
`Session` and `VerificationToken`. `Session` therefore belongs to Auth.js, and
the domain concept - a planning meeting - is modelled as **`PlanningSession`**.
This removes the ambiguity that would otherwise exist in every query and every
conversation about "the session".

---

## Entity relationships

```
User ──< TeamMember >── Team
 │                       │
 │                       └──< PlanningSession >── SessionResult (1:1)
 │                                 │
 │                                 ├──< Story ──< VoteRound ──< Vote >── User
 │                                 │      └── currentStory (1:1, back-pointer)
 │                                 ├──< SessionParticipant >── User
 │                                 └──< SessionEvent
 │
 ├──< Notification
 ├──< AuditLog
 ├──< Account / Session         (Auth.js)
 └──< Integration >── Team
```

---

## Tables

### `users`

| Column                   | Notes                                                                                              |
| ------------------------ | -------------------------------------------------------------------------------------------------- |
| `email`                  | Unique, **nullable** - guests have none. Postgres treats NULLs as distinct, so many guests coexist |
| `passwordHash`           | Argon2id. Null for guests and OAuth-only accounts                                                  |
| `globalRole`             | `ADMIN` \| `MEMBER`                                                                                |
| `isGuest`                | A guest is an ordinary row, so votes and participants keep clean non-null foreign keys             |
| `isActive`               | Deactivation is reversible and takes effect on the next request                                    |
| `image`, `emailVerified` | Named for the Auth.js adapter contract                                                             |

Indexed on `(isGuest, createdAt)` for guest pruning and on `globalRole` for the
admin list.

### `teams` / `team_members`

`team_members` is unique on `(teamId, userId)` - one membership per person per
team - and indexed on `userId` for "my teams". Deleting a team **does not**
delete its sessions: `planning_sessions.teamId` is `ON DELETE SET NULL`, so
history survives a reorganisation.

### `planning_sessions`

| Column                                  | Why it exists                                                                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `code`                                  | Unique, `ABC-234`. The thing people type                                                                                                   |
| `scaleValues String[]`                  | The actual card faces, **denormalised from `scaleType`**. If a preset is ever changed, historic sessions keep meaning what they meant      |
| `passwordHash`                          | Optional. Only `hasPassword` is ever exposed                                                                                               |
| `currentStoryId`                        | Unique FK, `ON DELETE SET NULL` - the "what are we looking at" pointer                                                                     |
| `timerStartedAt` + `timerAccumulatedMs` | Elapsed time is banked on pause rather than ticked, so the value survives restarts and every client renders the same number                |
| `eventSeq`                              | Per-session monotonic counter. See below - this column is load-bearing                                                                     |
| `isDemo`                                | Marks the seeded walkthrough session                                                                                                       |
| `pushEstimates`                         | Whether finishing the session writes the agreed estimates back to the tracker. Off by default: it writes to a third party, so it is opt-in |
| `view`                                  | Which room layout renders. Fixed at creation - switching mid-vote would move every card on every screen at once                            |

Indexed on `(teamId, createdAt)`, `(createdById, createdAt)` and
`(status, createdAt)` - the three ways sessions are listed.

#### `eventSeq` is the concurrency primitive

Every mutation allocates its sequence number with:

```sql
UPDATE planning_sessions SET "eventSeq" = "eventSeq" + 1
 WHERE id = $1 RETURNING "eventSeq"
```

That takes a row lock, so writers to one session serialise. Two properties fall
out, and the application depends on both: sequence numbers are **gap-free and
ordered by commit time** (which makes SSE replay exact), and **state
transitions cannot race** (the second moderator to click _Reveal_ observes the
first one's result and gets a clean 409).

### `session_participants`

Unique on `(sessionId, userId)`. `leftAt` is nulled on rejoin rather than
inserting a duplicate row. `lastSeenAt` drives presence, and is indexed as
`(sessionId, lastSeenAt)` because the eligible-voter count filters on it.

### `stories`

| Column                                    | Notes                                                                                                                                                           |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `position Float`                          | **Fractional ordering.** A story dropped between two others is written at the midpoint, so a drag rewrites one row rather than renumbering the backlog          |
| `externalKey`                             | Unique per session, so importing the same Jira issue twice is impossible                                                                                        |
| `status`                                  | `PENDING → VOTING → REVEALED → ESTIMATED`, or `SKIPPED`                                                                                                         |
| `finalEstimate` + `finalNumericEstimate`  | The card face and its numeric projection. The projection is null for `?`, infinity and t-shirt sizes, which keeps them out of averages                          |
| `votingStartedAt`, `estimationDurationMs` | Per-story timing for analytics                                                                                                                                  |
| `integrationId`                           | The connection a story was imported through, so its estimate can go back the way it came. `ON DELETE SET NULL`: disconnecting a tracker must not delete stories |
| `estimatePushedAt`                        | When the estimate reached the tracker. Compared against `finalizedAt` to tell "already written" from "written, then re-voted"                                   |

Positions are only renumbered when repeated midpoint splits exhaust float
precision, which `reorderStory` detects and handles.

### `vote_rounds`

Unique on `(storyId, roundNumber)`. **A re-vote opens a new round rather than
clearing the old one**, which is what preserves "round 1 was 3/5/8/13, round 2
was 5/5/8/5".

Statistics (`average`, `median`, `minValue`, `maxValue`, `consensus`,
`distribution`) are computed **once, at reveal**, and stored. A historic round
therefore never changes its numbers because the maths was later improved.

`state` is `VOTING → REVEALED → CLOSED`. Note that `CLOSED` alone does not mean
"was seen": a round closed by skipping a story has no `revealedAt` and stays
hidden permanently, while a round closed by finalising does have one and stays
visible. The serializer keys on `revealedAt` for exactly this reason.

### `votes`

Unique on `(roundId, userId)` - **a person holds at most one vote per round**,
so changing your mind updates in place and voting twice is impossible at the
schema level, not merely in code.

### `session_results`

1:1 with a session, written when it completes. History and analytics read this
row instead of walking every round of every story - and, more importantly, the
figures reported for a past session never change afterwards.

### `session_events`

The realtime log. Unique and indexed on `(sessionId, seq)`; that index serves
both the replay query (`seq > cursor`) and the uniqueness guarantee. `payload`
is JSON and is **viewer-independent by contract** - one row is replayed to
every participant, so it can never hold a vote value.

### `audit_logs`

`action` is a String rather than an enum: audit vocabulary grows often, and
requiring a migration per new action would push people towards reusing an
ill-fitting one. Type safety comes from the `AuditAction` union in
`lib/audit/actions.ts`. Indexed on `(actorId, createdAt)`,
`(entityType, entityId)`, `sessionId` and `createdAt`.

### `integrations`

Third-party credentials. `encryptedToken` holds AES-256-GCM ciphertext; the
plaintext never leaves the server.

### `notifications` / `app_settings`

In-app notifications indexed on `(userId, readAt, createdAt)` for the unread
badge; settings are a key/JSON store for the admin panel.

---

## Cascade rules

| Parent removed  | Effect                                                                                                                                                                                          |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| User            | Their sessions, votes, participations, notifications and OAuth accounts cascade. Audit entries, teams they created and stories they were assigned **set null** - the record survives the person |
| Team            | Members and integrations cascade; **sessions set null** so history is kept                                                                                                                      |
| PlanningSession | Stories, participants, events and the result cascade                                                                                                                                            |
| Story           | Its rounds, and their votes, cascade                                                                                                                                                            |

The general rule: _transactional_ data cascades, _historical_ data is preserved
by setting the reference null.

---

## Migrations

```bash
pnpm db:migrate            # create + apply in development
pnpm db:deploy             # apply in production
pnpm db:reset              # drop, re-migrate, re-seed (development only)
```

Migrations run over `DIRECT_DATABASE_URL` (see `prisma.config.ts`): the
advisory locks and DDL that Prisma Migrate needs do not work through a
transaction-mode pooler.

> Prisma 7 refuses destructive commands invoked by an AI agent without explicit
> human consent. That is intentional - if you are directing an agent and it
> reports being blocked on `migrate reset`, that is the guard working.

## Seed data

`pnpm db:seed` builds an instance that looks like a team three sprints in: two
teams, five people, finished sessions with real multi-round vote history, one
session mid-flight and one waiting to start. Dashboard, history and analytics
are meaningless against an empty database, and "does this look right?" is hard
to answer with a single row. The seed is idempotent.
