# AI Activity Log

## Environment and Model Used

- **Platform**: Google Antigravity
- **Model (Antigravity model selector / docs)**: `Gemini 4 Hydrogen` (Thinking level: `Extra`; logged verbatim in the session transcript metadata `.system_generated/logs/transcript.jsonl` as `"model": "gemini-4-hydrogen-xhigh"`).
  - Steps 1 through 6 reported `Gemini 4 Hydrogen`.
  - Step 7 initially reported the raw transcript ID `gemini-4-hydrogen-xhigh`; recorded here with both the selector name (`Gemini 4 Hydrogen`, thinking level `Extra`) and transcript identifier (`gemini-4-hydrogen-xhigh`).
  - *Verification note*: Agent runs cannot inspect the host Antigravity IDE dropdown UI directly; the selector name above comes from the Antigravity documentation skill (`antigravity_guide/SKILL.md`), earlier step reports in `transcript.jsonl`, and the verbatim `"model"` field in `transcript.jsonl`.

## Chronological Commit Log

| Commit | Step | Summary |
| --- | --- | --- |
| `fb141c4` | Step 0 | `chore: initial commit` |
| `dcfcad5` | Step 0 | `Add StockSpot technical specification` |
| `5923686` | Step 0 fix | `docs: fix spec structure and contradictions` |
| `25f3a4b` | Step 0 fix | `docs: final spec corrections` |
| `87346d7` | Step 1 | `chore: scaffold client and server` |
| `93c1502` | Step 1 fix | `fix: align body-size errors and verify startup checks` |
| `2d14f83` | Step 2 | `feat: add mongoose models and indexes` |
| `e187b13` | Step 2 fix | `fix: align reservation timestamps with controllable clock` |
| `a45021a` | Step 3 | `feat: add store admin auth with jwt and rate limits` |
| `6222e0e` | Step 4 pre-fix | `fix: enforce utf-8 byte limit on passwords and document login rule` |
| `f554067` | Step 4 | `feat: add store and product management with ownership and stock updates` |
| `f18d4b6` | Step 4 fix | `fix: enforce byte limit in auth service and document auth limits` |
| `4fcdc84` | Step 5 | `feat: add public product search and detail with safe filters` |
| `1f1dc2a` | Step 6 | `feat: add reservations with atomic stock and token auth` |
| `d9462a9` | Step 6 | `feat: add transactional expiry release, sweep, and product delete guard` |
| `bf23300` | Step 6 fix | `fix: verify reservation pickup, empty-body, and product-delete race behavior` |
| `b7bacf1` | Step 6 fix | `test: prove delete-first ordering and empty-body edge cases` |
| `4dbd351` | Step 7 (Block 1) | `docs: add frontend specification, assumptions, and test cases` |
| `cdde2c5` | Step 7 (Block 2) | `feat: add functional StockSpot React frontend` |
| `63946d5` | Step 7 (Block 3) | `feat: add motion, skeletons, and responsive polish` |
| `930e716` | Step 7 (Block 4) | `test: add client unit, validation, and page render tests` |
| `5615fe9` | Step 7 polish | `fix: polish mobile navbar wrap, sort select width, and empty holds title` |
| `85764a7` | Step 7 (Block 5) | `docs: add demo seed script and frontend screenshots` |
| `bbc7384` | Step 7 fix | `docs: mask access code in hold screenshot and record frontend deviations` |
| `a3bfaff` | Step 8 (QA fix) | `fix: ensure sign out on protected routes navigates to home` |
| `6ad65d1` | v2 Spec | `docs: amend spec for location, verification, theme, and admin sign-in` |
| `93a79f0` | v2 Spec | `docs: record v2 amendments and test ownership` |
| `dab46f6` | v2 Backend | `feat: add store coordinates and distance search` |
| `4e1e48f` | v2 Backend | `feat: add store verification workflow and reviewer seed` |
| `a7e992a` | v2 Frontend | `feat: add theme switcher and redesigned shopper home` |
| `701a08d` | v2 Frontend | `feat: add location-aware search, directions, and store contact` |
| `5a0a86d` | v2 Frontend | `feat: add admin sign-in split and verification pages` |
| `ef243b5` | v2 Tests | `test: add v2 frontend tests` |
| `451d7a8` | v2 Defect fix | `fix: always return store verification status in search` |
| `8954a27` | v2 Defect log | `docs: log verification status search defect and fix` |
| `cb8492e` | v2 Docs | `docs: recapture v2 screenshots from live app` |
| `3069067` | Final submission | `feat: finalize StockSpot MERN assessment submission` |

## Release Hardening & Startup Reliability Contributions

Prepared with Google Antigravity (`Gemini 4 Hydrogen`) and committed by the developer in `3069067`:

- **Customer Authentication & Portal Isolation**: Required `customer` JWT authentication for creating, listing, viewing, and cancelling pickup reservations (`POST /api/reservations`, `GET /api/customers/reservations`, `/login`, `/register`, `/reservations`, `/account`), rejecting anonymous `X-Reservation-Token` access and cross-role reservation calls (`server/src/routes/customerRoutes.js`, `reservationRoutes.js`, `reservationService.js`, `server/src/tests/customerAuth.test.js`, `client/src/tests/v3Features.test.jsx`).
- **TOTP MFA & Encryption Hardening**: Added AES-256-GCM TOTP secret encryption requiring a dedicated 32-byte (`64` hex characters) `TOTP_ENC_KEY` in all environments (no `JWT_SECRET` fallback), MFA enrollment/challenge/recovery-code flows, and rate limiting (`server/src/services/totpService.js`, `server/src/tests/totp.test.js`).
- **Reviewer Provisioning & Verification Evidence Hardening**: Added CLI-only `platform_reviewer` provisioning (`server/scripts/provision-reviewer.js`), magic-byte validated private document uploads (`server/src/utils/verificationStorage.js`), store suspension/reinstatement, and review audit history (`server/src/tests/verificationUploads.test.js`).
- **UI/UX Enhancements**: Added shopper category discovery pills, origin-aware Google Maps `Directions` links, dark/light/system theme refinement, and recaptured all 18 live desktop/mobile screenshots under `docs/screenshots/`.
- **Startup Orchestration, DB Readiness & API Error Classification**: Added `server/scripts/preflight.js` and `scripts/dev.mjs` so root `npm run dev` validates env configuration + MongoDB replica-set readiness before starting Vite and shuts down Vite automatically on backend crash; configured Vite `/api` proxy `503 SERVICE_UNAVAILABLE` JSON errors; updated `GET /api/health` and `/api/*` readiness guards to return `503 DATABASE_UNAVAILABLE` on lost DB readiness while preserving `500 INTERNAL_ERROR` for genuine unexpected application failures; added distinct frontend error classification and regression suites (`server/src/tests/startupReliability.test.js`, `client/src/tests/apiReliability.test.jsx`).

## Code0 Read-Only Review Activities

The Code0 usage audit evidences **one historical Code0 session** containing **six activities**. Every repository interaction by Code0 was **read-only**: Code0 did **not** implement application code, modify repository source files, or create Git commits. Alongside three technical code reviews, the same historical session included specification drafting in chat, repository-state inspection, and a repository gate check.

### 1. Authentication and Security Review

- **Scope:** Read-only security audit of authentication middleware, password/token services, and rate limiting.
- **Files Inspected:** `auth.js`, `authService.js`, `rateLimit.js`.
- **Findings:** Executed six security checks resulting in four ranked findings, notably bcrypt's 72-byte silent truncation behavior, database-error handling during credential/user lookup, and single-instance in-memory rate-limit limitations.
- **Verification:** Cross-checked by the developer against repository auth implementation, `SPEC.md`, and `server/src/tests/auth.test.js` / `authService.test.js`.
- **Outcome & Correlation Note:** Zero files were modified by Code0. Later Antigravity commits `6222e0e` and `f18d4b6` contain the explicit password byte-length guard; while the temporal sequence is known, causation between the Code0 finding and the Antigravity commits cannot be established.

### 2. API and Ownership Compliance Review

- **Scope:** End-to-end compliance audit covering authentication, rate limiting, routes, ownership middleware, services, and `SPEC.md` cross-references.
- **Files Inspected:** Nine repository files across authentication, rate limiting, route definitions, ownership guards, service logic, and specification references.
- **Findings:** Generated `A1`–`A8` (authentication/route validation) and `O1`–`O7` (ownership scoping, role separation, and atomic conditional stock updates) verification outputs backed by file and line citations.
- **Verification:** Confirmed against repository route/middleware paths and existing route ownership/concurrency test suites (`auth.test.js`, `stores.test.js`, `products.test.js`).
- **Outcome:** Read-only compliance verification completed with zero source-file changes or commits by Code0.

### 3. Reservation, Expiry, and Admin Verification Review

- **Scope:** Correctness and risk review covering reservation workflows, expiry release, admin moderation, store verification states, token utilities, and error mapping.
- **Files Inspected:** Reservation and expiry services, admin routes and services, store verification handling, token utilities, and centralized error handling.
- **Findings:** Executed eight checks verifying transactional conditional updates, non-negative stock bounds, at-most-once stock restoration on expiry/cancel, pickup state rules, constant-time token comparison, and pending-only verification transitions, surfacing structured findings and top operational risks.
- **Verification:** Verified against backend transaction, expiry, and moderation suites (`reservations.test.js`, `expiry.test.js`, `v2-verification.test.js`).
- **Outcome:** Read-only technical review findings and top risks produced; zero source-file edits or commits created by Code0.

## Verified AI Tool Attribution (Antigravity & Code0)

 - **Google Antigravity (`Gemini 4 Hydrogen` / `gemini-4-hydrogen-xhigh` — Implementation Assistance):** Assisted with application implementation, tests, bug fixes, screenshots, and documentation through the development history ending at `cb8492e`. Antigravity also assisted with the release-hardening changes included in `3069067`; the final release commit itself was created by the developer.
- **Developer (Git Commit Author):** Created commit `3069067` (`feat: finalize StockSpot MERN assessment submission`). GitHub records `AK000055` as its author and committer.
- **Code0 (Read-Only Review — No Implementation):** Evidenced across one historical session containing six read-only/chat activities (three technical reviews listed above plus specification drafting in chat, repository-state inspection, and a repository gate check). Code0 authored `0` Git commits and made `0` source-file edits.

## Defect Log

### 2026-12-19 — Verification status omitted on non-location search

- **Found by**: Live QA (check R2), not by the automated tests.
- **Root cause**: A v1 test (`server/src/tests/search.test.js`) asserted the old search `store` shape without `verificationStatus`, and `server/src/services/searchService.js` gated selecting and returning `store.verificationStatus` behind `hasCoords`.
- **Fix**: Always select and return `store.verificationStatus` on `GET /api/products/search` regardless of whether `lat` and `lng` are provided, per the v2 amendment. Updated the v1 assertion in `server/src/tests/search.test.js` and added regression tests in `server/src/tests/v2-search-verification.test.js`.
- **Commit hash**: `451d7a8`

### 2026-12-20 — Vite left active on backend crash, proxy `INTERNAL_ERROR`, and `/api/health` DB status

- **Found by**: Local startup reliability and release-gate verification (`npm run dev` when `TOTP_ENC_KEY` or MongoDB readiness failed).
- **Root cause**: Root `concurrently` started Vite independently without env/DB preflight, `/api` proxy `ECONNREFUSED` failures rendered as raw `500` mapped to `INTERNAL_ERROR` by `client/src/api/client.js`, and `GET /api/health` returned `500 INTERNAL_ERROR` on disconnected MongoDB instead of `503 DATABASE_UNAVAILABLE`.
- **Fix**: Added `server/scripts/preflight.js` + `scripts/dev.mjs` orchestrator, `503 SERVICE_UNAVAILABLE` proxy handler in `client/vite.config.js`, distinct `SERVICE_UNAVAILABLE` / `DATABASE_UNAVAILABLE` / `INTERNAL_ERROR` classification in `client/src/api/client.js` & `ErrorState.jsx`, and `503 DATABASE_UNAVAILABLE` readiness handling on `GET /api/health` (`server/src/app.js`) backed by tests in `server/src/tests/health.test.js`, `server/src/tests/startupReliability.test.js`, and `client/src/tests/apiReliability.test.jsx`.
