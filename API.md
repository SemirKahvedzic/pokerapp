# API

Every endpoint goes through one wrapper (`src/lib/api/handler.ts`) that parses
input with Zod, resolves the caller, applies rate limits and maps errors. Route
files therefore contain only "authorize, call a service, return".

## Conventions

**Authentication** is a session cookie. Unauthenticated requests to a protected
endpoint get `401`.

**Content type** is `application/json` unless stated. Malformed JSON is `400`.

**Status codes**

| Code | Meaning                                                                        |
| ---- | ------------------------------------------------------------------------------ |
| 200  | Success                                                                        |
| 201  | Created                                                                        |
| 204  | Success, no body                                                               |
| 400  | Malformed request                                                              |
| 401  | Not signed in                                                                  |
| 403  | Signed in, not allowed                                                         |
| 404  | Not found - also returned instead of 403 where existence itself is private     |
| 409  | Valid request, wrong state (an invalid transition, or someone got there first) |
| 422  | Validation failed; the body carries field-level messages                       |
| 429  | Rate limited; `Retry-After` is set                                             |
| 500  | Server error, deliberately generic                                             |

**Error body**

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Please check the highlighted fields.",
    "issues": [{ "path": "name", "message": "Give the session a name" }]
  }
}
```

`message` is written for a human and is safe to display. Stack traces and
internal detail never appear.

**Snapshots.** Most session mutations return the full `SessionSnapshotDto`, so
the caller does not need a follow-up read. That snapshot is redacted per
viewer - see [SECURITY.md](./SECURITY.md).

---

## Authentication

| Method | Path                      | Notes                                                                                  |
| ------ | ------------------------- | -------------------------------------------------------------------------------------- |
| `POST` | `/api/auth/register`      | `{name, email, password}` → `201`. The first account created becomes the administrator |
| `*`    | `/api/auth/[...nextauth]` | Auth.js: sign in, sign out, callbacks, CSRF                                            |

Sign-in uses the Auth.js `password` provider, or `guest` with
`{code, displayName, password?}`.

---

## Sessions

| Method   | Path                          | Notes                                                                                                                                                                                                                                    |
| -------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/sessions`               | `?status&teamId&search&page&pageSize&scope`. `scope=mine` (default) is what you created or joined; `scope=all` is every session, admin only                                                                                              |
| `POST`   | `/api/sessions`               | Create. `201` with a snapshot                                                                                                                                                                                                            |
| `GET`    | `/api/sessions/:id`           | The snapshot                                                                                                                                                                                                                             |
| `PATCH`  | `/api/sessions/:id`           | Settings. `409` if the scale is changed mid-round                                                                                                                                                                                        |
| `DELETE` | `/api/sessions/:id`           | Creator or admin. `204`                                                                                                                                                                                                                  |
| `GET`    | `/api/sessions/by-code/:code` | **Public.** Just enough for the join screen                                                                                                                                                                                              |
| `POST`   | `/api/sessions/:id/join`      | `{role?, password?}`                                                                                                                                                                                                                     |
| `POST`   | `/api/sessions/:id/leave`     | `204`                                                                                                                                                                                                                                    |
| `POST`   | `/api/sessions/:id/heartbeat` | Presence ping, every 10 s                                                                                                                                                                                                                |
| `POST`   | `/api/sessions/:id/reaction`  | `{emoji, toUserId?, id?}` → 204. Ephemeral: handed to whoever is connected and never stored. `id` is the sender's own uuid for it, echoed back so their optimistic copy is not drawn twice. 409 where the deployment cannot deliver them |
| `POST`   | `/api/sessions/:id/start`     | Moderator. `DRAFT → ACTIVE`                                                                                                                                                                                                              |
| `POST`   | `/api/sessions/:id/complete`  | Moderator. Computes and freezes the result                                                                                                                                                                                               |
| `POST`   | `/api/sessions/:id/timer`     | `{action: start\|pause\|reset}`                                                                                                                                                                                                          |
| `GET`    | `/api/sessions/:id/summary`   | The summary                                                                                                                                                                                                                              |
| `GET`    | `/api/sessions/:id/export`    | `?format=csv\|pdf`. Returns a file                                                                                                                                                                                                       |
| `GET`    | `/api/sessions/:id/stream`    | **SSE.** `?since=<seq>`; see [REALTIME.md](./REALTIME.md)                                                                                                                                                                                |

### `POST /api/sessions`

```json
{
  "name": "Sprint 42 Planning",
  "description": "Authentication and payments work",
  "teamId": "clx…",
  "scaleType": "FIBONACCI",
  "customScaleValues": ["1", "2", "3"],
  "password": null,
  "autoReveal": true,
  "allowObservers": true,
  "anonymousVoting": false,
  "allowGuests": true,
  "timerMode": "COUNT_UP",
  "perStorySeconds": null
}
```

`customScaleValues` is required when `scaleType` is `CUSTOM` and rejected as
ambiguous otherwise.

---

## Voting

All moderator-only unless noted. Each validates the transition against the
state machine and answers `409` with an explanation if it is not legal.

| Method   | Path                         | Notes                                                                                           |
| -------- | ---------------------------- | ----------------------------------------------------------------------------------------------- |
| `POST`   | `/api/sessions/:id/vote`     | **Any voter.** `{value}` - must be a card on this session's deck. Returns `{seq, autoRevealed}` |
| `DELETE` | `/api/sessions/:id/vote`     | **Any voter.** Withdraw before the reveal                                                       |
| `POST`   | `/api/sessions/:id/reveal`   | `409` if nobody has voted, or if already revealed                                               |
| `POST`   | `/api/sessions/:id/reset`    | Clear the round, keeping its number                                                             |
| `POST`   | `/api/sessions/:id/revote`   | Close the round and open the next one                                                           |
| `POST`   | `/api/sessions/:id/finalize` | `{estimate}` - must be a real card                                                              |
| `POST`   | `/api/sessions/:id/skip`     | Park the story                                                                                  |

Voting responses carry only a sequence number. **They never echo the value** -
the update reaches everyone through the stream, which cannot carry it either.

---

## Stories

| Method   | Path                                | Notes                                                   |
| -------- | ----------------------------------- | ------------------------------------------------------- |
| `GET`    | `/api/sessions/:id/stories`         | Summaries                                               |
| `POST`   | `/api/sessions/:id/stories`         | One story, or `{stories: [...]}` for a batch            |
| `POST`   | `/api/sessions/:id/stories/reorder` | `{storyId, toIndex}` - the server computes the position |
| `POST`   | `/api/sessions/:id/story`           | `{storyId}` or `{direction: next\|previous}`            |
| `PATCH`  | `/api/stories/:id`                  | Edit                                                    |
| `DELETE` | `/api/stories/:id`                  | Delete; the current-story pointer moves on              |
| `POST`   | `/api/stories/:id/duplicate`        | Copy without the tracker link                           |

Reordering deliberately takes an **index**, not a position: two people dragging
at once cannot interleave into an inconsistent list.

---

## Teams

| Method   | Path                             | Notes                                                   |
| -------- | -------------------------------- | ------------------------------------------------------- |
| `GET`    | `/api/teams`                     | Teams you are in or created; all of them for an admin   |
| `POST`   | `/api/teams`                     | `{name, description?, memberIds?}`. You become the lead |
| `GET`    | `/api/teams/:id`                 | One team with its members                               |
| `PATCH`  | `/api/teams/:id`                 | Lead or admin                                           |
| `DELETE` | `/api/teams/:id`                 | Creator or admin. Sessions survive                      |
| `POST`   | `/api/teams/:id/members`         | `{userId, role}`                                        |
| `PATCH`  | `/api/teams/:id/members/:userId` | `{role}`. `409` on demoting the last lead               |
| `DELETE` | `/api/teams/:id/members/:userId` | `409` on removing the last lead                         |
| `POST`   | `/api/teams/:id/invite`          | Lead or admin. Mints a signed 7-day invite path         |
| `POST`   | `/api/teams/invites/accept`      | `{token}`. Joins the team as a member                   |

---

## Users

| Method  | Path                     | Notes                                                       |
| ------- | ------------------------ | ----------------------------------------------------------- |
| `GET`   | `/api/users/me`          | Your profile                                                |
| `PATCH` | `/api/users/me`          | `{name?, image?}`                                           |
| `POST`  | `/api/users/me/password` | `{currentPassword, newPassword}`. Rate limited like a login |
| `GET`   | `/api/users/search`      | `?q=`. Directory for the member pickers. Excludes guests    |

---

## Admin

Administrator only. A non-admin gets `403`.

| Method  | Path                   | Notes                                                                                      |
| ------- | ---------------------- | ------------------------------------------------------------------------------------------ |
| `GET`   | `/api/admin/users`     | `?search&includeGuests`                                                                    |
| `PATCH` | `/api/admin/users/:id` | `{isActive?, globalRole?}`. Cannot demote or deactivate yourself, or remove the last admin |

Session housekeeping has no routes of its own: the admin screen lists with
`GET /api/sessions?scope=all` and removes with `DELETE /api/sessions/:id`,
both of which already accept an admin.

---

## Integrations

Generic across trackers; Jira is the current implementation.

| Method   | Path                                | Notes                                                                                                                     |
| -------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/integrations`                 | Connected trackers. Tokens are masked                                                                                     |
| `POST`   | `/api/integrations`                 | `{provider, name, baseUrl, accountEmail, apiToken, teamId}`. Credentials are verified before being stored, then encrypted |
| `DELETE` | `/api/integrations/:id`             | Lead or admin                                                                                                             |
| `GET`    | `/api/integrations/:id/projects`    | Projects in the tracker                                                                                                   |
| `GET`    | `/api/integrations/:id/boards`      | `?projectKey`. Boards in a project. Empty for a tracker without the concept                                               |
| `GET`    | `/api/integrations/:id/sprints`     | `?boardId`. Active and upcoming sprints. Empty for a kanban board                                                         |
| `GET`    | `/api/integrations/:id/issue-types` | `?projectKey`. The project's issue types, sub-tasks excluded                                                              |
| `GET`    | `/api/integrations/:id/issues`      | `?projectKey&boardId&scope&sprintId&issueTypes&query&unestimatedOnly&limit`                                               |
| `POST`   | `/api/sessions/:id/import`          | `{integrationId, issueKeys[]}` → `{imported, skipped}`. Duplicates are skipped, not rejected                              |
| `POST`   | `/api/sessions/:id/push-estimates`  | Moderator. Writes agreed estimates to the tracker → `{pushed, skipped, failed, stories[]}`                                |
| `POST`   | `/api/stories/:id/push-estimate`    | `{integrationId}`. Writes the agreed points back                                                                          |

> **Writing estimates back.** `push-estimates` answers 200 with a per-story
> report even when every write failed: the estimates are recorded here either
> way, and a 5xx would suggest the session had not finished when it had. It is
> idempotent - a story whose current estimate is already in the tracker comes
> back as skipped, and one re-voted after a push is written again. Stories with
> no issue key, or no numeric estimate (a whole T-shirt session), are skipped
> with a reason. The room calls it once when a session with
> `settings.pushEstimates` finishes; the summary page offers it as a retry.

> **Issue types.** `issueTypes` is a comma-separated list of type names in
> the tracker's own words, because the vocabulary belongs to the instance:
> "Story" is "User Story" in plenty of setups and translated in others, and a
> team-managed project invents its own. Omit it and every type is searched.
> Sub-tasks are excluded either way - naming types excludes them by omission,
> and without names the query says `issuetype NOT IN subTaskIssueTypes()`. An
> import by key ignores this, as it ignores every other filter.

> **Boards.** One tracker project often holds a board per team, and
> `projectKey` alone cannot tell them apart. `boardId` narrows to one board
> and `scope` to a part of it - `backlog` (issues in no sprint), `sprint`
> with a `sprintId`, or `board` for everything the board shows. Board-scoped
> results come back in the tracker's own rank order rather than newest first,
> because that is the order the team sees in its backlog. `scope` without
> `boardId`, or `sprint` without `sprintId`, is a 400.

---

## Rate limits

Keyed by user id when signed in, otherwise by IP. Exceeding one returns `429`
with `Retry-After`.

| Group                            | Limit      |
| -------------------------------- | ---------- |
| `login`, `user:password`         | 10 / 5 min |
| `register`                       | 20 / hour  |
| `session:join`, `session:lookup` | 20 / 5 min |
| `session:vote`                   | 120 / min  |
| `session:heartbeat`              | 120 / min  |
| `session:reaction`               | 60 / min   |
| Other mutations                  | 240 / min  |
| `session:export`                 | 10 / min   |
| `integration:*`                  | 60 / min   |
