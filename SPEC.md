# StockSpot Technical Specification

StockSpot is a multi-store inventory and pickup-reservation web application. Shoppers search nearby stores for any product category in stock right now and place a 30-minute hold for pickup. Store admins manage their stores, product variants, stock counts, and pickup reservations.

Fixed stack: MongoDB (replica set) with Mongoose, Express.js REST API on Node.js, React with Vite, monorepo with `client/` and `server/` folders, and JWT authentication.

---

## 1. Problem and target users

Shoppers often need an item the same day and do not know which nearby physical store actually has the exact variant in stock. Calling stores one by one wastes time, and items can sell out before the shopper arrives. Store admins at independent or multi-location retail shops need a simple way to publish current variant counts without integrating complex point-of-sale (POS) systems.

Target users:

- **Shoppers**: Local buyers searching by city, PIN code, or mall name for an immediately available variant (for example, a specific shoe size or watch color) and holding it for 30 minutes while they travel to the store.
- **Store admins**: Store owners or managers who register stores, maintain variant inventory across any product category, and fulfill or cancel pickup reservations.

---

## 2. Scope

### In-scope

- Store admin signup and login using JWT authentication with rate-limited auth endpoints.
- Multi-store management by authenticated store admins (create, list, read, update, delete).
- Category-agnostic product variant management where each sellable variant is one `Product` document with a flexible `attributes` map.
- Atomic stock adjustments that never allow stock to drop below zero.
- Public shopper product search filtered by location (city, PIN code, optional mall name, or browser-provided coordinates and radius with distance sorting), category, brand, keyword, price range, stock availability, and dynamic variant attributes.
- Optional store coordinates (`location` GeoJSON Point) and an external Google Maps directions link per store.
- **v2 amendment**: Optional store coordinates and radius search are allowed. See Section 7. This amends fixed decision 5 for v2.
- Unauthenticated shopper reservation creation (30-minute hold) returning a one-time reservation token (with only its SHA-256 hash persisted), plus reservation lookup (with store pickup contact embed) and cancellation using that token.
- Store admin reservation listing, lookup, cancellation, and pickup completion (`picked_up`).
- Store verification workflow: store admin verification requests (with optional GSTIN format check) reviewed and approved/rejected by a platform reviewer.
- Dedicated separate admin sign-in page for store admins and platform reviewers, plus light, dark, and system theme preferences.
- Optional TOTP authenticator-app two-factor authentication for store admins `[STRETCH]`.
- Transactional stock updates and automatic release of expired holds at read time and via a periodic background sweep without double-counting stock.

### Out-of-scope

- Payments, deposits, checkout flows, or invoicing.
- POS sync, ERP webhooks, external retailer APIs, or web scraping.
- Product images, media uploads, or CDN storage.
- Map tiles, in-app turn-by-turn routing, real-time traffic, and any external mapping or routing service.
- Legal proof of business ownership (documents or registry checks).
- SMS or email OTP, or push notifications.
- Delivery, shipping, courier dispatch, or order tracking.
- Cargo or vehicle booking.
- Shopper accounts or shopper login.
- Offers or promotions.
- Multi-staff role hierarchies within a single store.

---

## 3. User roles and user stories

### Store admin

- **SA-1**: As a store admin, I want to sign up and log in with email and password so that I receive a JWT to manage my stores securely.
- **SA-2**: As a store admin, I want to create, list, view, update, and delete my stores (when empty of products) with city, PIN code, optional mall name, address, and phone so shoppers can locate them.
- **SA-3**: As a store admin, I want to create, list, update, and delete product variants in any category using flexible key-value attributes so I do not need category-specific forms.
- **SA-4**: As a store admin, I want to adjust a product's stock up or down atomically so inventory stays accurate and never drops below zero.
- **SA-5**: As a store admin, I want to view all reservations for my store (filtered by status) and mark active ones as picked up or cancelled so I can manage in-store handoff.
- **SA-6**: As a store admin, I want to be blocked from editing, deleting, or viewing another admin's stores, products, or reservations so store data remains isolated.
- **SA-7**: As a store admin, I want to request verification for my store so shoppers can trust it.
- **SA-8**: As a store admin, I want to sign in on a separate admin sign-in page.
- **SA-9 `[STRETCH]`**: As a store admin, I want an optional authenticator-app code at sign-in.

### Shopper

- **SH-1**: As a shopper, I want to search in-stock products without signing in by city, PIN code, mall name, keyword, category, brand, price, and variant attributes so I can find exact items nearby.
- **SH-2**: As a shopper, I want to view a single product's details and reserve one or more units using my name and phone number so the store holds them for 30 minutes and gives me a one-time reservation token.
- **SH-3**: As a shopper, I want my reservation request to fail cleanly if another shopper takes the last unit right before me so stock is never oversold.
- **SH-4**: As a shopper, I want to view or cancel my active reservation using my reservation ID and one-time reservation token so I can verify my hold or return the stock to the store immediately.
- **SH-5**: As a shopper, I want stores sorted by distance from my location so I can find nearby stock.
- **SH-6**: As a shopper, I want an "Open in Google Maps" link to a store so I can get directions.
- **SH-7**: As a shopper, I want the store address and phone on my hold page after reserving, without logging in.

### Platform reviewer

- **PR-1**: As a platform reviewer, I want to approve or reject verification requests with a reason.

---

## 4. Data models

All models use Mongoose schemas with automatic `createdAt` and `updatedAt` timestamps (`Date`).

### User

Represents an authenticated store admin or platform reviewer account.

| Field | Type | Required | Constraints | Default |
| --- | --- | --- | --- | --- |
| `_id` | ObjectId | Auto | MongoDB primary key | Auto-generated |
| `name` | String | Yes | Trimmed, length 2 to 80 | None |
| `email` | String | Yes | Trimmed, lowercase, unique, valid email format, max 254 | None |
| `passwordHash` | String | Yes | Bcrypt hash (cost factor 12; never returned in API responses) | None |
| `role` | String | Yes | Enum: `store_admin`, `platform_reviewer`; server-assigned (`platform_reviewer` accounts are created only by the seed script; clients cannot choose a role) | `store_admin` |
| `totpEnabled` `[STRETCH]` | Boolean | No | Indicates whether authenticator TOTP MFA is active | `false` |
| `totpSecretEncrypted` `[STRETCH]` | String | No | Encrypted with AES-256-GCM using `TOTP_ENC_KEY` from the environment; `select: false`, never returned | `null` |
| `createdAt` | Date | Auto | Managed by Mongoose timestamps | Current time |
| `updatedAt` | Date | Auto | Managed by Mongoose timestamps | Current time |

**Indexes (`User`):**

| Index | Options | Reason |
| --- | --- | --- |
| `{ email: 1 }` | `unique: true` | Enforces one account per email and speeds up login lookup. |

**Illustrative `User` document (plain text field list):**
- `_id`: 6762a1b2c3d4e5f600000001
- `name`: Asha Rao
- `email`: asha@kicksstore.in
- `passwordHash`: $2b$12$...
- `role`: store_admin

---

### Store

Represents a physical retail store managed by one `User`.

| Field | Type | Required | Constraints | Default |
| --- | --- | --- | --- | --- |
| `_id` | ObjectId | Auto | MongoDB primary key | Auto-generated |
| `createdBy` | ObjectId | Yes | References `User._id` | None |
| `name` | String | Yes | Trimmed, length 2 to 100 | None |
| `city` | String | Yes | Trimmed, lowercase, length 2 to 60 | None |
| `pinCode` | String | Yes | Trimmed, exact 6-digit string (`000000` to `999999`) | None |
| `mallName` | String | No | Trimmed, length 1 to 100 when present | `null` |
| `address` | String | Yes | Trimmed, length 5 to 200 | None |
| `phone` | String | Yes | Trimmed, exact 10-digit numeric string | None |
| `location` | GeoJSON Point (`{ type, coordinates }`) | No | `type: "Point"`, `coordinates: [longitude, latitude]` (`-180` to `180`, `-90` to `90`); latitude and longitude must be provided together or not at all | `undefined` (omitted when unset) `[ASSUMPTION]` |
| `gstin` | String | No | Trimmed uppercase `[ASSUMPTION]`, exactly 15 characters matching `/^[0-9A-Z]{15}$/` (format check only) | `null` |
| `verificationStatus` | String | Yes | Enum: `unverified`, `pending`, `verified`, `rejected`; server-managed only | `unverified` |
| `verificationRequestedAt` | Date | No | Timestamp of latest verification request | `null` |
| `verifiedAt` | Date | No | Timestamp when marked `verified` | `null` |
| `verifiedBy` | ObjectId | No | References `User._id` of reviewing `platform_reviewer` | `null` |
| `rejectionReason` | String | No | Trimmed, length 1 to 300 when present | `null` |
| `createdAt` | Date | Auto | Managed by Mongoose timestamps | Current time |
| `updatedAt` | Date | Auto | Managed by Mongoose timestamps | Current time |

**Indexes (`Store`):**

| Index | Options | Reason |
| --- | --- | --- |
| `{ createdBy: 1 }` | Standard | Lists all stores created by an admin and checks store ownership quickly. |
| `{ city: 1, pinCode: 1 }` | Standard | Filters nearby stores by city and PIN code during product search. |
| `{ pinCode: 1 }` | Standard | Supports PIN-code-only store filtering during product search. |
| `{ location: "2dsphere" }` | `sparse: true` | Accelerates `$geoWithin` radius filtering while excluding stores without saved coordinates. |
| `{ verificationStatus: 1, createdAt: -1 }` | Standard | Lists verification requests for the `platform_reviewer` queue ordered newest-first. |

**Illustrative `Store` document (plain text field list):**
- `_id`: 6762a1b2c3d4e5f600000010
- `createdBy`: 6762a1b2c3d4e5f600000001
- `name`: Urban Stride Footwear
- `city`: bengaluru
- `pinCode`: 560001
- `mallName`: Orion Mall
- `address`: Shop 24, Ground Floor, Brigade Gateway
- `phone`: 9876543210

---

### Product

Represents one sellable variant at one `Store`. There is no category-specific schema; all variant options live in `attributes`.

| Field | Type | Required | Constraints | Default |
| --- | --- | --- | --- | --- |
| `_id` | ObjectId | Auto | MongoDB primary key | Auto-generated |
| `storeId` | ObjectId | Yes | References `Store._id` | None |
| `name` | String | Yes | Trimmed, length 2 to 120 | None |
| `brand` | String | Yes | Trimmed, length 1 to 80 | None |
| `category` | String | Yes | Trimmed, lowercase, length 2 to 50 | None |
| `sku` | String | No | Trimmed, length 1 to 64 when present; unique per `storeId` | `null` |
| `price` | Number | Yes | Finite number, min `0`, no upper price ceiling | None |
| `stock` | Number | Yes | Integer, min `0`, max `1000000` `[ASSUMPTION]` | `0` |
| `attributes` | Map of String to String | Yes | 0 to 20 entries; keys lowercase `[a-z0-9_]` length 1 to 30; values trimmed length 1 to 60 | `{}` |
| `createdAt` | Date | Auto | Managed by Mongoose timestamps | Current time |
| `updatedAt` | Date | Auto | Managed by Mongoose timestamps | Current time |

**Indexes (`Product`):**

| Index | Options | Reason |
| --- | --- | --- |
| `{ storeId: 1, category: 1 }` | Standard | Lists a store's inventory and filters by category within that store. |
| `{ storeId: 1, sku: 1 }` | `unique: true`, `partialFilterExpression: { sku: { $type: "string" } }` | Enforces unique SKUs per store when SKU is provided while allowing multiple products with `sku: null`. |
| `{ category: 1, stock: 1, price: 1 }` | Standard | Accelerates public searches filtered by category and in-stock status sorted by price. |
| `{ brand: 1, stock: 1 }` | Standard | Accelerates public searches filtered by brand and in-stock status. |
| `{ storeId: 1, stock: 1, price: 1 }` | Standard | Accelerates store-scoped product searches after city/PIN code store resolution. |

**Illustrative `Product` documents across categories (plain text field lists):**

- Shoe variant: `_id`: `...0101`, `storeId`: `...0010`, `name`: `Pegasus 41 Running Shoe`, `brand`: `Nike`, `category`: `shoes`, `sku`: `NK-P41-9-BLK`, `price`: `11995`, `stock`: `3`, `attributes`: `{ size: "UK 9", color: "black", gender: "unisex" }`
- Watch variant: `_id`: `...0102`, `storeId`: `...0011`, `name`: `G-Shock GA-2100`, `brand`: `Casio`, `category`: `watches`, `sku`: `CS-GA2100-OLV`, `price`: `8995`, `stock`: `2`, `attributes`: `{ strap: "resin", color: "olive", dial_size: "45mm" }`
- Clothing variant: `_id`: `...0103`, `storeId`: `...0012`, `name`: `Oxford Button-Down Shirt`, `brand`: `Fabindia`, `category`: `clothing`, `sku`: `null`, `price`: `2499`, `stock`: `5`, `attributes`: `{ size: "L", color: "white", fit: "regular" }`
- Luggage variant: `_id`: `...0104`, `storeId`: `...0013`, `name`: `Octolite Spinner Cabin`, `brand`: `Samsonite`, `category`: `luggage`, `sku`: `SM-OCT-55-NVY`, `price`: `14500`, `stock`: `1`, `attributes`: `{ size: "55cm", color: "navy", shell: "hard" }`

---

### Reservation

Represents a 30-minute stock hold placed by a shopper for pickup at a store.

| Field | Type | Required | Constraints | Default |
| --- | --- | --- | --- | --- |
| `_id` | ObjectId | Auto | MongoDB primary key | Auto-generated |
| `productId` | ObjectId | Yes | References `Product._id` | None |
| `storeId` | ObjectId | Yes | References `Store._id` | None |
| `shopperName` | String | Yes | Trimmed, length 2 to 80 | None |
| `shopperPhone` | String | Yes | Trimmed, exact 10-digit numeric string (contact metadata only, never used for authorization) | None |
| `quantity` | Number | Yes | Integer, min `1`, max `10` | None |
| `status` | String | Yes | Enum: `active`, `picked_up`, `expired`, `cancelled` | `active` |
| `tokenHash` | String | Yes | Exact 64-character lowercase hex SHA-256 hash of the one-time reservation token (never returned in API responses) | None |
| `productSnapshot` | Object | Yes | Contains `name` (String), `brand` (String), `price` (Number), `attributes` (Map of String to String) captured at creation | None |
| `expiresAt` | Date | Yes | Equal to `createdAt + 30 minutes` | Computed on creation |
| `pickedUpAt` | Date | No | Timestamp when marked `picked_up` | `null` |
| `cancelledAt` | Date | No | Timestamp when marked `cancelled` | `null` |
| `expiredAt` | Date | No | Timestamp when marked `expired` | `null` |
| `createdAt` | Date | Auto | Managed by Mongoose timestamps | Current time |
| `updatedAt` | Date | Auto | Managed by Mongoose timestamps | Current time |

**Indexes (`Reservation`):**

| Index | Options | Reason |
| --- | --- | --- |
| `{ status: 1, expiresAt: 1 }` | Standard | Finds expired `active` reservations during background sweeps and bounded read-time releases. |
| `{ storeId: 1, status: 1, createdAt: -1 }` | Standard | Lists a store's reservations by status in newest-first order and scopes store-level expiry checks. |
| `{ productId: 1, status: 1 }` | Standard | Checks for active holds before product deletion and scopes product-level read-time expiry checks. |

**Illustrative `Reservation` document (plain text field list):**
- `_id`: 6762a1b2c3d4e5f600000501
- `productId`: 6762a1b2c3d4e5f600000101
- `storeId`: 6762a1b2c3d4e5f600000010
- `shopperName`: Rohan Mehta
- `shopperPhone`: 9123456789
- `quantity`: 1
- `status`: active
- `tokenHash`: `<64-char sha256 hex>`
- `productSnapshot`: `{ name: "Pegasus 41 Running Shoe", brand: "Nike", price: 11995, attributes: { size: "UK 9", color: "black", gender: "unisex" } }`
- `expiresAt`: 2026-12-18T15:30:00.000Z
- `pickedUpAt`: null
- `cancelledAt`: null
- `expiredAt`: null

---

## 5. Business rules

### Stock limits and transactions

- **BR-1**: `Product.stock` represents currently available units (excluding units already held by `active` reservations) and can never be less than `0`.
- **BR-2**: Creating a reservation runs inside a MongoDB transaction. Within the transaction, it decrements `Product.stock` using one atomic conditional update requiring `stock >= quantity` and inserts the `Reservation` document. If available stock is below `quantity`, the transaction aborts, no reservation is created, and the API returns `409 Conflict`. If inserting the `Reservation` fails, the transaction rolls back the stock decrement automatically.
- **BR-3**: Adjusting stock via `PATCH /api/products/:productId/stock` requires a non-zero integer `delta` within `-1000000 <= delta <= 1000000` (any `delta` outside this range or `0` returns `400 VALIDATION_ERROR`). Within that valid range, it executes one atomic conditional update: a negative `delta` requires `stock >= |delta|`, and a positive `delta` requires `stock + delta <= 1000000`. If the resulting stock would be below `0` or above `1000000`, `stock` is unchanged and the API returns `409 Conflict`.
- **BR-4**: A single reservation request can reserve between `1` and `10` units inclusive.

### Reservation lifecycle, token, and expiry

- **BR-5**: Every new reservation starts with `status: "active"` and `expiresAt = createdAt + 30 minutes`. On creation, the server generates a cryptographically random 32-byte one-time `reservationToken`, stores only its SHA-256 hex digest in `tokenHash`, and returns `reservationToken` once in the `201 Created` response. The plaintext token cannot be retrieved again.
- **BR-6**: Only four reservation statuses exist: `active`, `picked_up`, `expired`, `cancelled`. `picked_up`, `expired`, and `cancelled` are terminal states and cannot transition to any other status.
- **BR-7**: If an `active` reservation passes `expiresAt` (`expiresAt <= now`), it is ineligible for pickup or cancellation. Attempting to pick up or cancel it runs transactional expiry release (`active` to `expired` + restoring `quantity` to `Product.stock`) and returns `409 Conflict`.
- **BR-8**: Cancelling a non-expired `active` reservation runs inside a MongoDB transaction that transitions `status` from `active` to `cancelled`, sets `cancelledAt`, and increments `Product.stock` by `reservation.quantity`.
- **BR-9**: Marking a non-expired `active` reservation as `picked_up` transitions its status to `picked_up`, sets `pickedUpAt`, and does not change `Product.stock` (the stock was already deducted when the hold was created).
- **BR-10**: Stock for a single reservation can be returned to `Product.stock` at most once across expiry and cancellation.
- **BR-11**: Expiry release runs inside a MongoDB transaction when transitioning each expired `active` reservation to `expired` and incrementing `Product.stock`. Both read-time release and the background sweep share the same transactional conditional update.

### Product edits, product deletion, and store deletion

- **BR-12**: Editing a product (`PATCH /api/products/:productId`) updates metadata (`name`, `brand`, `category`, `sku`, `price`, `attributes`) only and rejects `stock` in the request body with `400 Bad Request`. Existing `active` reservations remain `active` and keep their original `productSnapshot` (so price or label edits do not break a shopper's active hold).
- **BR-13**: Deleting a product (`DELETE /api/products/:productId`) runs inside a MongoDB transaction that first releases any expired reservations for that product. If any `active` reservation still exists for that product, the transaction aborts and deletion is rejected with `409 Conflict`. If none exist, the `Product` document is deleted while historical (`picked_up`, `expired`, `cancelled`) `Reservation` documents remain stored with their `productSnapshot`.
- **BR-14**: Deleting a store (`DELETE /api/stores/:storeId`) runs inside a MongoDB transaction and is allowed **only when the store has zero `Product` documents**. If one or more products belong to the store (regardless of stock or reservations), deletion is rejected with `409 Conflict`. When the store has no products, the `Store` document is deleted and any historical `Reservation` documents referencing `storeId` are **kept**.

### Cross-store and authorization rules

- **BR-15**: All store admin endpoints require a valid JWT (`Authorization: Bearer <token>`) identifying an existing `User`.
- **BR-16**: A store admin can list (`GET /api/stores`) only stores where `store.createdBy === user.id`, and can only update or delete a `Store` where `store.createdBy === user.id`. Otherwise, return `403 Forbidden`.
- **BR-17**: A store admin can only create, list, update, delete, or adjust stock on a `Product` whose parent `Store` has `store.createdBy === user.id`. Otherwise, return `403 Forbidden`.
- **BR-18**: A store admin can only list reservations or mark a reservation `picked_up` for a `Store` where `store.createdBy === user.id`. Otherwise, return `403 Forbidden`.
- **BR-19**: Reading (`GET /api/reservations/:reservationId`) or cancelling (`PATCH /api/reservations/:reservationId/cancel`) a reservation is permitted only when either: (a) the request includes a valid JWT for the store admin whose `store.createdBy === user.id` for `reservation.storeId`, or (b) the request includes header `X-Reservation-Token` whose SHA-256 hex digest matches `reservation.tokenHash` (constant-time comparison). Evaluation precedence: if a request includes both credentials, the JWT is evaluated first; a valid owner JWT grants access and `X-Reservation-Token` is ignored. If the JWT is absent or invalid (including a non-owning admin JWT), `X-Reservation-Token` is evaluated. If both credentials fail, the server returns the error for the credential evaluated last (so token-based errors take precedence whenever `X-Reservation-Token` is present and no valid owner JWT was supplied). Missing both credentials returns `401 Unauthorized`; a malformed `X-Reservation-Token` (length outside `32` to `128` or invalid characters) returns `400 VALIDATION_ERROR`; a well-formed non-matching `X-Reservation-Token` or a non-owning admin JWT (when no token is supplied) returns `403 Forbidden`. `shopperPhone` is never used for authorization.

### Replica-set requirement for transactions

- **BR-20**: Multi-document MongoDB transactions (`session.withTransaction`) require MongoDB to run as a replica set. For local development and automated tests, MongoDB must run as a single-node replica set (`mongod --replSet rs0` initialized once with `rs.initiate()`, or an in-memory replica set such as `MongoMemoryReplSet` for tests). Running against a standalone `mongod` without `--replSet` is unsupported and fails fast during database startup or transaction execution.

---

## 6. API

All routes are mounted under `/api`. Authenticated admin routes require `Authorization: Bearer <jwt>`. Shopper reservation lookup and cancellation use `X-Reservation-Token: <reservationToken>`.

### Route registration order

In Express, static path segments must be registered **before** parameterized `:id` segments on the same router to prevent Express from matching static words as ObjectIds:

1. Global middleware: JSON body parser (with size cap), global security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `X-Powered-By` disabled), and auth rate limiters (on `/api/auth/signup` and `/api/auth/login`).
2. `authRoutes`: `POST /api/auth/signup`, `POST /api/auth/login`, and (`[STRETCH]`) `POST /api/auth/totp/setup`, `POST /api/auth/totp/enable`, `POST /api/auth/totp/verify`.
3. `storeRoutes`: `POST /api/stores`, `GET /api/stores`, `GET /api/stores/:storeId`, `PATCH /api/stores/:storeId`, `DELETE /api/stores/:storeId`, `POST /api/stores/:storeId/verification-request`, `POST /api/stores/:storeId/products`, `GET /api/stores/:storeId/products`, `GET /api/stores/:storeId/reservations`.
4. `adminRoutes`: `GET /api/admin/verifications`, `PATCH /api/admin/stores/:storeId/verification` (`platform_reviewer` JWT only).
5. `productRoutes`: **`GET /api/products/search` MUST be registered before `GET /api/products/:productId`**, followed by `PATCH /api/products/:productId`, `DELETE /api/products/:productId`, and `PATCH /api/products/:productId/stock`. Otherwise, `/api/products/search` would match `:productId = "search"` and fail ObjectId validation with `400`.
6. `reservationRoutes`: `POST /api/reservations`, `GET /api/reservations/:reservationId`, `PATCH /api/reservations/:reservationId/cancel`, `PATCH /api/reservations/:reservationId/pickup`.
7. Fallback 404 handler, followed by the global `errorHandler` middleware.

### Route table

| Method | Path | Auth Required | Request Body | Success Status | Error Statuses |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/auth/signup` | No (Rate-limited) | `name`, `email`, `password` | `201 Created` | `400`, `409`, `429` |
| `POST` | `/api/auth/login` | No (Rate-limited) | `email`, `password` | `200 OK` (or `mfaRequired` + 5-min `mfaToken` `[STRETCH]`) | `400`, `401`, `429` |
| `POST` | `/api/auth/totp/setup` `[STRETCH]` | JWT (Store Admin) | None | `200 OK` (returns `otpauth://` URI once) | `401` |
| `POST` | `/api/auth/totp/enable` `[STRETCH]` | JWT (Store Admin) | `code` (6 digits) | `200 OK` | `400`, `401`, `409` |
| `POST` | `/api/auth/totp/verify` `[STRETCH]` | No (Rate-limited + `mfaToken`) | `mfaToken`, `code` (6 digits) | `200 OK` | `400`, `401`, `429` |
| `POST` | `/api/stores` | JWT (`store_admin`) | `name`, `city`, `pinCode`, `mallName` (opt), `address`, `phone`, optional `latitude` + `longitude` (paired) | `201 Created` | `400`, `401`, `403` |
| `GET` | `/api/stores` | JWT (`store_admin`; scoped to `createdBy === user.id`) | None | `200 OK` | `401` |
| `GET` | `/api/stores/:storeId` | No (Public) | None | `200 OK` | `400`, `404` |
| `PATCH` | `/api/stores/:storeId` | JWT (Owner) | Partial of `name`, `city`, `pinCode`, `mallName`, `address`, `phone`, `latitude` + `longitude` (paired) | `200 OK` | `400`, `401`, `403`, `404` |
| `DELETE` | `/api/stores/:storeId` | JWT (Owner) | None | `200 OK` | `400`, `401`, `403`, `404`, `409` |
| `POST` | `/api/stores/:storeId/verification-request` | JWT (Owner) | `gstin` (opt), `declaration` (`true`) | `200 OK` | `400`, `401`, `403`, `404`, `409` |
| `GET` | `/api/admin/verifications` | JWT (`platform_reviewer`) | None (query: `status`, `page`, `limit`) | `200 OK` | `400`, `401`, `403` |
| `PATCH` | `/api/admin/stores/:storeId/verification` | JWT (`platform_reviewer`) | `decision` (`approve` or `reject`), `reason` (req on `reject`, 1–300) | `200 OK` | `400`, `401`, `403`, `404`, `409` |
| `POST` | `/api/stores/:storeId/products` | JWT (Owner) | `name`, `brand`, `category`, `sku` (opt), `price`, `stock`, `attributes` | `201 Created` | `400`, `401`, `403`, `404`, `409` |
| `GET` | `/api/stores/:storeId/products` | JWT (Owner) | None (query: `category`, `page`, `limit`) | `200 OK` | `400`, `401`, `403`, `404` |
| `GET` | `/api/products/search` | No (Public) | None (query params; see Section 7) | `200 OK` | `400` |
| `GET` | `/api/products/:productId` | No (Public) | None | `200 OK` | `400`, `404` |
| `PATCH` | `/api/products/:productId` | JWT (Owner) | Partial of `name`, `brand`, `category`, `sku`, `price`, `attributes` | `200 OK` | `400`, `401`, `403`, `404`, `409` |
| `DELETE` | `/api/products/:productId` | JWT (Owner) | None | `200 OK` | `400`, `401`, `403`, `404`, `409` |
| `PATCH` | `/api/products/:productId/stock` | JWT (Owner) | `delta` (non-zero integer) | `200 OK` | `400`, `401`, `403`, `404`, `409` |
| `POST` | `/api/reservations` | No (Public) | `productId`, `shopperName`, `shopperPhone`, `quantity` | `201 Created` | `400`, `404`, `409` |
| `GET` | `/api/reservations/:reservationId` | JWT (Owner) first, else `X-Reservation-Token` | None | `200 OK` | `400`, `401`, `403`, `404` |
| `PATCH` | `/api/reservations/:reservationId/cancel` | JWT (Owner) first, else `X-Reservation-Token` | None | `200 OK` | `400`, `401`, `403`, `404`, `409` |
| `PATCH` | `/api/reservations/:reservationId/pickup` | JWT (Owner) | None | `200 OK` | `400`, `401`, `403`, `404`, `409` |
| `GET` | `/api/stores/:storeId/reservations` | JWT (Owner) | None (query: `status`, `page`, `limit`) | `200 OK` | `400`, `401`, `403`, `404` |

**Route table notes:**
- **Store coordinates & server-only fields**: `POST /api/stores` and `PATCH /api/stores/:storeId` accept optional `latitude` and `longitude` (both or neither) and store `{ type: "Point", coordinates: [longitude, latitude] }`. Any client-supplied `verificationStatus`, `verifiedBy`, or `verifiedAt` returns `400 VALIDATION_ERROR`.
- **Reviewer access isolation**: Any `store_admin` token calling `/api/admin/verifications` or `/api/admin/stores/:storeId/verification` receives `403 Forbidden`. On `PATCH /api/admin/stores/:storeId/verification`, `decision: "approve"` requires `verificationStatus === "pending"` (`409 Conflict` otherwise).
- **TOTP `[STRETCH]`**: When `totpEnabled` is `true`, `POST /api/auth/login` returns `{ mfaRequired: true, mfaToken }` (`5`-minute expiry `[ASSUMPTION]`) instead of a full access token; `POST /api/auth/totp/verify` exchanges valid `mfaToken` + 6-digit `code` for the full `{ token, user }`. If TOTP is not implemented in a build, it is listed as future work in Section 14.
- **Reservation authorization (`GET` and `cancel`)**: When both an `Authorization` JWT and `X-Reservation-Token` are sent, the JWT is evaluated first; a valid owner JWT grants access and ignores the token. If the JWT is absent or invalid, `X-Reservation-Token` is evaluated, and if both fail, the last-evaluated credential's error is returned (token error takes precedence when a token was supplied).

### 6.1 Frontend pages

| Route | Access | Data shown | Actions | API routes called |
| --- | --- | --- | --- | --- |
| `/` (`SearchPage`) | Public | Search bar, browser location + radius (`radiusKm`) controls, filter chips, sort (`distance` option when coordinates active), product cards (INR price, `StockBadge`, store summary, verification badge, `distanceKm`, external Google Maps directions link), pagination, theme toggle | Search, filter, use browser location, sort, paginate, clear filters, reserve hold, switch light/dark/system theme | `GET /api/products/search`, `POST /api/reservations` |
| `/holds/:reservationId` (`ReservationConfirmationPage`) | Public (uses stored `X-Reservation-Token`) | One-time access code with copy & warning, live `mm:ss` countdown, `productSnapshot`, embedded store pickup details (`address`, `phone`, `verificationStatus`), external Google Maps link, missing-token message | Copy token, open directions link, cancel hold (with confirmation) | `GET /api/reservations/:reservationId`, `GET /api/stores/:storeId` (optional fallback), `PATCH /api/reservations/:reservationId/cancel` |
| `/login` (`LoginPage`) | Public | Store admin sign-in link/form (separated cleanly from dedicated admin portal view) `[ASSUMPTION]`, inline alerts | Submit credentials, enter TOTP code if `[STRETCH]` MFA required, redirect to intended path or `/dashboard` | `POST /api/auth/login`, `POST /api/auth/totp/verify` `[STRETCH]` |
| `/admin/login` `[ASSUMPTION]` (`AdminLoginPage`) | Public | Separate admin sign-in page for store admins / platform reviewers | Authenticate and route to `/dashboard` (`store_admin`) or `/admin/verifications` (`platform_reviewer`) | `POST /api/auth/login`, `POST /api/auth/totp/verify` `[STRETCH]` |
| `/signup` (`SignupPage`) | Public | Name, email, password form with UTF-8 byte validation | Create store admin account, redirect to `/dashboard` | `POST /api/auth/signup` |
| `/dashboard` (`DashboardPage`) | Admin (`store_admin` JWT) | Owned store cards (address, city, PIN, mall, optional coordinates, verification badge), empty state | Create/edit store with optional coordinates, request store verification (`gstin` + declaration), enable TOTP `[STRETCH]`, delete store dialog, navigate to inventory/reservations | `GET /api/stores`, `POST /api/stores`, `PATCH /api/stores/:storeId`, `POST /api/stores/:storeId/verification-request`, `DELETE /api/stores/:storeId`, TOTP `[STRETCH]` routes |
| `/admin/verifications` `[ASSUMPTION]` (`AdminVerificationsPage`) | Platform Reviewer (`platform_reviewer` JWT) | Paginated store verification queue filtered by `status` (`pending`, `verified`, `rejected`), store info and optional `gstin` | Filter by status, approve pending store, reject pending store with reason | `GET /api/admin/verifications`, `PATCH /api/admin/stores/:storeId/verification` |
| `/stores/:storeId/inventory` (`InventoryPage`) | Admin (`store_admin` JWT) | Store header, category filter, paginated product table/cards, `StockBadge`, attributes | Create/edit product metadata dialog, adjust stock (`+`/`-`/delta), delete product dialog | `GET /api/stores/:storeId`, `GET /api/stores/:storeId/products`, `POST /api/stores/:storeId/products`, `PATCH /api/products/:productId`, `PATCH /api/products/:productId/stock`, `DELETE /api/products/:productId` |
| `/stores/:storeId/reservations` (`ReservationsPage`) | Admin (`store_admin` JWT) | Status tabs (`All`, `Active`, `Picked up`, `Expired`, `Cancelled`), paginated reservations, shopper contact & snapshot | Filter by status, confirm pickup, confirm cancel | `GET /api/stores/:storeId`, `GET /api/stores/:storeId/reservations`, `PATCH /api/reservations/:reservationId/pickup`, `PATCH /api/reservations/:reservationId/cancel` |
| `*` (`NotFoundPage`) | Public | Friendly 404 message | Navigate back to `/` | None |

### Key response contents

- **Signup / Login**: Returns `{ token, user: { id, name, email, role } }` (`passwordHash` and `totpSecretEncrypted` never included). When TOTP is disabled (including this v2 baseline without `[STRETCH]` TOTP), `POST /api/auth/login` returns exactly `{ token, user }`, unchanged from v1. When `totpEnabled` is `true` (`[STRETCH]`), login returns `{ mfaRequired: true, mfaToken }` instead of a full token until verified at `/api/auth/totp/verify`.
- **Store admin endpoints (`POST`, `GET` list, `PATCH`)**: Return store object(s) (`id`, `createdBy`, `name`, `city`, `pinCode`, `mallName`, `address`, `phone`, `location`, `gstin`, `verificationStatus`, `verificationRequestedAt`, `verifiedAt`, `verifiedBy`, `rejectionReason`, `createdAt`, `updatedAt`). `DELETE` returns `{ deleted: true, id }`.
- **Public store endpoint (`GET /api/stores/:storeId`)**: Returns public store details (`id`, `name`, `city`, `pinCode`, `mallName`, `address`, `phone`, `location`, `verificationStatus`, `createdAt`, `updatedAt`, omitting `createdBy`, `gstin`, `verifiedBy`, and `rejectionReason` `[ASSUMPTION]`).
- **Admin verification endpoints**: `GET /api/admin/verifications` returns `{ items, page, limit, totalItems, totalPages }` of stores awaiting or resolved by review. `PATCH /api/admin/stores/:storeId/verification` returns the updated `Store`.
- **Product endpoints**: Return product object(s) (`id`, `storeId`, `name`, `brand`, `category`, `sku`, `price`, `stock`, `attributes`, `createdAt`, `updatedAt`). `GET /api/products/:productId` also embeds `store: { id, name, city, pinCode, mallName, address, phone, location, verificationStatus }` and runs read-time expiry release for `productId` first. `GET /api/stores/:storeId/products` returns paginated `{ items, page, limit, totalItems, totalPages }`. `DELETE` returns `{ deleted: true, id }`.
- **Search products**: Returns `{ items, page, limit, totalItems, totalPages }` where each item includes product fields, nested `store: { id, name, city, pinCode, mallName, address, phone, location, verificationStatus }`, and `distanceKm` (number rounded to one decimal place) whenever `lat` and `lng` were supplied.
- **Reservation endpoints**: Return reservation object(s) including `id`, `productId`, `storeId`, `shopperName`, `shopperPhone`, `quantity`, `status`, `productSnapshot`, `expiresAt`, `pickedUpAt`, `cancelledAt`, `expiredAt`, `createdAt` (`tokenHash` is never returned). `POST /api/reservations` additionally returns `reservationToken` once in the `201` body. `GET /api/reservations/:reservationId` runs read-time expiry check on that reservation before returning and also embeds `store: { id, name, address, phone, city, pinCode, mallName, verificationStatus }`. `GET /api/stores/:storeId/reservations` returns paginated `{ items, page, limit, totalItems, totalPages }`.

---

## 7. Search

Endpoint: `GET /api/products/search`

Before executing the search query, the server runs a **bounded** read-time expiry release (capped at the same batch limit of `100` expired reservations as the background sweep) so recently expired holds appear in available stock immediately without unbounded request latency.

### Query parameters

| Parameter | Type | Required | Default | Matching behavior |
| --- | --- | --- | --- | --- |
| `q` | String | No | None | Escaped case-insensitive substring match against `Product.name` or `Product.brand` (max 100 chars) |
| `category` | String | No | None | Case-insensitive exact match against `Product.category` |
| `brand` | String | No | None | Case-insensitive exact match against `Product.brand` |
| `city` | String | No | None | Case-insensitive exact match against `Store.city` |
| `pinCode` | String | No | None | Exact match against `Store.pinCode` |
| `mallName` | String | No | None | Escaped case-insensitive substring match against `Store.mallName` (max 100 chars) |
| `lat` | Number | No | None | Shopper latitude (`-90` to `90`); must be supplied with `lng` (`400` if unpaired) |
| `lng` | Number | No | None | Shopper longitude (`-180` to `180`); must be supplied with `lat` (`400` if unpaired) |
| `radiusKm` | Number | No | `25` (when `lat` & `lng` sent) | Search radius in km (`0.1` to `50`); allowed only when both `lat` and `lng` are sent |
| `minPrice` | Number | No | None | `Product.price >= minPrice` |
| `maxPrice` | Number | No | None | `Product.price <= maxPrice` |
| `attr.<key>` | String | No | None | Escaped case-insensitive exact match (`^<escapedValue>$`) against `Product.attributes.<key>` (repeatable up to 10 keys, e.g., `attr.size=UK+9&attr.color=black`) |
| `inStockOnly` | Boolean | No | `true` | When `true`, requires `Product.stock > 0`; when `false`, includes `stock >= 0` |
| `sort` | String enum | No | `price_asc` | One of `price_asc`, `price_desc`, `stock_desc`, `newest`, `distance` (`distance` allowed only with `lat` and `lng`) |
| `page` | Integer | No | `1` | 1-based page index, min `1` |
| `limit` | Integer | No | `20` | Page size, min `1`, max `100` |

### Regex escaping and attribute key safety

- All user-supplied text matched with regex (`q`, `mallName`, and every `attr.<key>` value) is escaped for all regex metacharacters (`.*+?^${}()|[]\`) before building the MongoDB query filter.
- `q` and `mallName` are capped at `100` characters; `attr.<key>` values are capped at `60` characters.
- Each `attr.<key>` key is normalized lowercase and must match `/^[a-z0-9_]{1,30}$/`; at most `10` `attr.*` parameters are permitted per request (`400` otherwise).

### Filter combination

- All provided filters combine with logical **AND**.
- If any store-location filter (`city`, `pinCode`, `mallName`, or `lat`/`lng`) is provided, matching `Store` IDs are resolved first; if zero stores match, search returns an empty `items` array with `totalItems: 0` and `totalPages: 0`.
- When `lat` and `lng` are present, stores are filtered within `radiusKm` (default `25`) using `$geoWithin` with `$centerSphere: [[lng, lat], radiusKm / 6378.1]`. Stores without a saved `location` are excluded automatically.
- **500-store cap**: If more than `500` stores match the geospatial location query, the server returns `400 VALIDATION_ERROR` (`"Reduce radiusKm to see fewer stores."`).
- **`[ASSUMPTION]` 5,000-product cap on distance-sorted search**: Distance-sorted search (`sort=distance`) evaluates at most `5000` matching products. Above `5000`, the server returns `400 VALIDATION_ERROR` asking the user to narrow filters or `radiusKm` (`"Narrow your filters or radiusKm."`).
- For each returned item when `lat` and `lng` are sent, `distanceKm` is calculated using the haversine straight-line formula and rounded to one decimal place.
- Multiple `attr.<key>` parameters each add an **AND** condition on the corresponding key inside `Product.attributes`.
- `minPrice` greater than `maxPrice` returns `400 Bad Request`.

### Sorting and pagination

| `sort` value | Primary sort | Tie-breaker |
| --- | --- | --- |
| `price_asc` | `Product.price` ascending | `Product._id` ascending |
| `price_desc` | `Product.price` descending | `Product._id` ascending |
| `stock_desc` | `Product.stock` descending | `Product._id` ascending |
| `newest` | `Product.createdAt` descending | `Product._id` ascending |
| `distance` | Haversine straight-line `distanceKm` ascending (requires `lat` and `lng`) | `Product._id` ascending |

Pagination uses `skip = (page - 1) * limit` with `limit` up to `100`, and returns `items`, `page`, `limit`, `totalItems`, and `totalPages` (`Math.ceil(totalItems / limit)`). Requesting a `page` beyond `totalPages` returns `200 OK` with an empty `items` array.

---

## 8. Validation rules

All string inputs are trimmed before validation. **Every JSON request body rejects unknown or unexpected fields with `400 Bad Request` (`VALIDATION_ERROR`).**

| Scope | Field | Validation rules |
| --- | --- | --- |
| Path / ID | `storeId`, `productId`, `reservationId` | Must be a valid 24-character hex MongoDB ObjectId (`400` if invalid). |
| Header | `X-Reservation-Token` | When provided, must match `/^[A-Za-z0-9_-]{32,128}$/` (length 32 to 128, URL-safe alphanumeric/`_`/`-`); malformed values return `400 VALIDATION_ERROR`. |
| Auth | `name` | Required string, length 2 to 80. |
| Auth | `email` | Required string, valid email format, max length 254, normalized lowercase. |
| Auth | `password` | Signup: required, 8 to 72 UTF-8 bytes. Login: required, 1 to 72 UTF-8 bytes (a short wrong password returns 401, not 400). |
| Auth | `role` | Server-assigned (`store_admin` on signup; `platform_reviewer` via seed script only); any client-supplied `role` in signup or login returns `400 VALIDATION_ERROR`. |
| Auth `[STRETCH]` | `code`, `mfaToken` | `code` must match `/^\d{6}$/`; `mfaToken` required non-empty token string when verifying TOTP. |
| Store | `name` | Required on create, length 2 to 100. |
| Store | `city` | Required on create, length 2 to 60, normalized lowercase. |
| Store | `pinCode` | Required on create, matches `/^\d{6}$/`. |
| Store | `mallName` | Optional string or `null`; when non-null string, length 1 to 100. |
| Store | `address` | Required on create, length 5 to 200. |
| Store | `phone` | Required on create, matches `/^\d{10}$/`. |
| Store | `latitude`, `longitude` | Optional finite numbers (`-90 <= latitude <= 90`, `-180 <= longitude <= 180`); paired — both must be supplied together or neither (`400` otherwise). |
| Store | Verification fields | `verificationStatus`, `verifiedBy`, and `verifiedAt` are server-managed; any client-supplied value in `POST` or `PATCH` returns `400 VALIDATION_ERROR`. |
| Store update | Allowed fields only | At least one updatable field (`name`, `city`, `pinCode`, `mallName`, `address`, `phone`, or paired `latitude`/`longitude`) must be present; unknown or server-managed fields (including `createdBy`, `verificationStatus`, `verifiedBy`, `verifiedAt`) rejected with `400`. |
| Verification request | `gstin` | Optional string, trimmed uppercase, matches `/^[0-9A-Z]{15}$/` (format check only). |
| Verification request | `declaration` | Required Boolean; must be strictly `true` (`400 VALIDATION_ERROR` otherwise). |
| Verification review | `decision`, `reason` | `decision` required enum (`approve`, `reject`); `reason` required string length `1` to `300` when `decision === "reject"` and not allowed when `decision === "approve"` (`400 VALIDATION_ERROR`). |
| Product | `name` | Required on create, length 2 to 120. |
| Product | `brand` | Required on create, length 1 to 80. |
| Product | `category` | Required on create, length 2 to 50, normalized lowercase. |
| Product | `sku` | Optional string or `null`; when non-null string, length 1 to 64. |
| Product | `price` | Required on create, finite number `>= 0` (no upper ceiling). |
| Product | `stock` | Required on create (or defaults to `0`), integer, `0 <= stock <= 1000000`. Rejected with `400` if sent in `PATCH /api/products/:productId`. |
| Product | `attributes` | Required plain object on create (may be `{}`), max 20 keys; keys normalized lowercase matching `/^[a-z0-9_]{1,30}$/`; values non-empty strings length 1 to 60. |
| Stock adjust | `delta` | Required non-zero integer, `-1000000 <= delta <= 1000000`. |
| Reservation | `productId` | Required valid ObjectId. |
| Reservation | `shopperName` | Required string, length 2 to 80. |
| Reservation | `shopperPhone` | Required string, matches `/^\d{10}$/`. |
| Reservation | `quantity` | Required integer, `1 <= quantity <= 10`. |
| Search & list | `q`, `mallName` | Optional strings, trimmed length 1 to 100; regex-escaped before query execution. |
| Search & list | `category`, `brand` | Optional strings, trimmed length 1 to 80 (`category` max 50). |
| Search & list | `pinCode` | Optional string matching `/^\d{6}$/`. |
| Search & list | `lat`, `lng` | Optional finite numbers (`-90 <= lat <= 90`, `-180 <= lng <= 180`); must be supplied together (`400` if unpaired). |
| Search & list | `radiusKm` | Optional finite number (`0.1 <= radiusKm <= 50`, default `25`); allowed only when both `lat` and `lng` are sent (`400` otherwise). |
| Search & list | `attr.<key>` | Max 10 `attr.*` parameters; key lowercase matching `/^[a-z0-9_]{1,30}$/`; value trimmed length 1 to 60, regex-escaped. |
| Search & list | `minPrice`, `maxPrice` | Finite numbers `>= 0`; `minPrice <= maxPrice`. |
| Search & list | `inStockOnly` | Must parse to `"true"` or `"false"`. |
| Search & list | `sort` | Must be one of `price_asc`, `price_desc`, `stock_desc`, `newest`, `distance` (`distance` allowed only with `lat` and `lng`). |
| Search & list | `status` (admin reservations) | Optional; must be one of `active`, `picked_up`, `expired`, `cancelled`. |
| Search & list | `status` (reviewer queue) | Optional; must be one of `pending`, `verified`, `rejected` (default `pending`). |
| Search & list | `page`, `limit` | Positive integers; `page >= 1`, `1 <= limit <= 100`. |

---

## 9. Error handling

Every error response uses one standard JSON shape with a top-level `error` object:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `error.code` | String | Yes | Machine-readable error code (uppercase snake case). |
| `error.message` | String | Yes | Concise human-readable summary safe to display in UI. |
| `error.details` | Array of `{ field, message }` | No | Included on validation errors (`400`) to identify failing input fields. |

### Error type to HTTP status mapping

| Error type | HTTP Status | Error `code` | Example trigger |
| --- | --- | --- | --- |
| Validation error / unknown field / malformed JSON / invalid ObjectId or token format | `400 Bad Request` | `VALIDATION_ERROR` | Unknown body key (including client-supplied `role`), malformed `X-Reservation-Token`, invalid `pinCode`, `quantity: 0`, `limit: 101`, `minPrice > maxPrice`, invalid `:productId` |
| Authentication failure | `401 Unauthorized` | `UNAUTHORIZED` | Missing/expired/invalid JWT, wrong login email or password, missing both JWT and `X-Reservation-Token` on reservation read/cancel |
| Authorization / ownership failure | `403 Forbidden` | `FORBIDDEN` | Admin editing another admin's store or product; well-formed but non-matching `X-Reservation-Token` on reservation read/cancel |
| Resource not found | `404 Not Found` | `NOT_FOUND` | Unknown `storeId`, `productId`, `reservationId`, or unknown API path |
| Business state / uniqueness / stock conflict | `409 Conflict` | `CONFLICT` | Duplicate email or store SKU; `stock < quantity`; stock adjustment resulting in `< 0` or `> 1000000`; pickup/cancel on expired or terminal reservation; deleting product with active holds; deleting store that still has products |
| Request body exceeds size limit | `413 Payload Too Large` | `PAYLOAD_TOO_LARGE` | Payload larger than `BODY_LIMIT` (default `100kb`) |
| Rate limit exceeded | `429 Too Many Requests` | `RATE_LIMITED` | Too many `signup` or `login` attempts from the same IP within the rate-limit window |
| Unhandled server error | `500 Internal Server Error` | `INTERNAL_ERROR` | Unexpected database failure or uncaught exception (never leaks stack traces in production) |

### 9.1 Security controls

- **Global security headers**: The security headers named in Section 6 (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `X-Powered-By` disabled) are applied globally to every response before route handlers.
- **Request body size limit**: JSON request bodies are capped at `100kb` `[ASSUMPTION]` in the global JSON parser middleware; oversized payloads are rejected before reaching route controllers.
- **JWT secret and expiry**: `JWT_SECRET` (minimum 32 random characters in non-test environments) and `JWT_EXPIRES_IN` (default `24h`) are read exclusively from environment variables. The server refuses to start if `JWT_SECRET` is missing. JWTs are signed and verified with an explicit algorithm (`HS256`) and carry only `sub` (`user._id`) and `role`.
- **Password hashing**: Passwords are hashed using `bcrypt` with cost factor `12` (configurable via `BCRYPT_ROUNDS`, minimum `10`). Plaintext passwords and `passwordHash` are never logged or returned in any response.
- **Rate limiting on authentication**: `POST /api/auth/login` (10 requests / 15 min per IP) and `POST /api/auth/signup` (5 requests / 15 min per IP) enforce rate limits and respond with `429 Too Many Requests` (`RATE_LIMITED`) and `Retry-After` headers when exceeded.
- **One-time reservation tokens**: Generated via `crypto.randomBytes(32)` (base64url/hex), returned once at creation, stored solely as a SHA-256 hex digest (`tokenHash`), and verified using constant-time comparison (`crypto.timingSafeEqual`).
- **Strict input validation & ReDoS protection**: Unknown request fields (including client-supplied `role`) are rejected with `400 Bad Request`. Regex inputs (`q`, `mallName`, `attr.*`) are length-capped and escaped for all regex metacharacters before query execution.
- **No secrets in Git**: `.env`, database credentials, and JWT secrets are excluded via `.gitignore` and never committed to source control; only `.env.example` with empty/placeholder values is tracked.

---

## 10. Expiry strategy

Reservations hold stock for 30 minutes (`expiresAt`). Expired reservations are transitioned to `expired` and their stock is returned to `Product.stock` through two complementary paths that share one transactional release function.

### Read-time release

- **Public product search (`GET /api/products/search`)**: Releases expired `active` reservations (`{ status: "active", expiresAt: { $lte: now } }`) sorted by `expiresAt` ascending, **strictly bounded to a batch cap of `100` reservations** (matching the background sweep batch cap), before running the product search query.
- **Public product detail (`GET /api/products/:productId`) & reservation creation (`POST /api/reservations`)**: Releases expired `active` reservations scoped to `productId` (up to `100` per batch) before returning stock or attempting the reservation transaction.
- **Store admin reads & product deletion (`GET /api/stores/:storeId/products`, `GET /api/stores/:storeId/reservations`, `DELETE /api/products/:productId`)**: Releases expired `active` reservations scoped to that `storeId` or `productId` (up to `100` per batch) before listing or evaluating deletion blocks.
- **Reservation read, pickup, and cancel (`GET /api/reservations/:reservationId`, `.../pickup`, `.../cancel`)**: If the target reservation is `active` with `expiresAt <= now`, executes transactional expiry release on that reservation first. `GET` then returns the reservation with `status: "expired"`; `pickup` and `cancel` return `409 Conflict`.

### Background sweep

- On server startup, an in-process timer (`setInterval`) runs every 60 seconds (configurable via environment variable) and stops cleanly on `SIGTERM`/`SIGINT`.
- Each tick queries up to `100` reservations (`EXPIRY_BATCH_SIZE`, default `100` `[ASSUMPTION]`) matching `{ status: "active", expiresAt: { $lte: now } }` sorted by `expiresAt` ascending and passes them through the exact same shared release function.
- This ensures stock held by abandoned reservations is recovered even when no shopper or admin triggers a read.

### Preventing double stock release and partial updates

1. Both read-time release and the background sweep process each candidate reservation inside a MongoDB transaction (`session.withTransaction`).
2. Inside the transaction, the function runs `Reservation.findOneAndUpdate({ _id: reservation._id, status: "active", expiresAt: { $lte: now } }, { $set: { status: "expired", expiredAt: now } }, { session })`.
3. Because MongoDB guarantees single-document write locking and transactional isolation, if two concurrent read requests, the background sweep, or a cancel/pickup call target the same reservation simultaneously, **at most one caller** matches `status: "active"` and updates it.
4. Only when that `findOneAndUpdate` returns the document does the same transaction execute `Product.updateOne({ _id: reservation.productId }, { $inc: { stock: reservation.quantity } }, { session })` and commit.
5. Every losing caller receives `null` from `findOneAndUpdate`, aborts/exits without modifying `Product.stock`, and never double-releases stock.
6. If incrementing `Product.stock` fails for any reason, the transaction aborts and `Reservation.status` remains `active` rather than leaving `expired` with unreleased stock.
7. Similarly, `cancel` runs inside a transaction using `Reservation.findOneAndUpdate({ _id, status: "active", expiresAt: { $gt: now } }, { $set: { status: "cancelled", cancelledAt: now } }, { session })` before incrementing `Product.stock`.

---

## 11. Test plan

Automated integration and concurrency tests run against a MongoDB replica-set test instance (for example, `MongoMemoryReplSet`) using a **controllable clock** (injected `now()` provider or test fake timers) so 30-minute expiries execute deterministically in milliseconds. The rate-limit store (login and signup IP counters) is reset before each test so rate-limit tests never leak state into subsequent tests. JWT expiry is tested using a short test-only `JWT_EXPIRES_IN` or fake timers used by `jsonwebtoken` verification—never real 24-hour waits.

| ID | Category | Scenario & Action | Expected Result |
| --- | --- | --- | --- |
| `TC-1` | Concurrency | Product has `stock: 1`. Fire two `POST /api/reservations` requests (`quantity: 1`) concurrently via `Promise.all`. | Exactly one request returns `201 Created` with a `reservationToken`; the other returns `409 Conflict`. Final `Product.stock` is `0` (never `-1`), and only one `Reservation` exists. |
| `TC-2` | Concurrency | Product has `stock: 2`. Fire two concurrent requests: one `POST /api/reservations` (`quantity: 2`) and one `PATCH /api/products/:id/stock` (`delta: -1`). | One succeeds and the other returns `409 Conflict`. Final `Product.stock` is `0` or `1`, never negative. |
| `TC-3` | Transaction rollback | Simulate a database write failure on `Reservation.create` inside the reservation creation transaction when `Product.stock` is `3`. | Request fails (`500`); transaction rolls back so `Product.stock` remains `3` and no partial reservation exists. |
| `TC-4` | Stock limits | Admin sends `PATCH /api/products/:id/stock` with: (a) `delta: -5` on `stock: 3`, (b) `delta: 500` on `stock: 999800`, and (c) `delta: 1000001` on `stock: 0`. | (a) Negative underflow returns `409 Conflict` (`stock` stays `3`); (b) resulting stock exceeding `1000000` returns `409 Conflict` (`stock` stays `999800`); (c) out-of-range delta returns `400 VALIDATION_ERROR`. |
| `TC-5` | Multiple active reservations | Product has `stock: 5`. Shopper 1 reserves `2`, Shopper 2 reserves `2`, Shopper 3 tries `2`, then Shopper 3 reserves `1`. | After Shopper 1: `201`, `stock: 3`. After Shopper 2: `201`, `stock: 1`. Shopper 3's `2`-unit request returns `409 Conflict` (`stock` stays `1`). Shopper 3's `1`-unit request returns `201`, `stock: 0`. |
| `TC-6` | Expiry (read-time via clock) | Product has `stock: 1`. Shopper reserves `quantity: 1` (`stock` becomes `0`). Advance controllable clock by `31 minutes`. Shopper runs `GET /api/products/search` (`inStockOnly=true`). | Search returns the product with `stock: 1`, and the reservation status in DB is `expired` with `expiredAt` set. |
| `TC-7` | Expiry (background sweep via clock) | Product has `stock: 0` after a `quantity: 2` reservation. Advance controllable clock by `31 minutes` and invoke the background sweep function twice. | First sweep marks reservation `expired` and restores `Product.stock` to `2`. Second sweep is a no-op (`stock` remains `2`). |
| `TC-8` | Expiry (double-release race) | One `active` reservation (`quantity: 1`), clock advanced `31 minutes`. Run read-time release and background sweep concurrently via `Promise.all`. | Reservation transitions to `expired` once; `Product.stock` increases by `1` total (not `2`). |
| `TC-9` | Expiry (batch cap on search) | Create `120` expired `active` reservations using controllable clock. Call `GET /api/products/search` once. | At most `100` reservations are transitioned to `expired` by that single search request; remaining `20` stay `active` until the next sweep or read. |
| `TC-10` | Expiry (terminal actions) | Reservation created, controllable clock advanced `31 minutes`. Admin calls `pickup`, or caller calls `cancel` with valid `X-Reservation-Token`, or caller calls `GET /api/reservations/:id`. | `pickup` and `cancel` return `409 Conflict` and transition reservation to `expired` (restoring stock once); `GET` returns `200 OK` with `status: "expired"`. |
| `TC-11` | Reservation token auth | Create reservation and capture `reservationToken`. Verify DB stores `tokenHash` (SHA-256) and not plaintext. Call `GET` and `cancel` with: (a) valid matching `X-Reservation-Token`, (b) malformed `X-Reservation-Token` (`"short"` or `"bad!@#token"`), (c) well-formed non-matching `X-Reservation-Token` (64 random hex chars), (d) no token and no JWT, (e) owning admin JWT, (f) other admin JWT, (g) valid owning admin JWT plus wrong or malformed `X-Reservation-Token`. | (a), (e), and (g) succeed (`200 OK`; valid owner JWT takes precedence and ignores the token); (b) returns `400 VALIDATION_ERROR`; (c) and (f) return `403 Forbidden`; (d) returns `401 Unauthorized`. `shopperPhone` in body never grants cancel access. |
| `TC-12` | Cross-store access | Store Admin A attempts `PATCH`/`DELETE` on Admin B's store, `POST`/`GET`/`PATCH`/`DELETE`/`stock` on Admin B's product, or `GET reservations`/`pickup` on Admin B's reservation. | Every request returns `403 Forbidden`. Store Admin B's data is unchanged. |
| `TC-13` | Store-list scoping | Admin A creates 2 stores; Admin B creates 1 store. Admin A calls `GET /api/stores`. | Returns `200 OK` with only Admin A's 2 stores (`createdBy === Admin A.id`), excluding Admin B's store. |
| `TC-14` | Auth, expired JWT & rate limits | Signup with duplicate email; signup with client-supplied `role`; login with wrong password; access protected route without JWT; issue a token with a short test-only `JWT_EXPIRES_IN` (or advance fake timers used by `jsonwebtoken` verification) past expiry and call `GET /api/stores`; exceed `login` (10 req) and `signup` (5 req) rate limits. | Duplicate email returns `409`; client-supplied `role` returns `400 VALIDATION_ERROR`; bad password, missing JWT, or expired JWT returns `401 Unauthorized`; exceeding rate limits returns `429 Too Many Requests`. |
| `TC-15` | Multi-category & same-name variants | Admin creates products in `shoes`, `watches`, `clothing`, and `luggage` with different `attributes` keys, plus two variants in one store sharing the same `name` (`"Air Runner"`) with different `attributes`/`sku`. Filter with `category=watches&attr.strap=resin` and search `"Air Runner"`. | All categories save via the same `Product` model; `watches` filter returns only the matching watch; both same-name variants save and are returned by admin list and public search. |
| `TC-16` | Multi-store city/PIN & pagination | Seed two stores in the same `city` and `pinCode` (each with in-stock products), plus items in another city. Search with `city` and `pinCode`. Create product with `price: 50000000` (no ceiling). Test `skip = (page - 1) * limit` with `page=2&limit=2`, `limit=100`, `limit=101`, and `sort=price_desc`. | Search returns products from both stores in that city/PIN; high price saves (`201`); `page=2&limit=2` returns items 3–4; `limit=100` succeeds (`200`); `limit=101` fails (`400`). |
| `TC-17` | Regex escaping & attributes | Search with `q=Nike (Air)+[1]*`, `mallName=Mall.*`, `attr.color=black+white`, and invalid `attr.bad$key=1` or `q` length `101`. | Special regex characters are matched literally without error (`200`); invalid attribute key or oversized query returns `400`. |
| `TC-18` | Single GETs & route order | Call `GET /api/stores/:storeId`, `GET /api/products/:productId`, and `GET /api/products/search`. | `GET /api/stores/:storeId` returns `200` (without `createdBy`); `GET /api/products/:productId` returns `200` with `store`; `/api/products/search` routes to search (`200`), not `:productId` (`400`). |
| `TC-19` | Pickup & product delete | Admin marks active reservation `picked_up`, then tries `pickup` again. On another product with an active hold, admin edits price then tries `DELETE /api/products/:id`, then cancels hold and deletes product. | First `pickup` returns `200` (stock unchanged); second returns `409`. Price edit keeps `productSnapshot.price` unchanged; `DELETE` with active hold returns `409`; after cancel, `DELETE` returns `200`. |
| `TC-20` | Store delete rules | Store has 1 product (`stock: 0`, no active holds) and 1 historical `picked_up` reservation. Admin calls `DELETE /api/stores/:id`. Then admin deletes that product and calls `DELETE /api/stores/:id` again. | First delete returns `409 Conflict`. Second delete returns `200 OK`, deletes store, and keeps the historical `Reservation` document in DB. |
| `TC-21` | Validation & unknown fields | Submit unknown field (`extra: true`) in signup, store, product, or reservation bodies; invalid `pinCode`; negative `price`; `quantity: 11`; `minPrice > maxPrice`; invalid ObjectId; `stock` inside `PATCH /api/products/:id`. | Every case returns `400 Bad Request` with `error.code: "VALIDATION_ERROR"`. |
| `TC-22` | Duplicate SKU | Admin creates two products in Store A with the same non-null `sku` (`"SKU-100"`), then creates a product in Store B with the same `sku` (`"SKU-100"`). | Second create in Store A returns `409 Conflict`; create in Store B succeeds (`201 Created`). |
| `TC-23` | Shopper search UI (`/`) | Search, filter chips (city, PIN, mall, category, brand, price, attributes), sort, pagination, and Reserve sheet with quantity stepper and inline validation. | Only allowlisted non-empty params are sent; `409` displays remaining stock and refreshes results; `201` stores token in `sessionStorage` and navigates to `/holds/:reservationId`. |
| `TC-24` | Hold confirmation UI (`/holds/:reservationId`) | Displays one-time token with copy button, live `mm:ss` countdown, `productSnapshot`, pickup store details, and cancel confirmation dialog. | Sends `X-Reservation-Token` header; removes token on cancel or expired `GET`; missing token renders loss notice without recovery link. |
| `TC-25` | Admin auth UI (`/login`, `/signup`) | Form validation (`name` 2–80, email, password 8–72 UTF-8 bytes via `TextEncoder`), error display (`409`, `429` wait time), and protected route redirect. | Invalid local input blocks submit with accessible errors; protected routes redirect to `/login` preserving intended path; valid auth redirects back. |
| `TC-26` | Admin dashboard UI (`/dashboard`) | Lists owned stores, opens create-store dialog, links to inventory/reservations, and attempts store deletion. | Create adds store card; deleting non-empty store surfaces server `409` message; deleting empty store removes card with toast. |
| `TC-27` | Store inventory UI (`/stores/:storeId/inventory`) | Category filter, pagination, product create/edit dialog with attribute rows, stock `+`/`-`/delta adjustment, and delete confirmation. | Edit omits `stock` from payload; stock delta updates displayed count via server response and shows `409` on underflow/overflow; delete shows `409` when active holds exist. |
| `TC-28` | Store reservations UI (`/stores/:storeId/reservations`) | Status tabs (`All`, `Active`, `Picked up`, `Expired`, `Cancelled`), pagination, and confirmation dialogs for pickup and cancel. | `All` omits `status` query param; pickup and cancel confirm dialogs mutate active holds only; terminal holds render no action buttons. |
| `TC-29` | Token & auth lifecycle | Admin receives `401` on an API call; shopper opens `/holds/:id` after cancel or expiry. | `401` clears `stockspot.auth` in `localStorage` and redirects to `/login`; reservation token is kept in `sessionStorage`, never placed in URL, and removed when cancelled or expired. |
| `TC-30` | Strict serialization & 404 page | Serialize search queries with unknown/empty keys; navigate to an unknown route `/unknown-page`. | Unknown and empty query keys are dropped before fetch; `/unknown-page` renders friendly 404 view with link to `/`. |
| `TC-31` | Unpaired coordinates | Call `GET /api/products/search?lat=12.97` without `lng` (or `POST/PATCH /api/stores` with `latitude` only). | Returns `400 Bad Request` (`VALIDATION_ERROR`). |
| `TC-32` | Distance sort without coordinates | Call `GET /api/products/search?sort=distance` (or pass `radiusKm`) without `lat` and `lng`. | Returns `400 Bad Request` (`VALIDATION_ERROR`). |
| `TC-33` | Radius exclusion | Seed Store A (`2 km` from query point) and Store B (`15 km` from query point). Query with `lat`, `lng`, and `radiusKm=5`. | Returns products from Store A and excludes products from Store B. |
| `TC-34` | Distance ascending sort | Seed stores at `1.2 km`, `4.8 km`, and `2.5 km` from query coordinates. Query `GET /api/products/search` with `lat`, `lng`, `sort=distance`. | Returned items are ordered strictly by `distanceKm` ascending (`1.2`, `2.5`, `4.8`), with `_id` ascending tie-breaker. |
| `TC-35` | Stores without location excluded | Seed Store A with valid `location` within radius and Store B with no `location` field in the same city. Query with `lat` and `lng`. | Results include Store A's products and exclude Store B's products. |
| `TC-36` | `distanceKm` precision | Query `GET /api/products/search` with `lat` and `lng` for a store at a non-integer distance. | Each returned item contains `distanceKm` rounded to one decimal place (plus `store.verificationStatus`). |
| `TC-37` | 500-store radius cap | Seed `501` stores with `location` inside `radiusKm` and call `GET /api/products/search` with `lat`, `lng`, and `radiusKm`. | Returns `400 Bad Request` (`VALIDATION_ERROR`) asking the caller to narrow `radiusKm`. |
| `TC-38` | Store verification request | Owning `store_admin` calls `POST /api/stores/:storeId/verification-request` with `{ gstin: "29ABCDE1234F1Z5", declaration: true }`. | Returns `200 OK`; `verificationStatus` becomes `pending` and `verificationRequestedAt` is set. |
| `TC-39` | Duplicate verification request | Store is already `pending` (or `verified`). Owner submits `POST /api/stores/:storeId/verification-request` again. | Returns `409 Conflict`. |
| `TC-40` | Non-owner verification request | Store Admin B calls `POST /api/stores/:storeId/verification-request` for Store Admin A's store. | Returns `403 Forbidden`; store verification state is unchanged. |
| `TC-41` | Reviewer route isolation | `store_admin` calls `GET /api/admin/verifications` or `PATCH /api/admin/stores/:storeId/verification`. | Returns `403 Forbidden`. |
| `TC-42` | Approve pending verification | `platform_reviewer` calls `PATCH /api/admin/stores/:storeId/verification` with `{ decision: "approve" }` on a `pending` store, then shopper queries `GET /api/products/search`. | Reviewer patch returns `200 OK` (`verificationStatus: "verified"`, `verifiedBy`, `verifiedAt` set); search results show `store.verificationStatus: "verified"`. |
| `TC-43` | Approve non-pending & reject without reason | `platform_reviewer` calls `PATCH /api/admin/stores/:storeId/verification` with `{ decision: "approve" }` on an `unverified`, `verified`, or `rejected` store, or sends `{ decision: "reject" }` with empty or missing `reason`. | Non-pending approve returns `409 Conflict`; missing/invalid `reason` on reject (or sending `reason` on approve) returns `400 Bad Request` (`VALIDATION_ERROR`). |
| `TC-44` | Server-managed verification fields | Admin sends `verificationStatus`, `verifiedBy`, `verifiedAt`, `verificationRequestedAt`, `rejectionReason`, or raw `location` object in `POST /api/stores` or `PATCH /api/stores/:storeId`. | Returns `400 Bad Request` (`VALIDATION_ERROR`). |
| `TC-45` | 5,000-product distance-sort cap | Seed `5001` matching products on a store within radius and call `GET /api/products/search?lat=...&lng=...&sort=distance`. | Returns `400 Bad Request` (`VALIDATION_ERROR`, `"Narrow your filters or radiusKm."`). |
| `TC-46` | Reservation store contact embed | Call `GET /api/reservations/:reservationId` with valid `X-Reservation-Token` or owner JWT vs missing/wrong/malformed token. | Valid credentials return `200 OK` including `store` (`id`, `name`, `address`, `phone`, `city`, `pinCode`, `mallName`, `verificationStatus`); missing returns `401` with no store data, malformed returns `400`, non-matching returns `403`. |
| `TC-47` | TOTP MFA lifecycle `[STRETCH]` | Run only if TOTP `[STRETCH]` is implemented: call `/api/auth/totp/setup`, enable with 6-digit code, log in (expect `mfaRequired` + `mfaToken`), exchange `/api/auth/totp/verify`, and exceed verify rate limit. | Setup/enable/verify succeed and issue full JWT only after valid 6-digit TOTP code; bad codes return `401`; repeated invalid attempts trigger `429`. |

Test ownership: `TC-1` to `TC-22` are backend v1, `TC-23` to `TC-30` are frontend, `TC-31` to `TC-46` are backend v2, and `TC-47` is `[STRETCH]` (TOTP, not implemented in this run).

---

## 12. Proposed folder structure

This layout is proposed for implementation and is not created at this stage. Note: v2 adds dedicated frontend admin/reviewer views (separate admin sign-in page and platform reviewer verification queue page) plus store verification and optional `[STRETCH]` TOTP routes under the same `client/src/pages/` and `server/src/` structure.

```text
stockspot/
├── SPEC.md
├── README.md
├── .gitignore
├── .env.example
├── package.json                  # Monorepo scripts (dev, test, lint)
├── client/                       # React + Vite frontend
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── main.jsx
│       ├── App.jsx
│       ├── api/                  # Fetch wrapper and endpoint helpers
│       ├── context/              # Auth context for store admin JWT
│       ├── components/           # Shared UI (SearchBar, ProductCard, ReservationModal, Navbar)
│       └── pages/
│           ├── SearchPage.jsx                   # Public shopper search and reservation trigger
│           ├── ReservationConfirmationPage.jsx  # Shows one-time token, countdown, pickup details, cancel button
│           ├── LoginPage.jsx                    # Store admin login
│           ├── SignupPage.jsx                   # Store admin signup
│           ├── DashboardPage.jsx                # Store list and creation
│           ├── InventoryPage.jsx                # Product CRUD and stock +/- controls
│           └── ReservationsPage.jsx             # Store reservations list, pickup, cancel
└── server/                       # Express + Mongoose backend
    ├── package.json
    └── src/
        ├── index.js              # Entry point: DB connect, server listen, start sweep
        ├── app.js                # Express app setup, route order, middleware, error handler
        ├── config/
        │   ├── env.js            # Validated environment config (JWT, Mongo URI, rate limits)
        │   └── clock.js          # Injectable clock provider (real Date in prod, controllable in tests)
        ├── models/
        │   ├── User.js
        │   ├── Store.js
        │   ├── Product.js
        │   └── Reservation.js
        ├── middleware/
        │   ├── auth.js           # JWT verification and X-Reservation-Token verification
        │   ├── rateLimit.js      # IP-based rate limiting for signup and login (429)
        │   ├── validate.js       # Strict request validation (rejects unknown fields with 400)
        │   └── errorHandler.js   # Standard error formatter
        ├── services/
        │   ├── expiryService.js  # Shared transactional read-time & sweep release logic
        │   ├── reservationService.js
        │   └── searchService.js
        ├── routes/
        │   ├── authRoutes.js
        │   ├── storeRoutes.js
        │   ├── productRoutes.js
        │   └── reservationRoutes.js
        ├── jobs/
        │   └── expirySweep.js    # Interval scheduler calling expiryService
        └── tests/                # Automated API, concurrency, transaction, and controllable-clock tests
```

---

## 13. Assumptions and open questions

- **[ASSUMPTION] Replica-set setup for local development and tests**: Multi-document transactions require a MongoDB replica set, so local development uses a single-node replica set (`mongod --replSet rs0` with `rs.initiate()`) and automated tests use an in-memory replica set (`MongoMemoryReplSet`).
- **[ASSUMPTION] JWT expiry**: Admin JWTs expire after `24h` by default (`JWT_EXPIRES_IN=24h`), a tradeoff accepted without refresh tokens, balancing session convenience against token exposure if leaked.
- **[ASSUMPTION] Token lookup database errors**: A database error during JWT user lookup in `requireAuth` returns `500 INTERNAL_ERROR`, not `401 UNAUTHORIZED`, because a database outage is not an invalid credential.
- **[ASSUMPTION] Background sweep interval**: The in-process expiry sweep runs every `60` seconds (`EXPIRY_SWEEP_INTERVAL_MS=60000`) to recover abandoned holds promptly without excessive database polling.
- **[ASSUMPTION] Duplicate-email signup response**: `POST /api/auth/signup` returns `409 Conflict` when an email is already registered, which reveals email registration status as an accepted usability tradeoff for a self-serve store admin onboarding flow.
- **[ASSUMPTION] Public single-product stock exposure**: `GET /api/products/:productId` is public and exposes the variant's current `stock` count so shoppers can see exact available units before placing a pickup reservation.
- **[ASSUMPTION] Request body size limit**: JSON request bodies are capped at `100kb` globally, which comfortably accommodates all valid store, product, and reservation payloads while preventing large-body abuse.
- **[ASSUMPTION] Currency and location format**: `pinCode` uses 6-digit numeric strings and `phone` uses 10-digit numeric strings (matching Indian postal/mobile conventions). Prices are finite non-negative numbers in a single implicit currency (INR) with no upper ceiling.
- **[ASSUMPTION] Stock ceiling**: `Product.stock` and stock adjustment `delta` magnitude are capped at `1,000,000` units to prevent overflow and invalid extreme inputs while accommodating retail store inventory.
- **[ASSUMPTION] Store address and phone**: `Store` includes required `address` and `phone` fields so shoppers know the exact counter/street and store contact number for pickup.
- **[ASSUMPTION] One creator per store; multiple stores per admin**: Each `Store` has one `createdBy` (`User`), and one `User` can create and manage multiple stores (for example, branches across different malls).
- **[ASSUMPTION] Public single-store read**: `GET /api/stores/:storeId` is public (omitting `createdBy`) so shoppers can inspect store pickup details, while `GET /api/stores` (admin store list), `PATCH`, and `DELETE` require owner JWT.
- **[ASSUMPTION] Product stock edited via dedicated endpoint**: `PATCH /api/products/:productId` updates only product metadata (and rejects `stock` with `400`); `stock` changes go exclusively through `PATCH /api/products/:productId/stock` using relative `delta` values so concurrent reservations are never overwritten by stale absolute counts.
- **[ASSUMPTION] Reservation quantity cap**: A single reservation is capped at `10` units (`1 <= quantity <= 10`) to limit accidental or abusive stock locking while allowing small multi-unit pickups.
- **[ASSUMPTION] Product snapshot on reservation**: `Reservation` stores `productSnapshot` (`name`, `brand`, `price`, `attributes`) at creation time so subsequent product edits do not alter the terms of an active hold or erase history after product deletion.
- **[ASSUMPTION] Deletion guards**: Deleting a `Product` is blocked (`409 Conflict`) while any `active` non-expired reservation exists; deleting a `Store` is blocked (`409 Conflict`) while any `Product` document exists for that store, and historical `Reservation` records are retained after store deletion.
- **[ASSUMPTION] Reservation token transport**: `X-Reservation-Token` header is used for shopper `GET` and `cancel` requests so the one-time secret is not exposed in URL query strings or server access logs.
- **[ASSUMPTION] Login password bounds**: On signup, passwords require at least 8 characters and at most 72 UTF-8 bytes (`400 VALIDATION_ERROR` otherwise). On login, a valid non-empty password outside 1 to 72 UTF-8 bytes (such as a short wrong password or a >72-byte input) returns `401 UNAUTHORIZED` (`Invalid email or password`) rather than `400` or `500`, avoiding policy leakage or bcrypt truncation surprises.
- **[ASSUMPTION] Auth rate-limit thresholds and test reset**: `POST /api/auth/login` allows `10` requests per `15 minutes` per IP and `POST /api/auth/signup` allows `5` requests per `15 minutes` per IP (configurable via env). In automated tests, the rate-limit counter store is reset before each test so rate-limit tests do not affect other test cases.
- **[ASSUMPTION] Expiry batch cap**: Both the background sweep and `GET /api/products/search` read-time expiry release are capped at `100` reservations per execution (`EXPIRY_BATCH_SIZE=100`).
- **[ASSUMPTION] Public search keyword behavior**: `q` performs escaped case-insensitive substring matching on `Product.name` and `Product.brand` rather than MongoDB `$text` search so partial queries match predictably without stemming or stopword issues.
- **[ASSUMPTION] Attributes stored as flat string map**: `Product.attributes` is limited to 20 flat string-to-string pairs so any category variant can be queried uniformly without nested object parsing.
- **[ASSUMPTION] Unknown query parameters**: Unknown query parameters on search and list endpoints return `400 VALIDATION_ERROR`.
- **[ASSUMPTION] Store-first search resolution**: Search resolves matching store IDs first when store location filters are provided, then queries products by `storeId`.
- **[ASSUMPTION] Empty body on reservation cancel and pickup**: `PATCH /api/reservations/:reservationId/cancel` and `PATCH /api/reservations/:reservationId/pickup` accept no request body; sending any body field (including `shopperPhone`) or any raw non-empty body without `Content-Type` returns `400 VALIDATION_ERROR`. `Content-Length: 0` without `Content-Type` and a 0-byte empty body (`""`) sent with `Content-Type: application/json` both pass through to the handler (`200 OK` on an active reservation), whereas `Transfer-Encoding: chunked` requests without `Content-Type` are rejected with `400 VALIDATION_ERROR` even when empty, and whitespace-only bodies sent with `Content-Type: application/json` fail JSON parsing with `400 VALIDATION_ERROR` (`Malformed JSON`).
- **[ASSUMPTION] Browser token storage for reservations**: The shopper's one-time `reservationToken` is kept in `sessionStorage` (`stockspot.hold.<reservationId>`) for the active tab across refreshes and is deleted upon cancellation or expiry.
- **[ASSUMPTION] Browser JWT storage for admins**: Admin JWTs and user summaries are stored in `localStorage` (`stockspot.auth`), accepting the standard browser XSS tradeoff, mitigated by strict React text rendering with zero inline HTML rendering.
- **[ASSUMPTION] Frontend request allowlisting**: The client builds every query string, request body, and custom header from explicit allowlists and omits empty fields so unknown parameters never trigger `400` rejections.
- **[ASSUMPTION] Self-reported browser location**: Shopper coordinates (`lat`, `lng`) are voluntarily supplied by the browser/client and are not independently verified or GPS-attested.
- **[ASSUMPTION] Straight-line distance**: Search radius filtering and `distance` sorting compute straight-line haversine distance (`$geoWithin` with `$centerSphere`), not road or travel distance.
- **[ASSUMPTION] External Google Maps directions**: The per-store directions link (`"Open in Google Maps"`) opens Google Maps in a new browser tab or external app rather than rendering map tiles or routing inside StockSpot.
- **[ASSUMPTION] Seed-only reviewer accounts**: `platform_reviewer` user accounts are provisioned solely by a server seed script and cannot be registered through public signup.
- **[ASSUMPTION] Manual verification scope**: Store verification is a manual platform-reviewer decision based on an admin declaration and optional metadata; it does not legally verify or certify business ownership.
- **[ASSUMPTION] GSTIN format-only check**: When supplied during verification request, `gstin` is validated strictly for 15-character syntax (`/^[0-9A-Z]{15}$/`) without external tax or government registry lookups.
- **[ASSUMPTION] Browser theme preference**: Light, dark, and system theme preferences are persisted in browser `localStorage` without a server-side user preference endpoint.
- **[ASSUMPTION] 500-store limit for distance search**: Geospatial coordinate searches reject radius matches exceeding `500` stores with `400 VALIDATION_ERROR` (requiring a smaller `radiusKm`) so in-memory haversine sorting and subsequent product `$in` queries remain bounded.
- **[ASSUMPTION] `[STRETCH]` TOTP storage and MFA token TTL**: When `[STRETCH]` TOTP is enabled, authenticator secrets are encrypted with AES-256-GCM using `TOTP_ENC_KEY` from the environment, and `/api/auth/login` issues a short-lived `5`-minute single-purpose `mfaToken` for `/api/auth/totp/verify`.
- **Open question**: Should v2 add a short human-friendly pickup code (for example, `SP-4821`) alongside `reservationId` for store admins to search at the counter, while still keeping `reservationToken` for shopper authorization?

---

## 14. Known limitations

- **Replica-set requirement**: Because reservation creation, cancellation, expiry release, and deletion guards use MongoDB multi-document transactions, MongoDB must run as a replica set (including single-node `rs0` in local development).
- **In-process expiry sweep assumes single API instance**: The 60-second `setInterval` sweep runs inside the Node.js process. If multiple server replicas are deployed, each instance runs its own sweep (safe from double-release due to transactional locking, though redundant without a distributed lock).
- **Bounded read-time release under high expiry bursts**: `GET /api/products/search` releases at most `100` expired reservations per request; if thousands expire at the exact same second, remaining holds clear over subsequent sweeps/searches.
- **Substring search scaling**: Escaped regex matching on `q`, `mallName`, and dynamic `attr.<key>` filters does not leverage B-tree prefix indexes at very large catalog sizes (100k+ products).
- **Straight-line geospatial distance and 500-store cap**: Coordinate searches compute straight-line haversine distance via `$geoWithin` (`$centerSphere`), not road distance, exclude stores without saved `location` coordinates, and fail with `400` if more than `500` stores fall inside the radius.
- **Self-reported shopper location**: Shopper coordinates (`lat`, `lng`) come directly from the browser/client and are not independently verified.
- **Manual verification is not legal proof**: Store verification is a manual review workflow plus a regex format check on optional GSTINs (`^[0-9A-Z]{15}$`), with no document review or government registry verification.
- **No map tiles or turn-by-turn routing**: Directions link externally to Google Maps; StockSpot includes no embedded map tiles, live traffic, or in-app turn-by-turn navigation.
- **Unrecoverable lost reservation token**: Because only the SHA-256 hash of `reservationToken` is stored, a shopper who closes or loses the confirmation page cannot recover the token to view or cancel their hold (though the store admin can still view or cancel it, and unclaimed holds auto-expire after 30 minutes).
- **In-memory rate-limit counters**: Auth rate-limit counters are stored in memory (`MemoryStore`), reset on process restart, and are not shared across multiple server instances.
- **No SMS or email OTP, offers, or shopper accounts**: Shopper accounts, offers/promotions, SMS/email OTP verification, and real-time stock/reservation push notifications are excluded from this release.
- **Optional TOTP MFA (`[STRETCH]` / future work)**: Authenticator-app TOTP two-factor authentication is tracked as `[STRETCH]` and remains future work if omitted from the build.
