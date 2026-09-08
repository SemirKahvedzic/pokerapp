# Deploying to Vercel

Start to finish, assuming a fresh Vercel project connected to
`github.com/SemirKahvedzic/pokerapp`.

The order matters: the database has to exist and be migrated before the first
request, or the app answers 500s.

---

## 1. Create a Postgres database

Any Postgres 15+ works. [Neon](https://neon.tech) is the easiest fit for Vercel
and has a usable free tier.

You need **two connection strings**, and the difference between them is the
single most common thing to get wrong:

| Variable              | Which endpoint        | Used for                       |
| --------------------- | --------------------- | ------------------------------ |
| `DATABASE_URL`        | **Pooled**            | Normal queries                 |
| `DIRECT_DATABASE_URL` | **Direct / unpooled** | `LISTEN/NOTIFY` and migrations |

In Neon's connection dialog, the pooled string contains `-pooler` in the host;
the direct one does not. Copy both.

> **Why this matters.** Realtime uses Postgres `LISTEN/NOTIFY`, which needs a
> session-level connection. A transaction-mode pooler accepts `LISTEN` and then
> silently never delivers anything — no error, just a room where nobody sees
> anyone else vote. `prisma migrate` also needs the direct endpoint for its
> advisory locks.
>
> On **Supabase**, direct is port `5432` and pooled is `6543`.
> If you genuinely cannot get a direct connection, set `REALTIME_MODE=poll`
> and point `DIRECT_DATABASE_URL` at the pooled URL. Correctness is unchanged;
> updates arrive up to `REALTIME_POLL_MS` later.
>
> **You are not relied upon to get this right.** The app inspects the URL on
> startup: a `-pooler` host, port 6543 or `pgbouncer=true` is recognised,
> logged as an error, and realtime falls back to polling rather than pretending
> to work. `/api/health` reports the mode actually in use, so a mistake shows
> up as `"realtime":"poll"` when you expected `"notify"`.

---

## 2. Generate the two secrets

```bash
openssl rand -base64 32   # AUTH_SECRET
openssl rand -base64 32   # ENCRYPTION_KEY
```

On Windows without openssl:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

`ENCRYPTION_KEY` must decode to exactly 32 bytes — the app validates this at
startup and refuses to boot rather than writing Jira tokens it can never read
back.

---

## 3. Apply the schema

Run this **once, before the first deploy**, from your machine:

```bash
DIRECT_DATABASE_URL="postgresql://…direct…" pnpm db:deploy
```

Optionally load the demo data (5 users, 2 teams, 4 sessions, demo code
`DEM-234`):

```bash
DIRECT_DATABASE_URL="postgresql://…direct…" \
DATABASE_URL="postgresql://…direct…" pnpm db:seed
```

> **Why not in the Vercel build?** Because preview deployments run the build
> too. Putting `migrate deploy` there means opening a pull request migrates
> your production database. Schema changes are rare and deliberate; run them
> deliberately. The CI workflow in this repo is where you'd automate it if you
> want to — add a step gated on `refs/heads/main`.

---

## 4. Import the project into Vercel

1. **Add New → Project**, pick `SemirKahvedzic/pokerapp`.
2. Framework preset: **Next.js** (detected automatically).
3. Build/install commands: **leave the defaults.** `pnpm build` already runs
   `prisma generate` first, and Vercel detects pnpm from the lockfile.
4. Do **not** deploy yet — add the environment variables first, because
   `DATABASE_URL` has to be present at build time.

---

## 5. Environment variables

Add these under **Settings → Environment Variables**, for Production (and
Preview, if you want previews to work — point them at a _separate_ database).

### Required — just three

| Name                  | Value                                                     |
| --------------------- | --------------------------------------------------------- |
| `DATABASE_URL`        | Pooled connection string                                  |
| `DIRECT_DATABASE_URL` | Direct connection string (the same URL without `-pooler`) |
| `AUTH_SECRET`         | From step 2                                               |

That is genuinely all. Everything else has a working default.

> **Do not create variables you are not setting.** A blank value used to break
> the build — `AUTH_URL: Invalid URL`, `REALTIME_POLL_MS: Too small` — because
> an empty string counts as "present" and defeats the default. The app now
> treats blank as absent, but the tidier habit is to delete the variable.

### Optional

| Name                                    | Why you might set it                                                            |
| --------------------------------------- | ------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`                  | Canonical origin for canonical links, og:image and sitemap.xml — see below      |
| `NEXT_PUBLIC_DEMO_MODE`                 | `true` shows the demo-session button on the login page. Off by default          |
| `ALLOW_GUEST_ACCESS`                    | `false` requires an account to join. Default `true`                             |
| `REALTIME_MODE`                         | `poll` if you cannot get a direct connection at all                             |
| `ENCRYPTION_KEY`                        | Only to connect Jira. Base64 32 bytes. Without it the rest of the app runs fine |
| `UPSTASH_REDIS_REST_URL` + `_TOKEN`     | Reliable rate limiting across instances — see the note below                    |
| `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` | Enables the GitHub sign-in button                                               |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | Enables the Google sign-in button                                               |
| `REALTIME_STREAM_MAX_MS`                | Default 50000. Must stay under the stream route's `maxDuration`                 |

There is deliberately **no `AUTH_URL`**: Auth.js derives the origin from the
request, and `AUTH_TRUST_HOST` already defaults to true.

`NEXT_PUBLIC_SITE_URL` is the one origin that cannot be derived that way. It
ends up in canonical links, `og:image` and `sitemap.xml`, and on Vercel the
request host may be a per-deployment preview domain — a canonical URL pointing
at `pokerapp-a1b2c3.vercel.app` tells Google the preview is the real site. Set
it to the production domain once. Left unset it falls back to
`VERCEL_PROJECT_PRODUCTION_URL`, which is right for a single-domain project and
wrong as soon as a custom domain is added. Like every `NEXT_PUBLIC_*` variable it is
inlined at build time and the two public pages are prerendered, so changing it
takes a redeploy rather than a restart.

An OAuth provider only appears on the login page when **both** of its
variables are set, so leaving them blank simply hides the button.

> **Rate limiting on serverless.** The default limiter counts in memory, per
> instance. On Vercel every request may land on a different instance, which
> makes an in-memory limit close to no limit at all. Set the two Upstash
> variables if you care about throttling sign-in attempts. Everything still
> works without them — it just doesn't throttle reliably.

---

## 6. Deploy, then verify

```bash
curl https://<your-app>.vercel.app/api/health
# {"status":"ok","database":"up","realtime":"notify","latencyMs":23}
```

`"database":"down"` means the app is running but cannot reach Postgres —
check `DATABASE_URL` and that the database allows connections from Vercel.

`"realtime":"poll"` when you set `notify` means `DIRECT_DATABASE_URL` is a
pooled endpoint and the app downgraded itself. The app still works; push
updates do not. Fix the URL and redeploy.

Then check realtime, which is the part a smoke test misses:

1. Open the app in two browsers (one normal, one private) and sign in as two
   different people.
2. Create a session, add a story, start it, and join from the second browser.
3. Vote in one. **The other must show a tick appear within a second or two,
   and no number.**
4. Reveal. Both flip together.

If the tick never appears in the second browser, realtime is not delivering:
`DIRECT_DATABASE_URL` is almost certainly pointing at a pooled endpoint. Switch
`REALTIME_MODE` to `poll` to confirm — if it starts working, that was it.

---

## 7. The first account is the administrator

Registration is open, and **the first account created becomes the admin**. So
register your own account immediately after the first deploy, before sharing
the URL. After that, promote and deactivate people from `/admin`.

If you would rather not leave registration open on a public URL, set the
project to require Vercel Authentication, or put it behind your VPN.

---

## Things worth knowing

**Function time.** Each open session room holds an SSE connection for up to
50 seconds before reconnecting. With Fluid compute, concurrent streams share
an instance and idle time is billed cheaply, so this is much less than
`duration × participants` would suggest — but it is not free. Watch usage
after your first real session. If it bothers you, this app also runs on a
plain Node host (`docker-compose.yml` ships the database), where a held
connection costs nothing.

**Node version.** `engines.node` is `>=20.11`; Vercel picks a matching
runtime. Nothing to configure.

**Guest rows.** Every abandoned guest join form leaves a `users` row behind.
`pruneStaleGuests()` removes guests older than a day who never joined
anything — wire it to a Vercel Cron job if guest access is heavily used.

**Preview deployments.** They share environment variables with production
unless you scope them separately. If a preview points at the production
database, a test session in a preview writes real data. Give previews their
own database, or leave their variables unset so previews simply fail to boot.

---

## Self-hosting instead

```bash
docker compose up -d db      # Postgres
pnpm install --frozen-lockfile
pnpm db:deploy
pnpm build
pnpm start
```

Behind a reverse proxy, make sure it does **not** buffer responses. The stream
already sends `X-Accel-Buffering: no` for nginx; other proxies need their own
setting, and without it every realtime frame is held back until the stream
closes.
