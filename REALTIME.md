# Real-time

Everyone in a room must see the same thing at the same time: who joined, who
has voted, when the cards flip. This document describes how that works, and -
more usefully - why each part is shaped the way it is.

## Transport: Server-Sent Events

Mutations already travel over REST, where validation, authorization and
transactions live. The only thing missing is a way for the server to say
"something changed". That is one-way, which is exactly what SSE is, and unlike
WebSockets it needs no process that holds connections - so the same code runs
on a long-lived server and on a serverless platform.

```
POST /api/sessions/:id/vote          GET /api/sessions/:id/stream?since=<seq>
        │                                        │
        ▼                                        ▼
  one transaction:                     1. authorize the viewer
   • mutate                            2. replay events with seq > cursor
   • allocate seq (row lock)           3. wait for a nudge, or time out
   • INSERT session_events             4. read again, emit, repeat
   • INSERT audit_logs                 5. close politely before the platform
   • pg_notify('…', {sessionId, seq})     does, asking the client to return
        │                                        ▲
        └──── delivered on COMMIT ───────────────┘
```

## The three sharp edges, and what handles them

### 1. A serverless platform will kill a long response

The stream closes **itself** after `REALTIME_STREAM_MAX_MS` (default 50 s,
comfortably under Vercel's 60 s Hobby limit), emitting a `retry` hint first.
The browser reconnects on a clean boundary instead of seeing a truncated
response, and replay makes the handoff lossless.

### 2. `LISTEN/NOTIFY` needs a session-level connection

A transaction-mode pooler silently drops `LISTEN` - no error, just no events.
The subscriber therefore dials `DIRECT_DATABASE_URL`.

Because that failure is silent, the URL is inspected rather than trusted
(`pooler-detection.ts`): a Neon `-pooler` host, Supabase's port 6543 or an
explicit `pgbouncer=true` causes the app to log an error and fall back to
polling, instead of holding a connection that will never deliver anything.
`effectiveRealtimeMode()` is what `/api/health` reports, so the downgrade is
visible.

Note that only the **listener** needs the direct endpoint. `pg_notify` is
issued from the ordinary pooled connection inside the mutation's transaction,
and is delivered to any session listening on that database - verified against
Neon.

### 3. `pg_notify` payloads cap at 8000 bytes

So the notification carries **only `{sessionId, seq}`** - a pointer, not the
data. The stream then reads the authoritative rows. There is no payload size
limit to design around, and a listener can never act on a stale copy.

## One LISTEN connection per process

Opening a Postgres connection per open stream would exhaust the connection
limit as soon as a few people opened a room. Instead a single `pg` client per
process holds the `LISTEN` and fans out in-process to every subscriber
(`lib/realtime/subscriber.ts`). It reconnects with exponential backoff, and on
reconnect it wakes every stream, because notifications may have been missed
while it was down.

## Why a missed notification cannot lose data

Consumers never receive data from the notification - only a nudge. Every wake
does the same thing: read `session_events WHERE seq > cursor`. And the loop
wakes on a timer as well as on `NOTIFY`. So a dropped, duplicated or delayed
notification can only affect **latency**, never correctness. That property is
what lets the poll fallback be a drop-in replacement.

## Reactions are the exception

Everything above rests on one rule: a notification is a pointer, and the
stream reads the authoritative row. Reactions break that rule, and they are
the only thing that does.

An emoji thrown across the table has no row. `publishReaction` fires
`pg_notify` on a channel of its own with the payload inside it, the
subscriber hands it to the open streams, and each stream writes a frame
**with no `id:`** - so it never advances `Last-Event-ID` and cannot be
mistaken for an event. Nothing is stored, nothing is replayed, and somebody
who arrives a minute later never knows it happened.

Three consequences, all deliberate:

- **A lost notification loses the reaction.** Acceptable for a wave, absurd
  for a vote - which is precisely why votes are events and reactions are not.
- **Reactions do not work in `poll` mode.** There is no notification to carry
  them and no row for a poll to find. `reactionsSupported()` says so, the
  snapshot passes it to the room as `reactionsEnabled`, and the tray is absent
  rather than broken. `/api/health` already reports the effective mode, so
  "why can nobody react" has a visible answer.
- **The set of emoji is closed.** The server validates against the tray
  instead of sanitising free text: free text delivered to everybody’s screen
  is a graffiti wall, not a reaction.

The sender does not wait for any of that. `sendReaction` mints a uuid, draws
the emoji locally and only then posts it; the server uses the id it was given,
so the frame that comes back carries the same one and `pileUp` recognises it
as a reaction already on screen rather than a second one. A failed post takes
the emoji back off. Everyone else still sees it at the speed of the stream -
tens of milliseconds against a local database, a few hundred against a managed
one in another region - but the person who threw it sees it immediately, which
is the only latency they can feel.

## Sequence numbers

`seq` is allocated inside the mutation's transaction with:

```sql
UPDATE planning_sessions SET "eventSeq" = "eventSeq" + 1
 WHERE id = $1 RETURNING "eventSeq"
```

That statement takes a row lock, so writers to the same session serialise. Two
things follow, and both matter:

- **Gap-free, commit-ordered.** A global sequence would let transaction B
  commit before transaction A even though A took the lower number, and a reader
  polling `seq > n` would skip A forever. Per-session allocation under a lock
  cannot do that.
- **Exact replay.** The client sends its last `seq` as `Last-Event-ID`; the
  server replays strictly after it. Nothing is missed and nothing is repeated.

## Event catalogue

| Event                                                        | Payload                                          | Client |
| ------------------------------------------------------------ | ------------------------------------------------ | ------ |
| `USER_JOINED`                                                | `userId, name, role`                             | resync |
| `USER_LEFT`                                                  | `userId`                                         | resync |
| `PRESENCE_UPDATED`                                           | `userId, lastSeenAt`                             | patch  |
| `VOTE_SUBMITTED`                                             | `roundId, userId, voteCount, eligibleVoterCount` | patch  |
| `VOTE_RETRACTED`                                             | `roundId, userId, voteCount, eligibleVoterCount` | patch  |
| `ALL_VOTED`                                                  | `roundId, voteCount`                             | patch  |
| `VOTES_REVEALED`                                             | `roundId, storyId`                               | resync |
| `VOTES_RESET`                                                | `roundId, storyId`                               | resync |
| `REVOTE_STARTED`                                             | `storyId, roundId, roundNumber`                  | resync |
| `ESTIMATE_FINALIZED`                                         | `storyId, finalEstimate`                         | resync |
| `STORY_CHANGED`                                              | `storyId \| null`                                | resync |
| `STORY_CREATED` / `STORY_UPDATED` / `STORY_DELETED`          | `storyId`                                        | resync |
| `STORIES_REORDERED`                                          | `storyIds[]`                                     | resync |
| `STORY_SKIPPED`                                              | `storyId`                                        | resync |
| `TIMER_UPDATED`                                              | `running, accumulatedMs, startedAt`              | resync |
| `SETTINGS_UPDATED` / `SESSION_STARTED` / `SESSION_COMPLETED` | `{}`                                             | resync |

**Note what `VOTE_SUBMITTED` does not contain.** Event rows are replayed to
every participant, so a payload can never hold anything viewer-specific - and a
vote value is the most viewer-specific thing in the product. The absence of
that field is the feature.

### patch vs resync

`patch` events are the high-frequency ones (voting, presence) and carry enough
to update the cache directly. Everything structural is `resync`: the client
re-reads the snapshot so the server re-applies redaction.

That split is deliberate. Patching a reveal client-side would mean duplicating
`serializeRound`'s rules into the reducer, and the reducer runs in the browser
where they cannot be trusted. Resync keeps redaction in exactly one place, and
reveals happen once per story - the cost is invisible.

Resyncs are coalesced with a 120 ms debounce, so eight people joining at the
start of a meeting costs one refetch, not eight.

## Idempotency

The reducer is idempotent twice over:

1. Events with `seq <= snapshot.seq` are ignored outright, so replay after a
   reconnect costs nothing.
2. Payloads carry **absolute** values (`voteCount: 3`) rather than deltas
   (`+1`), so even a mis-ordered application converges on the truth.

Covered by `tests/unit/apply-event.test.ts`.

## Presence

Heartbeat-based, not socket-based: the client `POST`s to
`/api/sessions/:id/heartbeat` every 10 s, and presence is derived from the age
of `lastSeenAt`.

| Age    | Status          |
| ------ | --------------- |
| ≤ 25 s | 🟢 Connected    |
| ≤ 60 s | 🟡 Reconnecting |
| > 60 s | 🔴 Away         |

This behaves identically on a long-lived connection and on a host that
recycles streams every minute, and it survives the stream being down - which
is exactly when you want presence to still be right.

**Offline participants are excluded from the eligible-voter count.** Otherwise
one closed laptop would block the reveal for the whole team.

The heartbeat is deliberately cheap: it usually writes one column and emits no
event. An event is only emitted when the participant was actually considered
away, which is the only case where anyone's screen needs to change.

## Connection status

The client escalates rather than hammering:

| Status         | Meaning                                                   |
| -------------- | --------------------------------------------------------- |
| `connecting`   | First connection                                          |
| `connected`    | Live                                                      |
| `reconnecting` | Browser is retrying (the normal path after a handoff)     |
| `offline`      | Repeated failures; manual reopen with exponential backoff |

After three consecutive failures the hook stops trusting the browser's fixed
retry and reopens manually with backoff up to 30 s - so a genuinely dead
server is not hit every 500 ms.

## Testing it by hand

1. Open a session in two browsers, vote in one.
2. In the other, confirm a tick appears and no number does.
3. Kill the network on one tab (DevTools → Network → Offline) for ~30 seconds.
4. Restore it. The indicator returns to 🟢 and any votes cast while it was down
   appear immediately - they are replayed from the cursor, not lost.
