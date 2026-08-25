# Roarington Poker

An internal Planning Poker tool for running Scrum estimation sessions: create a
session, add stories, invite the team, vote with hidden cards, reveal, agree an
estimate, and keep the results.

Built as a real application - PostgreSQL, server-enforced authorization,
Server-Sent Events for live updates, and a test suite that covers the rules the
product actually promises.

---

## Quick start

```bash
# 1. Dependencies
pnpm install

# 2. Environment
cp .env.example .env
#    then set AUTH_SECRET and ENCRYPTION_KEY:
#      openssl rand -base64 32

# 3. Database (Docker)
pnpm db:up            # Postgres on :5432, plus a test database on :5433
pnpm db:migrate       # apply migrations
pnpm db:seed          # realistic demo data

# 4. Run it
pnpm dev              # http://localhost:3000
```

There is also a ready-made demo session with the code **`DEM-234`**, reachable
from the login page, so you can see the product without building a backlog.

### Trying the real thing

The most useful thing to do first is to open the room in two browsers (one
normal, one private) and vote as two different people. That is the whole
product: watch the second browser show a tick rather than a number until the
moderator reveals.

---

## Requirements

- **Node** 20.11 or newer (developed on 25.x)
- **pnpm** 9
- **Docker** for the local databases, or any reachable PostgreSQL 15+

---

## Scripts

| Command                       | What it does                                         |
| ----------------------------- | ---------------------------------------------------- |
| `pnpm dev`                    | Development server                                   |
| `pnpm build`                  | Production build (runs `prisma generate` first)      |
| `pnpm start`                  | Serve the production build                           |
| `pnpm verify`                 | Typecheck, lint and unit tests - the pre-commit gate |
| `pnpm typecheck`              | `tsc --noEmit`                                       |
| `pnpm lint` / `pnpm lint:fix` | ESLint                                               |
| `pnpm format`                 | Prettier                                             |
| `pnpm test`                   | Unit tests                                           |
| `pnpm test:integration`       | Integration tests (needs the test database)          |
| `pnpm test:e2e`               | Playwright, two browser contexts                     |
| `pnpm test:coverage`          | Coverage report                                      |
| `pnpm db:up` / `pnpm db:down` | Start/stop the Docker databases                      |
| `pnpm db:migrate`             | Create and apply a migration                         |
| `pnpm db:deploy`              | Apply migrations (production)                        |
| `pnpm db:seed`                | Seed demo data                                       |
| `pnpm db:reset`               | Drop, re-migrate and re-seed                         |
| `pnpm db:studio`              | Prisma Studio                                        |

---

## Environment variables

Every variable is documented inline in [`.env.example`](./.env.example). The
two that most often cause confusion:

**`DIRECT_DATABASE_URL`** - the realtime layer uses Postgres `LISTEN/NOTIFY`,
which needs a session-level connection. If you point the app at a
transaction-mode pooler (PgBouncer, the Supabase `:6543` port) `LISTEN` is
silently dropped and no live updates arrive. Set this to the database's direct
port. Locally it is the same as `DATABASE_URL`.

**`REALTIME_MODE`** - `notify` (default) or `poll`. If your host cannot hold a
session-level connection at all, `poll` reads the same event log on a timer.
Slightly higher latency, identical correctness.

---

## Documentation

| Document                             | Contents                                          |
| ------------------------------------ | ------------------------------------------------- |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Layers, module map, the decisions and why         |
| [DATABASE.md](./DATABASE.md)         | Schema, relationships, indexes, cascade rules     |
| [API.md](./API.md)                   | Every endpoint, payloads and status codes         |
| [REALTIME.md](./REALTIME.md)         | SSE lifecycle, the event catalogue, reconnects    |
| [SECURITY.md](./SECURITY.md)         | The threat model and what enforces each rule      |
| [TESTING.md](./TESTING.md)           | What is tested where, and how to run it           |
| [DEPLOYMENT.md](./DEPLOYMENT.md)     | Vercel setup, environment variables, verification |

---

## Deployment

See **[DEPLOYMENT.md](./DEPLOYMENT.md)** for a step-by-step Vercel setup
(database, secrets, environment variables, migrations and verification), and
for self-hosting notes.

The two things that most often go wrong:

- **`DIRECT_DATABASE_URL` must be a session-mode connection.** A
  transaction-mode pooler accepts `LISTEN` and silently delivers nothing, so
  the app works but nobody sees anyone else vote.
- **Migrations do not run during the build**, deliberately — a preview deploy
  would otherwise migrate production. Run `pnpm db:deploy` against the
  production database yourself.

## What is implemented, and what is not

Everything described in the docs is working code backed by tests. Where a
feature is deliberately scoped, it is called out:

- **Jira integration** ships as a service layer with a real REST client and an
  import flow. Pushing estimates back is implemented behind the same interface.
- **Email notifications** are not sent. The notification model and service
  exist and are used for in-app notifications; adding a transport is a matter
  of implementing one interface.
- **OAuth** providers are wired but disabled unless their environment variables
  are present.
