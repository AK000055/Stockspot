# StockSpot

Find nearby stores with a specific product variant in stock right now and reserve it for a 30-minute in-store pickup hold.

StockSpot is a full-stack MERN application built around one unified catalog where every sellable variant is stored as a single `Product` document with a flexible key-value `attributes` map (for example `size`, `color`, `dial_size`, `strap`), supporting any retail category without category-specific database schemas.

---

## 1. Scope & Capabilities

### Implemented Workflow

- **Public Storefront & Live Search (`/`):** Anonymous visitors can search products across participating stores by keyword, category (including category discovery pills), brand, price range, city, 6-digit PIN code, optional mall name, dynamic variant `attr.<key>` pairs, stock status (`inStockOnly`), sort order, and optional browser geolocation (`lat`/`lng`/`radiusKm` with `sort=distance`).
- **Authenticated Customer Reservations (`/login`, `/register`, `/holds/:reservationId`, `/reservations`, `/account`):** Creating a pickup reservation (`POST /api/reservations`), viewing hold details (`/holds/:reservationId` / `GET /api/reservations/:id`), listing personal reservation history (`/api/customers/reservations`), and cancelling holds require a signed-in `customer` JWT. Anonymous and `store_admin`/`platform_reviewer` hold creation attempts are rejected (`401`/`403`) without modifying stock.
- **Transactional Stock Integrity & 30-Minute Hold Expiry:** Reservation creation, cancellation, expiry release, and deletion guards run inside MongoDB multi-document transactions (`session.withTransaction`). Expired `active` holds release back to `Product.stock` at most once across bounded read-time checks and a 60-second background sweep.
- **Store Admin Portal (`/admin/login`, `/admin/signup`, `/dashboard`, `/stores/:storeId/inventory`, `/stores/:storeId/reservations`):** Store admins manage multiple stores, optional coordinates, product variants, atomic relative stock adjustments (`PATCH /stock` with `+delta`/`-delta`), reservation pickup/cancel actions, verification requests with private document uploads, and optional TOTP two-factor authentication.
- **Platform Reviewer Moderation (`/admin/login` -> `/reviewer`):** CLI-provisioned `platform_reviewer` accounts inspect `pending`, `verified`, `rejected`, and `suspended` stores, review privately uploaded verification documents, and `approve`, `reject`, `suspend`, or `reinstate` stores with audit history. Suspended stores are hidden from public search/detail routes and blocked from accepting new holds.
- **Theme System:** Light, Dark, and System theme preference (`stockspot.theme`) with pre-paint initialization and accessible WCAG AA contrast.

### Explicit Out-of-Scope Boundaries

- Payments, deposits, invoices, or checkout flows
- POS/ERP integrations, external retailer APIs, or automated scraping
- Public product image uploads or media CDNs
- Embedded map tiles, live traffic, or in-app turn-by-turn routing (directions open externally in Google Maps)
- Legal registry lookups or government business-ownership verification
- SMS/email OTP, push notifications, offers/promotions, delivery/shipping, or cargo/vehicle booking

---

## 2. Tech Stack

- **Database:** MongoDB 8 + Mongoose 9 (replica set required for multi-document transactions)
- **Backend:** Node.js + Express 5 REST API, `jsonwebtoken` (`HS256`), `bcrypt` (default cost `12`), `express-rate-limit`, `multer`, `otpauth` (AES-256-GCM encrypted secrets)
- **Frontend:** React 19, Vite 8, Tailwind CSS v4, React Router 7, Framer Motion, Lucide React, Sonner
- **Quality & Testing:** ESLint 9 (`eslint.config.mjs`), Vitest 5, Supertest, `@testing-library/react` + `jsdom`

---

## 3. Repository Architecture

```text
stockspot/
├── package.json                 # Root monorepo scripts (dev, preflight, build, start, test, lint)
├── eslint.config.mjs            # Flat ESLint v9 rules across server/, client/, and scripts/
├── scripts/
│   └── dev.mjs                  # Coordinated dev orchestrator (preflight, /api/health wait, crash teardown)
├── .env.example                 # Template for backend/dev/seed/test environment variables
├── .gitignore                   # Excludes .env files, node_modules, dist, uploads, logs
├── SPEC.md                      # Technical specification (data models, API, rules, tests)
├── ACTIVITY_LOG.md              # Engineering commit, hardening, AI attribution, and defect log
├── docs/screenshots/            # Latest desktop and mobile UI screenshots
├── server/
│   ├── package.json
│   ├── .env.test.example        # Minimal test-only template
│   ├── scripts/
│   │   ├── preflight.js         # Env & MongoDB replica-set validation without printing secrets
│   │   ├── provision-reviewer.js # CLI provisioning for platform_reviewer accounts
│   │   └── seed-demo.js         # Idempotent demo data + sample stores/products seeder
│   └── src/
│       ├── index.js             # Startup entrypoint, replica-set check, sweep start, shutdown
│       ├── app.js               # Express app, security headers, CORS, JSON limit, health/DB guard, routes
│       ├── config/              # Env validator, Mongo connector, injectable test clock
│       ├── jobs/                # 60s expiry sweep runner
│       ├── middleware/          # Auth & role guards, store ownership, upload, rate limits, validation
│       ├── models/              # User, Store, Product, Reservation Mongoose models
│       ├── routes/              # authRoutes, customerRoutes, storeRoutes, adminRoutes, productRoutes, reservationRoutes
│       ├── services/            # Auth, TOTP encryption, store/product/search/reservation/expiry logic
│       ├── utils/               # Regex escaping and crypto helpers
│       └── tests/               # 18 Vitest + Supertest integration, startup, security & concurrency suites
└── client/
    ├── package.json
    ├── .env.example             # Optional VITE_API_BASE_URL override
    ├── vite.config.js           # /api proxy with 503 fallback, chunk splitting, Vitest jsdom config
    └── src/
        ├── App.jsx              # Router, RoleRoute guards, ErrorBoundary, ThemeProvider, AuthProvider
        ├── api/                 # Fetch client (distinct service/DB/auth/validation/internal errors) and allowlisted helpers
        ├── components/          # Accessible shared UI primitives, badges, nav, dialogs
        ├── context/             # AuthContext and ThemeContext
        ├── lib/                 # Query serializer, Google Maps links, formatters, storage
        ├── pages/               # Customer, storefront, admin, and reviewer views
        └── tests/               # 6 Vitest + React Testing Library suites (unit, API reliability, validation, UI flows)
```

---

## 4. Prerequisites

- **Node.js 20+** and **npm**
- **MongoDB running as a replica set** (local single-node `rs0` or MongoDB Atlas):
  - Multi-document transactions require a replica set (`hello.setName` or Atlas `isdbgrid`).
  - Starting the API against a standalone `mongod` fails fast during startup with exit code `1`.

---

## 5. Clean-Clone Setup & Running Locally

### 1. Install dependencies

Root, backend, and frontend manage separate lockfiles:

```bash
git clone <repository-url>
cd stockspot
npm ci
npm --prefix server ci
npm --prefix client ci
```

### 2. Configure environment variables

Copy `.env.example` to `.env` at the repository root and set required secrets (never commit `.env`; wrap secrets containing `#` or spaces in double quotes):

```bash
cp .env.example .env
```

Generate a dedicated 32-byte (`64` hex characters) `TOTP_ENC_KEY` and strong `JWT_SECRET`:

```bash
node -e "console.log('JWT_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('TOTP_ENC_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
```

Minimum local `.env` template:

```ini
PORT=4000
BODY_LIMIT=100kb
CORS_ORIGIN=

MONGODB_URI=mongodb://127.0.0.1:27017/stockspot?replicaSet=rs0
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/stockspot_test?replicaSet=rs0

JWT_SECRET=<at-least-32-random-characters>
JWT_EXPIRES_IN=24h
BCRYPT_ROUNDS=12

# Required in all environments (exactly 64 hex chars / 32 bytes; never falls back to JWT_SECRET)
TOTP_ENC_KEY=<64-hex-characters>

AUTH_LOGIN_LIMIT=10
AUTH_SIGNUP_LIMIT=5
AUTH_MFA_LIMIT=10
AUTH_WINDOW_MINUTES=15
EXPIRY_SWEEP_INTERVAL_MS=60000
EXPIRY_BATCH_SIZE=100
```

Optionally copy `client/.env.example` to `client/.env` only when deploying the built frontend without Vite's `/api` proxy (`VITE_API_BASE_URL`).

### 3. Start MongoDB as a single-node replica set (`rs0`)

Start `mongod`:

```bash
# macOS / Linux
mongod --replSet rs0 --dbpath /path/to/data/rs0 --port 27017 --bind_ip 127.0.0.1
```

```powershell
# Windows PowerShell
New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\MongoDB\data\rs0" | Out-Null
& "$env:LOCALAPPDATA\MongoDB\mongodb-win32-x86_64-windows-8.0.4\bin\mongod.exe" --replSet rs0 --dbpath "$env:LOCALAPPDATA\MongoDB\data\rs0" --port 27017 --bind_ip 127.0.0.1
```

Initialize `rs0` once on a fresh data directory:

```bash
mongosh --eval "rs.initiate()"
# Confirm rs.status().myState === 1 (PRIMARY)
```

### 4. Provision the first Platform Reviewer (CLI only)

`platform_reviewer` accounts cannot be created via public signup endpoints. Provision a reviewer securely via CLI:

```powershell
# Windows PowerShell
$env:STOCKSPOT_PROVISION_CONFIRM = "yes"
$env:REVIEWER_EMAIL = "reviewer@stockspot.local"
$env:REVIEWER_PASSWORD = "<12-to-72-utf8-bytes-password>"
npm --prefix server run provision:reviewer
```

```bash
# macOS / Linux / Git Bash
STOCKSPOT_PROVISION_CONFIRM=yes \
REVIEWER_EMAIL="reviewer@stockspot.local" \
REVIEWER_PASSWORD="<12-to-72-utf8-bytes-password>" \
npm --prefix server run provision:reviewer
```

Provisioning safety checks:
- Requires `STOCKSPOT_PROVISION_CONFIRM=yes`.
- Rejects `_test` database names.
- Requires `REVIEWER_PASSWORD` between `12` and `72` UTF-8 bytes and never prints passwords or secrets.
- Refuses to overwrite existing non-reviewer accounts (`customer` or `store_admin`).

### 5. Seed sample demo catalog data (optional)

`seed-demo.js` is idempotent and requires `STOCKSPOT_SEED_CONFIRM=yes`, `REVIEWER_PASSWORD` (`8–72` UTF-8 bytes), and a `MONGODB_URI` whose DB name ends in `stockspot` (never `_test`):

```powershell
$env:STOCKSPOT_SEED_CONFIRM = "yes"
$env:REVIEWER_PASSWORD = "<8-to-72-utf8-bytes-password>"
npm --prefix server run seed:demo
```

### 6. Start backend and frontend

Always start the full local stack from the **repository root** using:

```bash
npm run dev
```

Root `npm run dev` runs backend preflight checks (environment validation and MongoDB replica-set readiness), waits for `GET /api/health` to report ready, launches Vite with `/api` proxying, and terminates Vite automatically if the backend crashes. Running Vite independently (for example `npm --prefix client run dev` or `npx vite` inside `client/`) bypasses those coordinated development startup checks and can leave the UI open without a working backend.

- Backend API: `http://localhost:4000` (health check: `GET http://localhost:4000/api/health` -> `{"status":"ok","db":"connected","replicaSet":true}`)
- Frontend UI: `http://localhost:5173` (Vite proxies `/api/*` to port `4000`)

---

## 6. Environment Variables Reference

| Variable | File | Required | Default | Purpose |
| --- | --- | --- | --- | --- |
| `PORT` | Root `.env` | No | `4000` | Express server listen port |
| `MONGODB_URI` | Root `.env` | **Yes** | — | MongoDB replica set / Atlas URI |
| `TEST_MONGODB_URI` | Root `.env` | **Yes (tests)** | — | Vitest DB URI; database name **must end in `_test`** |
| `JWT_SECRET` | Root `.env` | **Yes** | — | HS256 signing key (min 32 chars outside `NODE_ENV=test`) |
| `TOTP_ENC_KEY` | Root `.env` | **Yes** | — | Dedicated 64-hex (32-byte) AES-256-GCM key for admin TOTP secrets; server fails fast on startup if missing/invalid |
| `JWT_EXPIRES_IN` | Root `.env` | No | `24h` | JWT expiry duration |
| `BCRYPT_ROUNDS` | Root `.env` | No | `12` | Password bcrypt cost (`10–31`, server min `10`) |
| `AUTH_LOGIN_LIMIT` | Root `.env` | No | `10` | Max login requests per IP per window |
| `AUTH_SIGNUP_LIMIT` | Root `.env` | No | `5` | Max signup requests per IP per window |
| `AUTH_MFA_LIMIT` | Root `.env` | No | `10` | Max `/api/auth/totp/verify` requests per IP per window |
| `AUTH_WINDOW_MINUTES` | Root `.env` | No | `15` | Auth rate-limit window duration (minutes) |
| `EXPIRY_SWEEP_INTERVAL_MS` | Root `.env` | No | `60000` | Periodic background expiry sweep interval (ms) |
| `EXPIRY_BATCH_SIZE` | Root `.env` | No | `100` | Max expired reservations processed per sweep/read batch |
| `BODY_LIMIT` | Root `.env` | No | `100kb` | JSON payload size ceiling (`413 PAYLOAD_TOO_LARGE` when exceeded) |
| `CORS_ORIGIN` | Root `.env` | No | `""` | Comma-separated allowed origins when not using Vite proxy |
| `VERIFICATION_UPLOAD_DIR` | Root `.env` | No | `server/uploads/verifications` | Private local disk folder for verification uploads |
| `REVIEWER_PASSWORD` | Env/CLI | **Scripts only** | — | Password for `provision:reviewer` (`12–72` bytes) or `seed:demo` (`8–72` bytes) |
| `REVIEWER_EMAIL` / `REVIEWER_NAME` | Env/CLI | **Provision CLI** | `Platform Reviewer` | Identity created by `provision:reviewer` |
| `DEMO_ADMIN_PASSWORD` | Env/CLI | No | Seed fallback | Password for seeded demo `store_admin` accounts |
| `VITE_API_BASE_URL` | `client/.env` | No | `""` | Optional API origin override for standalone frontend hosting |

> **Key Rotation Caveat (`TOTP_ENC_KEY`):** Changing `TOTP_ENC_KEY` invalidates existing `totpSecretEncrypted` and `totpPendingSecretEncrypted` records in MongoDB unless secrets are re-encrypted with a migration before switching keys.

---

## 7. Available Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Recommended root dev startup: run preflight, wait for `/api/health`, start Express and Vite together, and stop Vite on backend exit |
| `npm run preflight` | Validate backend env config (`TOTP_ENC_KEY`, `JWT_SECRET`, `MONGODB_URI`) and MongoDB replica-set readiness without starting servers |
| `npm test` | Run full backend (`server/`) and frontend (`client/`) test suites |
| `npm run test:server` | Run backend Vitest + Supertest integration, security, and concurrency suites (`TEST_MONGODB_URI` required) |
| `npm run test:client` | Run frontend Vitest + React Testing Library suites (`jsdom`) |
| `npm run lint` | Run ESLint v9 across both `server/` and `client/` (`eslint.config.mjs`) |
| `npm run build` | Build production Vite client bundle into `client/dist/` |
| `npm --prefix client run preview` | Preview production frontend locally with `/api` proxy |
| `npm start` | Run backend production server (`node server/src/index.js`) |
| `npm --prefix server run provision:reviewer` | Securely provision a `platform_reviewer` account via CLI |
| `npm --prefix server run seed:demo` | Idempotent demo data seeder (requires confirmation env) |

---

## 8. Application Routes & REST API Summary

### Frontend Pages

| Role | Routes | Summary |
| --- | --- | --- |
| Public / Shopper | `/`, `/login`, `/register` | Product search, filters, geolocation sort, category pills, external Maps links, customer login & signup |
| Authenticated `customer` | `/holds/:reservationId`, `/reservations`, `/account` | Live 30-min countdown & pickup contact on hold detail page, hold history, cancel active holds, update profile name |
| `store_admin` | `/admin/login`, `/admin/signup`, `/dashboard`, `/admin/dashboard`, `/stores/:storeId/inventory`, `/stores/:storeId/reservations` | Store CRUD, verification upload request, product & attribute management, atomic stock `+/-`, reservation handoff/cancel, TOTP 2FA enrollment |
| `platform_reviewer` | `/admin/login`, `/reviewer`, `/admin/verification` | Inspection of `pending`, `verified`, `rejected`, and `suspended` stores; private document download; `approve`, `reject`, `suspend`, `reinstate` actions |

### REST API Endpoints (`/api`)

- **System:** `GET /api/health`
- **Authentication & Profile:**
  - Store Admin / Reviewer: `POST /api/auth/signup`, `POST /api/auth/login`
  - Customer: `POST /api/auth/customer/signup`, `POST /api/auth/customer/login`
  - Shared Profile: `GET /api/auth/me`, `PATCH /api/auth/me`
  - Admin TOTP 2FA: `POST /api/auth/totp/setup`, `POST /api/auth/totp/enable`, `POST /api/auth/totp/verify`, `POST /api/auth/totp/disable`
- **Stores & Verification:**
  - `POST /api/stores`, `GET /api/stores`, `GET /api/stores/:storeId`, `PATCH /api/stores/:storeId`, `DELETE /api/stores/:storeId`
  - `POST /api/stores/:storeId/verification-request` (supports optional up to 3 PDF/PNG/JPEG/WEBP uploads via `multipart/form-data`)
  - `GET /api/stores/:storeId/verification-documents/:docId` (store owner download only)
- **Platform Reviewer:**
  - `GET /api/admin/verifications`, `PATCH /api/admin/stores/:storeId/verification`, `GET /api/admin/stores/:storeId/verification-documents/:docId`
- **Products & Public Search:**
  - `GET /api/products/search`, `GET /api/products/:productId`
  - `POST /api/stores/:storeId/products`, `GET /api/stores/:storeId/products`, `PATCH /api/products/:productId`, `DELETE /api/products/:productId`, `PATCH /api/products/:productId/stock`
- **Reservations:**
  - `POST /api/reservations` (`customer` JWT required)
  - `GET /api/customers/reservations` (`customer` JWT required)
  - `GET /api/reservations/:reservationId`, `PATCH /api/reservations/:reservationId/cancel` (owning `customer` or owning `store_admin` JWT required)
  - `PATCH /api/reservations/:reservationId/pickup`, `GET /api/stores/:storeId/reservations` (owning `store_admin` JWT required)

Standard JSON error shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable error summary",
    "details": [{ "field": "pinCode", "message": "Must be a 6-digit number" }]
  }
}
```

---

## 9. Location & Geospatial Behavior

StockSpot intentionally separates four location mechanisms without external paid APIs:

1. **Browser Geolocation (Client State Only):** Clicking **"Use my location"** invokes `navigator.geolocation.getCurrentPosition`. Coordinates are held strictly in transient React state (never `localStorage`) and used only when the user grants permission.
2. **External Directions Links:** Store cards and confirmed holds render **"Open in Google Maps"** using `google.com/maps/dir/` (including user origin when coordinates exist) or `google.com/maps/search/`. No map tiles or routing execute inside StockSpot.
3. **MongoDB `$geoWithin` Distance Search:** Participating stores that saved optional `latitude`/`longitude` (`2dsphere` sparse index) can be filtered by `radiusKm` (`0.1–50 km`) and sorted by server-computed straight-line haversine distance (`distanceKm`), bounded at `500` stores per radius query and `5,000` matching products when sorting by distance. StockSpot does not claim comprehensive regional store coverage beyond participating registered stores with saved coordinates.
4. **Manual City / PIN / Mall Fallback:** Public product search always supports `city`, 6-digit `pinCode`, and `mallName` filters so stores without coordinates and shoppers who decline location access can still search and reserve.

---

## 10. Security & Restricted Data Isolation

- **Mandatory Customer Reservations & Role Separation:** All JWTs are signed/verified strictly with `HS256` and explicit `roles` (`customer`, `store_admin`, `platform_reviewer`). Client-supplied `role` fields return `400 VALIDATION_ERROR`. Customer reservation routes isolate records by `customerId`, and anonymous `X-Reservation-Token` access is rejected (`401`).
- **TOTP Secret Encryption (`TOTP_ENC_KEY`):** Admin MFA secrets are encrypted with AES-256-GCM (random 12-byte IV + auth tag verification) using the dedicated 32-byte `TOTP_ENC_KEY` environment variable across all environments with zero `JWT_SECRET` fallback.
- **Public Response Isolation:** Public endpoints (`GET /api/products/search`, `GET /api/products/:productId`, `GET /api/stores/:storeId`, and customer hold store embeds) omit `verificationDocuments`, `verificationHistory`, `gstin`, `rejectionReason`, `suspendedReason`, `suspendedAt`, `createdBy`, `verifiedBy`, `verifiedAt`, and `verificationRequestedAt`. Suspended stores return `404` publicly and block new holds (`403`).
- **Verification Document Storage & Validation:** Uploaded documents undergo extension, MIME, size (`2 MB`, max `3` files), and magic-byte header verification (`PDF`, `PNG`, `JPEG`, `WEBP`), are stored outside public static routes, and stream only to the owning store admin or a `platform_reviewer` with `X-Content-Type-Options: nosniff`.
- **Global Express Hardening:** Strict body allowlists reject unknown fields with `400`, payloads above `BODY_LIMIT` return `413 PAYLOAD_TOO_LARGE`, regex search strings are metacharacter-escaped, `X-Powered-By` is disabled, and `nosniff`, `DENY`, and `no-referrer` security headers apply globally.

---

## 11. Known Limitations

- **MongoDB Replica Set Requirement:** Transactional stock updates and deletion guards require MongoDB to run as a replica set (`rs0` locally or Atlas); standalone `mongod` instances are rejected on startup.
- **Single-Instance Sweep & Memory Rate Limiters:** The 60-second expiry sweep (`setInterval`) and `express-rate-limit` memory counters are in-process; horizontal multi-instance scaling would require shared Redis rate-limit storage and a distributed sweep lock.
- **Straight-Line Distance & Partial Coordinate Coverage:** `$geoWithin` (`$centerSphere`) computes straight-line distance only across stores with saved `location` coordinates, capped at `500` stores and `5,000` distance-sorted products.
- **Regex Substring Search Scaling:** Escaped case-insensitive regex filters (`q`, `mallName`, `attr.<key>`) do not utilize full-text or prefix indexes at 100k+ SKU scale.
- **TOTP Encryption Key Rotation:** Rotating `TOTP_ENC_KEY` invalidates stored encrypted admin MFA secrets unless existing ciphertext is migrated first.
- **Legacy Historical Records:** Pre-hardening reservations saved before mandatory customer login retain `customerId: null` in MongoDB, while all new holds enforce `customer` authentication.

---

## 12. Screenshots (`docs/screenshots/`)

Latest desktop (`1280x800`) and mobile (`390x844`) UI screenshots captured against the live application are stored under [`docs/screenshots/`](./docs/screenshots):

![StockSpot Shopper Home (Light)](./docs/screenshots/home-light.png)
![StockSpot Authenticated Pickup Hold](./docs/screenshots/hold.png)
![StockSpot Reviewer Verification Queue](./docs/screenshots/reviewer.png)

- **Shopper discovery & themes:** `home-light.png`, `home-light-mobile.png`, `home-dark.png`, `home-dark-mobile.png`, `search-distance.png`, `search-distance-mobile.png`
- **Customer authentication, holds & details:** `customer-login.png`, `customer-reservations.png`, `hold.png`, `hold-mobile.png`
- **Store admin & reviewer portals:** `admin-login.png`, `admin-login-mobile.png`, `dashboard.png`, `dashboard-mobile.png`, `inventory.png`, `reservations.png`, `reviewer.png`, `reviewer-mobile.png`

---

## 13. Implementation Notes & Frontend Deviations

- **Mongoose 9 API compatibility:** `findOneAndUpdate` uses `{ returnDocument: "after" }`, and `Reservation.exists(...)` chains `.session(session)` cleanly inside transactions.
- **Inventory responsive breakpoint (`1024px` / `lg`):** [`client/src/pages/InventoryPage.jsx`](./client/src/pages/InventoryPage.jsx) renders stacked cards below `1024px` (`lg:hidden`) and multi-column tables from `lg` (`hidden lg:block`) to avoid horizontal overflow on tablet viewports.
- **Vite bundle chunk splitting:** [`client/vite.config.js`](./client/vite.config.js) splits `react-vendor` and `motion-vendor` chunks so production builds emit zero chunk-size warnings.
- **Post-v1/v2 UI & reliability polish:** Added mobile navbar wrap fixes, category discovery pills, customer auth portals, preflight/dev orchestration (`npm run dev`), Vite `/api` `503` proxy handling, and `503 DATABASE_UNAVAILABLE` health checks.

---

## 14. AI Tool Usage & Engineering Log

- **Google Antigravity (`Gemini 4 Hydrogen` — Implementation Assistance):** Used to develop application code, tests, bug fixes, screenshots, and documentation. The implementation history through `cb8492e` is recorded in `ACTIVITY_LOG.md`. Release-hardening work prepared with Antigravity was committed by the developer in `3069067`.
- **Code0 (Read-Only Analysis Only):** Used in **one historical session** containing six interactions for specification drafting in chat, repository-state inspection, repository gate checking, and three read-only technical code reviews. Code0 did **not** implement application code, modify repository source files, or create Git commits.

| Review Activity | Code0 Contribution (Read-Only) | Developer Verification | Outcome & Attribution Note |
| --- | --- | --- | --- |
| Authentication & Security Review | Inspected `auth.js`, `authService.js`, and `rateLimit.js`; executed 6 checks and reported 4 ranked findings covering bcrypt's 72-byte silent truncation, DB-error handling, and in-memory rate-limit limits. | Reviewed file behavior against auth routes, unit/integration suites (`auth.test.js`, `authService.test.js`), and `SPEC.md`. | Zero code written by Code0. Antigravity commits `6222e0e` and `f18d4b6` later added the password byte-length guard (temporal order known; causation cannot be established). |
| API & Ownership Compliance Review | Inspected 9 files (auth, rate limiting, routes, ownership middleware, services, and `SPEC.md` cross-references); produced `A1`–`A8` and `O1`–`O7` checks with file/line evidence on role separation, ownership scoping, and atomic conditional stock updates. | Cross-checked cited file/line behavior and access/ownership test suites (`auth.test.js`, `stores.test.js`, `products.test.js`). | Read-only compliance verification recorded; zero repository source files modified by Code0. |
| Reservation, Expiry & Admin Verification Review | Inspected reservation/expiry services, admin routes/services, store verification handling, token utilities, and error handling; ran 8 checks on transactional updates, stock bounds, at-most-once restoration, pickup transitions, constant-time token comparison, and pending-only verification transitions, identifying findings and top risks. | Checked transactional behavior and verification workflows against `reservations.test.js`, `expiry.test.js`, and `v2-verification.test.js`. | Risks and verification findings documented; zero repository commits or code edits created by Code0. |

---

## 15. Further Documentation

- [`SPEC.md`](./SPEC.md) — Complete data models, business rules, validation matrix, API contract, expiry design, and test plan.
- [`ACTIVITY_LOG.md`](./ACTIVITY_LOG.md) — Step-by-step build commits and QA verification log.
