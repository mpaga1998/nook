# nook

A community map for travelers. Drop pins on places you love (restaurants, viewpoints,
beaches, hidden gems) with photos, tips and reactions. Browse what other travelers have
pinned, follow people, plan trips with AI-generated itineraries, and keep a personal
"want to visit" map.

Live: https://travel-buddy-ruddy.vercel.app

## Stack

| Layer | Tech |
|---|---|
| Frontend | React 18 + TypeScript, Vite, Tailwind, React Router 7 |
| Map | Mapbox GL JS (Standard style, recoloured in `src/features/map/mapTheme.ts`) |
| API | Vercel serverless functions in `api/` (no separate server) |
| Database, auth, storage | Supabase (Postgres + Row-Level Security) |
| AI | OpenAI by default, Anthropic as fallback (`LLM_PROVIDER`) |
| Errors | Sentry (optional) |
| Tests | Vitest + Testing Library, Playwright, pgTAP |

## Run it locally (about 30 minutes)

### 1. Prerequisites

- Node **22.x** (the version Vercel uses; `engines` enforces it)
- Docker, for the local Supabase stack
- A Mapbox public token (free account)
- An OpenAI API key, only if you want to generate itineraries
- Optional: the Vercel CLI (`npm i -g vercel`) to run the `api/` routes locally

### 2. Install

```bash
npm ci
cp .env.example .env
```

### 3. Start a local Supabase

You don't need access to the production project. The local stack is built from
`supabase/migrations/`, so it has the same schema, policies and storage buckets as prod.

```bash
npx supabase start          # first run pulls Docker images (a few minutes)
npx supabase status         # prints the API URL, anon key and service-role key
```

Put the values from `supabase status` into `.env`:

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | `http://127.0.0.1:54321` |
| `VITE_SUPABASE_ANON_KEY` | `anon key` from `supabase status` |
| `SUPABASE_SERVICE_ROLE_KEY` | `service_role key` (server-only; never prefix with `VITE_`) |
| `VITE_MAPBOX_TOKEN` | your Mapbox public token |
| `MAPBOX_TOKEN` | a Mapbox token **without** URL restrictions (server geocoding) |
| `OPENAI_API_KEY` | only needed for itinerary generation and link import |

Everything else in `.env.example` is optional. Local sign-ups need no email
confirmation; Supabase Studio is at http://127.0.0.1:54323 and caught emails at
http://127.0.0.1:54324.

### 4. Run

```bash
npm run dev:frontend   # Vite only, http://localhost:5173 (map, pins, feed, profiles)
npm run dev            # vercel dev, http://localhost:3000 (frontend + api/ routes)
```

`dev:frontend` is enough for anything that talks to Supabase directly. Itinerary
generation, link import, moderation and account export/delete go through `api/`, so they
need `npm run dev` (run `vercel link` once first).

## Tests

| Command | What it runs | Needs |
|---|---|---|
| `npm run lint` | ESLint, fails on any warning | nothing |
| `npx tsc -b` | Typecheck of `src/`, `api/` and configs | nothing |
| `npm run test:unit` | Vitest: unit tests + component tests (jsdom) | nothing |
| `npm run test:a11y` | Playwright: axe checks + routing (deep links, back button) against a stubbed Supabase | `npx playwright install chromium` once |
| `npx supabase test db` | pgTAP RLS tests in `supabase/tests/` | local Supabase running |
| `npm run test:e2e` | Playwright smoke against `PLAYWRIGHT_BASE_URL` or local Vite | signed-in tier needs `NOOK_E2E_EMAIL` / `NOOK_E2E_PASSWORD` |
| `npm run eval` | Itinerary quality evals (calls the LLM) | `OPENAI_API_KEY` |
| `npm run eval:facts` | Plans 20 trips and counts wrong times, wrong towns and impossible days (about $0.40); `-- --from eval-facts` rescores them for free | `OPENAI_API_KEY`, `VITE_MAPBOX_TOKEN` |

> **Previews and prod share one database.** Vercel preview deployments point at the
> production Supabase project. Never run destructive tests (deleting accounts, pins or
> images) against a preview or prod with a real account; use a throwaway account, or
> better, the local stack.

## Database changes

- The full schema baseline is `supabase/migrations/20260301173925_remote_schema.sql`.
  Older incremental files live in `supabase/migrations_archive/` and must not be
  re-applied.
- Every change is a **new** timestamped file: `npx supabase migration new <name>`.
  `npx supabase db reset` rebuilds the local DB from all migrations.
- Add an RLS test in `supabase/tests/` for any new table or policy. CI runs them.
- After a schema change, regenerate the types the app uses:
  `npx supabase gen types typescript --local > src/lib/database.types.ts`.
- New `profiles` columns must also be added to the column `GRANT` for client roles, or the
  app can't read them.

## CI

`.github/workflows/ci.yml` runs on every push and every PR into `main`:

| Check | Steps |
|---|---|
| Typecheck & Lint | `tsc -b`, hex-colour ratchet (`npm run check:hex`), ESLint at 0 warnings |
| Build | `npm run build` |
| Unit tests | Vitest (unit + component tests) |
| Accessibility (axe) | Playwright axe checks + routing tests (deep links, back button) |
| RLS tests | Local Supabase in Docker, `supabase test db` |

`preview-smoke.yml` runs the read-only public smoke tests against each Vercel preview.
`main` is protected: changes go through a PR, and the required checks must pass.

## Deploying

Vercel deploys `main` to production and every branch to a preview. Environment variables
are set in the Vercel project (same names as `.env.example`). Production migrations are
applied to the Supabase project deliberately, after review, not by CI.

The `keep-database-awake` schedule in `vercel.json` reads from the database every 6 hours,
because Supabase pauses free-plan projects after about a week of low activity. It runs in
production only; its history is under **Schedules** in the Vercel project. Remove it if the
Supabase project moves to a paid plan.

## Project layout

```
src/
  App.tsx          routes (React Router) and auth gate
  components/      shared UI (dialogs, error boundaries, ui/ primitives)
  features/        one folder per feature: map, pins, feed, profile, itinerary,
                   import, savedPlaces, notifications, admin, auth, legal, dev
  lib/             Supabase client, generated DB types, session, navigation helpers
  theme/           palette shared by Tailwind and the map
api/               Vercel functions: itinerary, social import, moderation,
                   admin, account export/delete; shared code in api/lib/
supabase/
  migrations/      schema baseline + new migrations
  tests/           pgTAP RLS tests
tests/
  unit/ components/ a11y/ e2e/ evals/
docs/
  DEVELOPMENT_PLAN.md   the plan and risk register
  PROJECT_STATUS.md     what exists today
  STRATEGY.md           product strategy
  archive/              old plans, kept for history
```
