# Architecture

## The shape of it

```
Browser
  │  REST for every mutation ─────────────┐
  │  SSE for every update ────────────┐   │
  ▼                                   │   ▼
app/                        app/api/…/stream      app/api/…
  route groups, server            (read-only)     (thin handlers)
  components, no logic                │              │
                                      │              ▼
                                      │        lib/services/…
                                      │        business logic, transactions
                                      │              │
                                      └──────────────┤
                                                     ▼
                                              PostgreSQL (Prisma)
                                              + session_events log
```

Four layers, and the rule that keeps them honest: **a route handler may not
contain business logic, and a component may not contain either.**

| Layer              | Location                                                          | Responsibility                                 | May not                                                                         |
| ------------------ | ----------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------- |
| Pages & components | `src/app`, `src/components`                                       | Render; call the API                           | Query the database for anything but a read on a server page; decide permissions |
| Route handlers     | `src/app/api`                                                     | Parse, authorize, delegate, serialise          | Contain business rules                                                          |
| Services           | `src/lib/services`                                                | Transactions, state transitions, events, audit | Know about HTTP                                                                 |
| Pure domain        | `src/lib/estimation`, `session/state-machine`, `auth/permissions` | Rules and maths                                | Touch I/O                                                                       |

The bottom layer is pure on purpose: it is the part where being wrong is
expensive, and being pure is what makes it exhaustively testable in
milliseconds.

## Module map

```
src/
  app/
    (auth)/            login, register            - no chrome
    (app)/             dashboard, sessions, teams, analytics, history,
                       settings, admin            - shared shell + nav
    join/              invite links and code entry (public)
    session/[code]/    the room, and its summary  - minimal chrome
    api/               route handlers, one file per endpoint
  components/
    planning-poker/    PokerCard, PokerTable, VotePanel, ParticipantList,
                       StoryCard, StoryList, RevealPanel, ConsensusPanel,
                       SessionTimer, SessionControls, ConnectionIndicator
    dashboard/ sessions/ teams/ admin/ settings/ analytics/ layout/ auth/
    ui/                design-system primitives
  hooks/
    use-session-stream    owns the EventSource, the cache and the heartbeat
    use-session-actions   room mutations
  lib/
    api/               route() wrapper, errors, actor resolution, rate limiting
    auth/              permissions (pure), password, guests, constants, codes
    audit/             action vocabulary and writers
    crypto/            AES-256-GCM for third-party tokens
    estimation/        scales and statistics (pure)
    realtime/          event model, publisher, subscriber, SSE stream, presence
    services/          session, story, vote, team, user, analytics, summary
    session/           DTOs, serialisation/redaction, snapshot, state machine
    validation/        Zod schemas shared with the forms
  integrations/
    jira/              client, service, mapper, behind IssueTrackerProvider
```

---

## The decisions that shaped it

### Why the domain core is pure

`estimation`, `state-machine` and `permissions` have no imports outside
themselves. Consensus rules, median maths and "may this person reveal?" are the
places where a subtle bug is both easy to write and hard to notice, so they are
the places that get exhaustive unit tests. Purity is what makes that cheap.

### Why every session mutation takes a row lock

Planning poker is full of races that happen in real meetings: two moderators
clicking _Reveal_, someone voting as the round resets, _Next story_ pressed
twice. Rather than defending against each one, every mutation runs inside
`withSessionLock` (`SELECT … FOR UPDATE` on the session row).

Concurrent writes **to the same session** queue up and each observes the
previous one's committed result. Different sessions never block each other, and
contention only exists between people in the same meeting - a handful of clicks
per minute. Two consequences fall out of the same lock:

- state transitions serialise, so the loser of a race gets a clean `409`
  instead of corrupting the round;
- event sequence numbers are gap-free and ordered by commit, which is what
  makes SSE replay exact.

Transitions are _also_ written as conditional updates (`updateMany` with a
`where` on the expected state) so that a stale request affects zero rows rather
than silently overwriting.

### Why hidden voting lives in one function

`serializeRound` is the only path that turns a stored vote into a wire value,
and it returns `votes: null` unless the round has been revealed. Every
read - the snapshot endpoint, the exports, the summary - goes through it.

The realtime layer is designed to preserve that. Event payloads are
_viewer-independent_ (one row is replayed to everybody), so they can never
carry a vote value; `VOTE_SUBMITTED` says `{userId, voteCount}` and nothing
more. Structural events tell the client to re-read the snapshot rather than
patching it locally, which keeps redaction on the server instead of duplicating
it into the reducer.

### Why SSE and not WebSockets

WebSockets would need a process that holds connections, which rules out the
serverless deployment target. SSE is one-way, which is all the server actually
needs: mutations already travel over REST, where validation and authorization
live. See [REALTIME.md](./REALTIME.md) for how the sharp edges are handled.

### Why guests are ordinary user rows

A guest is a `users` row flagged `isGuest`, not a parallel identity type. Votes,
participants and audit entries keep simple non-null foreign keys, and no query
needs a special case for "a participant who isn't a user". Guests have no email
and no password, so the row cannot be signed into again.

### Why the estimation scale is denormalised onto the session

`PlanningSession.scaleValues` stores the actual card faces rather than only the
scale's name. If the built-in Fibonacci preset is ever changed, sessions
estimated last quarter keep meaning what they meant at the time.

### Why session results are frozen

When a session completes, `computeSessionResult` writes a `session_results`
row. History and analytics read that row. A past session's reported average
therefore never changes because the statistics code was improved afterwards.

### Why closing a session can set an estimate nobody chose

Completion first runs `autoEstimateUnfinishedStories`. A story that was voted
on and revealed, and then left behind when the room moved on, would otherwise
finish counted as neither estimated nor skipped: absent from the average, and
absent from the consensus rate's denominator - so a session where that happened
to every story reported 0% consensus while its own table listed rows that had
agreed unanimously.

Such a story now takes the card `suggestEstimate` points at, recorded with no
`finalizedById`. That null is the record that no person chose it, and it is
what the summary reads to label the number `auto`. Three limits keep it honest:
it runs only at completion, so a live session is never raced to a decision the
moderator is still making; only revealed rounds are read, because unrevealed
cards stay secret; and a skipped story stays skipped and stays empty, because
skipping is a decision rather than an omission.

### Why authorization re-reads the database

The JWT carries identity only. `requireActor` re-reads the user row on every
authorized request, so deactivating an account or revoking admin takes effect
immediately rather than when the token expires. It costs one primary-key
lookup.

---

## State machine

Pure, in `lib/session/state-machine.ts`, and consulted before every mutation.

```
WAITING ──start──▶ VOTING ──(everyone voted)──▶ READY_TO_REVEAL
                     │                                │
                     └──────────── reveal ────────────┴──▶ REVEALED
                                                             │
                        re-vote (opens a new round) ◀────────┤
                                                             ▼
                                                         FINALIZED
                                                             │
                                            reopen ──────────┘

WAITING | VOTING | READY_TO_REVEAL | REVEALED ── skip ──▶ SKIPPED
```

`READY_TO_REVEAL` is **derived, never stored** - it is a function of how many
eligible voters there are, and a participant closing their laptop changes the
answer. A stored flag would go stale the moment they did.

Rejections carry a sentence written for the moderator ("Reveal the votes before
setting a final estimate"), which the API returns as the `409` body.

The session itself has a second, smaller machine:
`DRAFT → ACTIVE ⇄ PAUSED → COMPLETED`, with `CANCELLED` reachable from any
non-terminal state. `COMPLETED` and `CANCELLED` are terminal: a finished
session is a historical record.

---

## State management on the client

Four kinds of state, kept apart:

| Kind           | Where                 | Example                                   |
| -------------- | --------------------- | ----------------------------------------- |
| Server state   | TanStack Query        | the session snapshot                      |
| Realtime state | `useSessionStream`    | connection status, event cursor           |
| UI state       | local `useState`      | which tab is open, the unsent card choice |
| Form state     | react-hook-form + Zod | the create-session form                   |

There is no global store. The room has exactly one query key
(`['session', id]`), one hook that owns the `EventSource`, and one hook that
owns the mutations - so there is one place to look when the screen is wrong.

---

## Extending it

**A new estimation scale** - add it to `ESTIMATION_SCALES` in
`lib/estimation/scales.ts` and to the `EstimationScaleType` enum. Nothing else
needs to know: sessions store their own card faces.

**A new realtime event** - add the enum value, its payload type in
`realtime/events.ts`, and a `patch`/`resync` decision in
`EVENT_SYNC_STRATEGY`. The reducer's `default` branch resyncs, so forgetting
the last step degrades to a refetch rather than a silent drop.

**A new issue tracker** - implement `IssueTrackerProvider` in
`integrations/`. Jira is one implementation of that interface, not a special
case wired into the UI.
