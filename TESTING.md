# Testing

Three suites, chosen so that the cheapest one covers the most dangerous code.

| Suite           | Runs against                     | Speed  | Covers                                                                                                       |
| --------------- | -------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------ |
| **Unit**        | Nothing - pure functions         | ~0.5 s | Estimation maths, the state machine, permissions, **vote redaction**, the client event reducer, Jira mapping |
| **Integration** | A real Postgres                  | ~10 s  | Services end to end: the full session flow, and every authorization rule that matters                        |
| **E2E**         | A production build, two browsers | ~2 min | The journey a team actually takes, including the cross-browser hidden-vote assertion                         |

```bash
pnpm test              # unit
pnpm test:integration  # needs `pnpm db:up`
pnpm test:e2e          # builds first; needs the dev database
pnpm test:all          # unit + component + integration
pnpm test:coverage     # coverage over src/lib and src/integrations
pnpm verify            # typecheck + lint + unit - the pre-commit gate
```

---

## Unit tests

`tests/unit`. No database, no network, no framework.

The domain core (`lib/estimation`, `lib/session/state-machine`,
`lib/auth/permissions`) is pure precisely so it can be tested exhaustively for
almost nothing. These are the places where a subtle bug is easy to write and
hard to notice.

Highlights worth knowing about:

- **`vote-secrecy.test.ts`** asserts against the serialised output, not the UI.
  It checks that a hidden round's payload contains no other value _and_ no
  statistics (an average plus a count would let you derive the missing vote),
  that a round closed by skipping stays hidden forever while one closed by
  finalising stays visible, and that anonymous reveals are sorted by card value
  so the order cannot be matched back to the "voted" ticks.
- **`state-machine.test.ts`** walks the happy path and then every rejection:
  revealing nothing, finalising before a reveal, re-voting before a reveal,
  skipping a finished story.
- **`apply-event.test.ts`** proves the client reducer is idempotent, because
  replay after a reconnect is the normal case rather than an edge case.
- **`estimation-stats.test.ts`** includes the worked example from the product
  brief (5, 8, 5, 3 → average 5.25, median 5, no consensus) and the cases that
  are easy to get wrong: `?` and infinity excluded from averages but still
  counted as votes, a purely non-numeric deck reporting no average at all.

---

## Integration tests

`tests/integration`, against the `db-test` compose service on port **5433** -
a separate database from development, kept in tmpfs, so a test run can never
truncate real data.

The suite calls the service layer with the same `AuthenticatedActor` shape the
API produces, so it exercises production code paths rather than a parallel
implementation. Each test starts from an empty database (`TRUNCATE … CASCADE`
in `beforeEach`) and the files run serially, because they share one database.

`session-flow.test.ts` walks the whole meeting and asserts at each step:
create → join → add stories → start → vote (hidden) → everyone voted (still
hidden) → reveal → statistics → finalise → next story → complete → the frozen
result row. It also checks that event sequence numbers are gap-free, and that
**no vote value is ever written into the replayable event log or the audit
trail**.

`authorization.test.ts` is entirely negative cases - the rules from
[SECURITY.md](./SECURITY.md), each with a test that they hold.

Setup runs `prisma db push` against the test database. It deliberately does
**not** pass `--force-reset`: the container's data lives in tmpfs and every
test truncates anyway, so a destructive reset would buy nothing and would make
the command dangerous if the URL were ever mispointed.

---

## End-to-end tests

`tests/e2e`, Playwright, Chromium, against a **production build** on port 3100
so a `pnpm dev` server can keep running alongside.

The main spec is one journey in two browser contexts - a Scrum Master and a
developer - and it is marked `serial` on purpose. These steps depend on each
other, and saying so means a failure skips the rest instead of producing ten
confusing downstream errors.

The assertion the suite exists for is the negative one:

```ts
await vote(developer, '8');
await expect(moderator.getByText(/1 of \d+ participants? voted/)).toBeVisible();

// Scoped to the table: the moderator's own deck legitimately shows a card
// reading "8". What must not appear is the developer's played card.
await expect(moderator.getByRole('region', { name: 'Voting table' })).not.toContainText(
  '8',
);
await expect(moderator.getByRole('region', { name: 'Round results' })).toBeHidden();
```

Auto-reveal is switched off when the test creates its session: with it on there
is no window between the last vote and the reveal, so there would be nothing to
assert. The auto-reveal path is covered by the integration suite instead.

Selectors use accessible roles and names rather than test ids, so a passing run
is also evidence that the UI is reachable by a screen reader. That has already
paid for itself: it caught two places where the same action was offered by two
identically-labelled buttons on one screen, which was a real UI problem and not
just a test-selector problem.

The suite talks to the **development** database and names everything uniquely
per run, so repeated runs never collide. `pnpm db:reset && pnpm db:seed` clears
what it leaves behind.

> If a run behaves as though your latest change is missing, check for a stale
> server: `reuseExistingServer` means Playwright will happily reuse a build
> from a previous run. Kill whatever is listening on 3100 and try again.

---

## What is deliberately not tested

- **Third-party HTTP.** `JiraClient` is not covered by tests that hit Jira. The
  parts worth testing - priority mapping, story-point field discovery, ADF
  flattening - are pure functions in `mapper.ts`, and those are covered.
- **Design-system primitives.** `components/ui` is thin wrapping over Radix;
  testing it would mostly test Radix.
- **Visual regression.** No screenshot baselines. Worth adding if the room's
  layout starts changing often.

---

## Adding tests

Put it in the cheapest suite that can catch the bug:

- a rule, a calculation or a transition → **unit**, and make the function pure
  if it is not already;
- something involving persistence, transactions or permissions → **integration**;
- something a user does across screens or browsers → **E2E**, sparingly.

For a bug fix, write the failing test first. Several of the tests here exist
because they failed once: the reveal panel blanking out after finalising was
found by a test asserting the statistics were still present, not by looking at
the screen.
