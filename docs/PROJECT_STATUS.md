# nook — Project Status

> **What this document is:** a factual snapshot of what exists — architecture, features,
> data model, quality infrastructure, debt. No plans, no opinions.
> **Companions:** [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) (what to build next) ·
> [STRATEGY.md](STRATEGY.md) (why, and how it makes money).
>
> **Snapshot date:** 2026-12-04 (corrected against the code, CI config and live `pg_policies`)
> · update this doc when a milestone in the plan completes.

---

## 1. What nook is

A community map + AI trip planner for backpackers (18–35, Europe). Three pillars, one loop:

1. **Community map** — user-dropped pins (food/nightlife/sights/…) with photos, tips,
   reactions, comments; separate traveler and hostel voices.
2. **AI itinerary planner** — streaming, wedge-tuned ("hidden corners over tourist traps"),
   grounded in community pins, weather, budget and transit context.
3. **Personal map ("My Map")** — a private want-to-visit list fed by social imports
   (TikTok/Pinterest links → geocoded places), saved community pins, itinerary venues,
   and manual drops; doubles as a travel log via a visited toggle.

The loop: *see a place on social → import it → it lands on My Map → plan a trip around it →
go → mark visited → publish it as a community pin for the next person.*

## 2. Vital statistics

| | |
|---|---|
| First commit | 2026-03-01 |
| Commits | 281 (monthly: 120 → 104 → 32 → 23 → 2) |
| Source size | ~11k LOC (`src/` ~7.5k + `api/` ~3.5k, TypeScript) |
| Contributors | 1 |
| Branches | `main` (production, protected: PR + required checks) · short-lived feature branches merged by PR; Vercel builds a preview per branch |
| Deploy | Vercel (SPA + serverless functions), auto-deploy per push |
| Database | Supabase Postgres. Schema baseline `20260301173925_remote_schema.sql` + incremental migrations in `supabase/migrations/`; pre-baseline files in `migrations_archive/` (never re-apply). Previews share the prod database. |

## 3. Architecture

```mermaid
flowchart TB
    subgraph Client - React SPA on Vercel
        UI[Feature modules - map, itinerary, profile, feed, notifications, import, savedPlaces, admin, legal]
        SBJS[supabase-js client - direct CRUD under RLS]
    end

    subgraph Serverless - Vercel api
        GUARD[Guard stack - CORS allowlist, JWT auth, body-size, rate limit, moderation]
        ITIN[api/itinerary + save + extract]
        SOCIAL[api/social/extract]
        ADMIN[api/admin pins + action]
        MOD[api/moderate]
        LLM[lib/llm - OpenAI primary, Anthropic fallback]
    end

    subgraph Supabase
        AUTH[Auth - email JWT]
        PG[(Postgres + RLS + counter/notification triggers)]
        STORE[(Storage - pin images, avatars)]
    end

    subgraph External
        MB[Mapbox GL + Geocoding]
        OAI[OpenAI]
        ANT[Anthropic]
        OE[TikTok + Pinterest oEmbed]
        NOM[OSM Nominatim reverse geocode]
    end

    UI --> SBJS
    SBJS --> AUTH
    SBJS --> PG
    SBJS --> STORE
    UI --> MB
    UI --> NOM
    UI --> GUARD
    GUARD --> ITIN
    GUARD --> SOCIAL
    GUARD --> ADMIN
    GUARD --> MOD
    ITIN --> LLM
    ITIN --> MB
    ITIN --> PG
    SOCIAL --> OE
    SOCIAL --> LLM
    ADMIN --> PG
    LLM --> OAI
    LLM -.fallback.-> ANT
```

**Two data paths, by design:**
- **Client → Supabase directly** for all CRUD (pins, comments, follows, saved places, …),
  secured by RLS. No server roundtrip.
- **Client → Vercel serverless** only where a server is genuinely needed: LLM calls, oEmbed
  fetches, admin actions (service-role key), moderation. Every endpoint runs the same guard
  stack: CORS allowlist → `requireAuth` (JWT) → `validateBodySize` (100 KB) → per-user rate
  limit (Supabase-backed sliding window) → OpenAI moderation where user text is involved.

## 4. Codebase map

```
src/
  App.tsx                    React Router 7 routes, RequireAuth gate, lazy routes
  components/                Shared primitives: ConfirmDialog, PromptDialog (+ dialogContext),
                             Skeleton, FeatureErrorBoundary, NotFoundPage, ui/
  lib/                       supabaseClient (typed with database.types.ts), dbRows,
                             session + SessionProvider, navigation (useGoBack, profilePath),
                             errors, analytics, moderation, imageCompress, imageTransforms,
                             mapsUtils, mapbox (reverse geocode), venueGeocoding, ensureProfile
  features/
    auth/                    AuthPage, InitialPage (home), LoadingPage
    map/                     MapView (composition root, 472 lines), MapCanvas, PinLayer
                             (Supercluster + GL layers), PinPopup, FilterBar, CompassButton,
                             MapEmptyState, lightbox, modals/ (Draft, MyMapDraft, TipsViewer,
                             DeleteConfirm), hooks/ (useMapPins, useIsMobile)
    pins/                    pinApi, pinTypes, commentsApi, PinComments
    itinerary/               ItineraryModal, ItineraryForm, ItineraryPreview, itineraryApi,
                             hooks/useItineraryDraft
    savedPlaces/             savedPlacesApi, useSavedPlaces          ← "My Map" data layer
    import/                  ImportFromLinkModal, socialImportApi    ← social URL import
    profile/                 profileModal + tabs/ (ProfileInfo, MyPlaces, SavedItineraries),
                             PublicProfilePage, publicProfileApi, followApi, handleValidation
    feed/                    FeedPage, feedApi                       ← followees' pins
    notifications/           NotificationsPage, notificationsApi    ← like/save/follow/comment
    admin/                   AdminPage, adminApi                     ← moderation dashboard
    legal/                   TermsPage, GuidelinesPage, PrivacyPage

api/
  itinerary.ts               Streaming generation (60s budget)
  itinerary/save.ts          Persist itinerary (30s)
  itinerary/extract.ts       Extract venues from itinerary markdown
  social/extract.ts          oEmbed → LLM place extraction → geocode (30s)
  moderate.ts                Client pre-flight moderation
  admin/{pins,action}.ts     Moderation queue + hide/restore/delete
  lib/                       llm (provider abstraction + fallback), prompts (wedge persona),
                             extractPlaces, socialFetch, travelContext, budgetContext,
                             practicalContext, weatherContext, placesContext (community pins
                             into prompts), geocodeCache, itineraryCache, rateLimit,
                             requireAuth, requireAdmin, cors, moderation, validateBodySize,
                             log (pino), sentryServer, supabaseServer (typed), accountData
  account/{export,delete}.ts GDPR export + account deletion
```

## 5. Data model (Supabase)

Access as enforced by RLS today (from `pg_policies`; tested by `supabase/tests/`). "Signed-in"
means the `authenticated` role; anon can read only what says "anyone".

| Table | Purpose | Read | Write |
|---|---|---|---|
| `profiles` | Identity: role, handle, bio, avatar, counters, private fields | Anyone, public columns only (column GRANT); own private fields via `get_my_profile()` | Own row; `trg_profiles_guard` blocks is_admin/counter changes and derives `age` |
| `pins` | Community pins, counters, `is_hidden` | Anyone reads visible pins; hidden pins only their author and admins | Author insert/update/delete; `trg_pins_guard` keeps `is_hidden`, counters, author and `created_at` server-only |
| `pin_reactions` | Like/dislike, one per user per pin | Signed-in | Own rows |
| `pin_reaction_counts` | View of reaction totals | Follows `pin_reactions` | — |
| `pin_likes` | Legacy likes | Anyone | Own rows |
| `pin_comments` | Comments, 1–1000 chars | Anyone who can read the pin | Own rows |
| `pin_reports` | Moderation reports; auto-hide at threshold | Reporter or admin | Reporter insert |
| `pin_bookmarks` | Dormant (UI removed 2026-06) | Own rows | Own rows |
| `saved_places` | Personal My Map | Owner only | Owner only |
| `itineraries` | Saved AI itineraries, `is_public` opt-in | Owner, or anyone if public | Owner insert/update/delete (update policy added 2026-12-04, migration `20261204200000`) |
| `itinerary_places` | Extracted venues per itinerary | Follows parent itinerary | Server only |
| `follows` | Social graph; counter triggers on profiles | Anyone | Follower insert/delete |
| `notifications` | Written by SECURITY DEFINER triggers | Recipient | Recipient update/delete |
| `itinerary_cache` | Per-user itinerary response cache | Owner | Owner |
| `geocode_cache` | Geocode cache | Server only (policy `false`) | Server only |
| `planner_trips` | One row per planned trip: the count behind the free and Premium limits | Server only | Server only |
| `planner_members` | Who has the Premium Planner, added by hand until it is sold | Server only | Server only |
| `rate_limits` | Sliding-window API limiter | Server only (RLS on, no policy) | Server only |

Storage: `pin-images` and `avatars` buckets; writes are limited to the owner's folder
(migration `20261204175620`).

## 6. Routes

React Router 7 (`BrowserRouter` in `App.tsx`). Back buttons use `useGoBack()` from
`src/lib/navigation.ts`, which falls back to `/` when the page was opened by deep link.

| Route | Access | Renders |
|---|---|---|
| `/` | Signed-in (else AuthPage) | InitialPage (home) |
| `/map` | Signed-in | MapView (optional centre passed as route state) |
| `/feed` `/notifications` | Signed-in | Feed, notification inbox |
| `/admin` | Signed-in + `is_admin()` | Moderation dashboard (NotFoundPage otherwise) |
| `/terms` `/guidelines` `/privacy` | Public | Legal pages |
| `/u/:handle` | Public | PublicProfilePage |
| `/dev/map-lab` | Previews/dev only | Map style lab |
| `*` | Public | NotFoundPage |

## 7. Quality infrastructure

| Layer | What exists |
|---|---|
| Type safety | `tsc -b` across src, api (`tsconfig.api.json`) and configs; generated Supabase types; `no-explicit-any` is an error |
| Lint | ESLint 9 flat config, `--max-warnings 0`; husky + lint-staged pre-commit |
| Unit + component tests | Vitest — api helpers (validation, contexts, extractPlaces, rate limits, account data) and Testing Library tests for PinPopup, ItineraryForm, ImportFromLinkModal |
| Accessibility + routing | Playwright with stubbed Supabase: axe checks, deep links, back button, 404 |
| RLS tests | pgTAP in `supabase/tests/`, run against a local Supabase |
| E2E | Playwright smoke, 3 tiers (public / authed via env creds / expensive opt-in); public tier runs on every Vercel preview (`preview-smoke.yml`) |
| AI evals | `npm run eval` — trip-input rubric harness (venues real, geocodes, budget, banned vocab) |
| CI | GitHub Actions `ci.yml` on every push and PR: **Typecheck & Lint** (tsc -b, hex ratchet, ESLint), **Build**, **Unit tests**, **Accessibility (axe)**, **RLS tests**. Ruleset on `main` requires Typecheck & Lint, Build and Unit tests; the other checks run but are not yet required. |
| Logging | pino structured logs, request-id tagged (`api/lib/log.ts`) |
| Errors | Sentry (React + Node) |
| Analytics | Vercel Analytics + custom `track()` events (signup, pin_created, itinerary_generated + tripType, …) |
| Abuse | Rate limits per user per endpoint; OpenAI moderation on all user text; report → auto-hide; admin dashboard |

## 8. Known debt (open, tracked in the plan)

| Item | Severity | Where fixed |
|---|---|---|
| Zero design tokens — `tailwind.config.cjs` theme is empty; brand hexes hardcoded ~40×; 3 legacy palettes coexist | High | Plan WS-B / B1 |
| No PWA manifest, icons, or service worker (`public/` has only `vite.svg`) | High | Plan WS-P / P2 |
| `imgDetail` preset unused since BookmarkedPinsTab removal | Low | Kept deliberately (symmetric preset set) |
| `@phosphor-icons/react` used in exactly 1 file | Low | Fold into icon decision in WS-B |
| `mapbox-gl` (~800 KB gz) in the main bundle | Medium | Plan WS-P / P5 |

## 9. History at a glance

| Period | What happened |
|---|---|
| Mar 2026 | MVP built: auth, map, pins, itinerary AI, profile (120 commits) |
| Apr 2026 | ROADMAP phases 1–5: security (JWT, service-role, rate limits), giant-file refactor, Tailwind migration, viewport queries + clustering, moderation stack, community layer (public profiles, follows, feed, notifications, comments) |
| May 2026 | Observability + testing (Sentry, Playwright, CI, husky), product wedge (persona prompt, trip types), Figma-driven landing redesign |
| Jun 2026 | TODO part A (logging, evals, LLM fallback, caching, lazy routes, a11y), part B (TikTok/Pinterest import), part C (My Map personal layer; bookmarks removed in favor of ⭐) |
| Jul 2026 | Part C closed (itinerary→My Map, plan-from-saved-places), dead-code purge, MapView re-split, this documentation set |

Historical planning docs — [`ROADMAP.md`](archive/ROADMAP.md) and
[`TODO_FIXES_AND_NEW_FEATURES.md`](archive/TODO_FIXES_AND_NEW_FEATURES.md) — are **archived
references** (their checked items are the history above; their unchecked items were absorbed
into [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md)). Don't work from them.
