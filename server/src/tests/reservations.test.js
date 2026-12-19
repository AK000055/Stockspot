import http from "node:http";
import net from "node:net";
import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { resetClockForTests, setClockForTests } from "../config/clock.js";
import User from "../models/User.js";
import Store from "../models/Store.js";
import Product from "../models/Product.js";
import Reservation from "../models/Reservation.js";
import { createApp } from "../app.js";
import { createAuthRateLimiters } from "../middleware/rateLimit.js";
import { assertTestJwtSecret, connectTestDB, getValidatedTestMongoUri } from "./testEnv.js";

const TEST_MONGODB_URI = getValidatedTestMongoUri();
assertTestJwtSecret();

const rateLimiters = createAuthRateLimiters();
const app = createApp({ rateLimiters });

async function signupAdmin(name, email) {
  const res = await request(app).post("/api/auth/signup").send({
    name,
    email,
    password: "StrongPassword123",
  });
  expect(res.status).toBe(201);
  return { token: res.body.token, user: res.body.user };
}

async function createStoreAndProduct(token, stock = 5) {
  const storeRes = await request(app)
    .post("/api/stores")
    .set("Authorization", `Bearer ${token}`)
    .send({
      name: "Reservation Store",
      city: "Bengaluru",
      pinCode: "560001",
      address: "100 MG Road",
      phone: "9876543210",
    });
  expect(storeRes.status).toBe(201);

  const prodRes = await request(app)
    .post(`/api/stores/${storeRes.body.id}/products`)
    .set("Authorization", `Bearer ${token}`)
    .send({
      name: "Pegasus 41",
      brand: "Nike",
      category: "shoes",
      price: 11995,
      stock,
      attributes: { size: "UK 9", color: "black" },
    });
  expect(prodRes.status).toBe(201);

  return { store: storeRes.body, product: prodRes.body };
}

async function assertStockSumInvariant(productId, initialStock) {
  const [product, activeAndPicked] = await Promise.all([
    Product.findById(productId).lean(),
    Reservation.find({
      productId,
      status: { $in: ["active", "picked_up"] },
    }).lean(),
  ]);
  const reservedUnits = activeAndPicked.reduce((sum, r) => sum + r.quantity, 0);
  expect(product.stock + reservedUnits).toBe(initialStock);
}

function reservationPayload(productId, overrides = {}) {
  return {
    productId,
    shopperName: "Rohan Mehta",
    shopperPhone: "9123456789",
    quantity: 1,
    ...overrides,
  };
}

describe("Reservations, atomic stock, and token auth", () => {
  beforeAll(async () => {
    await connectTestDB(TEST_MONGODB_URI);
    await mongoose.connection.dropDatabase();
    await Promise.all([
      User.syncIndexes(),
      Store.syncIndexes(),
      Product.syncIndexes(),
      Reservation.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    resetClockForTests();
    await rateLimiters.resetAll();
    await Promise.all([
      Reservation.deleteMany({}),
      Product.deleteMany({}),
      Store.deleteMany({}),
      User.deleteMany({}),
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetClockForTests();
  });

  afterAll(async () => {
    rateLimiters.shutdown();
    await mongoose.connection.close();
  });

  async function signupCustomer(name, email) {
    const res = await request(app).post("/api/auth/customer/signup").send({
      name,
      email,
      password: "StrongPassword123",
    });
    expect(res.status).toBe(201);
    return { token: res.body.token, user: res.body.user };
  }

  it("TC-1: two concurrent customer reservations for last unit result in one 201 and one 409, stock 0, and one Reservation", async () => {
    const owner = await signupAdmin("Owner", "tc1@example.com");
    const customer = await signupCustomer("Shopper TC1", "tc1-cust@example.com");
    const { product } = await createStoreAndProduct(owner.token, 1);

    const [r1, r2] = await Promise.all([
      request(app)
        .post("/api/reservations")
        .set("Authorization", `Bearer ${customer.token}`)
        .send(reservationPayload(product.id, { quantity: 1 })),
      request(app)
        .post("/api/reservations")
        .set("Authorization", `Bearer ${customer.token}`)
        .send(reservationPayload(product.id, { quantity: 1 })),
    ]);

    const sorted = [r1, r2].sort((a, b) => a.status - b.status);
    expect(sorted[0].status).toBe(201);
    expect(sorted[0].body.customerId).toBe(customer.user.id);
    expect(sorted[0].body.reservationToken).toBeUndefined();
    expect(sorted[1].status).toBe(409);
    expect(sorted[1].body.error.code).toBe("CONFLICT");

    const dbProd = await Product.findById(product.id);
    expect(dbProd.stock).toBe(0);
    expect(await Reservation.countDocuments({ productId: product.id })).toBe(1);
    await assertStockSumInvariant(product.id, 1);
  });

  it("TC-2: concurrent reservation of 2 and stock delta -1 on stock 2 allows only one to succeed and keeps stock >= 0", async () => {
    const owner = await signupAdmin("Owner", "tc2@example.com");
    const customer = await signupCustomer("Shopper TC2", "tc2-cust@example.com");
    const { product } = await createStoreAndProduct(owner.token, 2);

    const [reserveRes, stockRes] = await Promise.all([
      request(app)
        .post("/api/reservations")
        .set("Authorization", `Bearer ${customer.token}`)
        .send(reservationPayload(product.id, { quantity: 2 })),
      request(app)
        .patch(`/api/products/${product.id}/stock`)
        .set("Authorization", `Bearer ${owner.token}`)
        .send({ delta: -1 }),
    ]);

    const successStatuses = [reserveRes.status, stockRes.status].filter(
      (s) => s === 200 || s === 201
    );
    const conflictStatuses = [reserveRes.status, stockRes.status].filter((s) => s === 409);
    expect(successStatuses).toHaveLength(1);
    expect(conflictStatuses).toHaveLength(1);

    const dbProd = await Product.findById(product.id);
    expect([0, 1]).toContain(dbProd.stock);
  });

  it("TC-3: rolls back stock decrement and returns 500 INTERNAL_ERROR when Reservation.create rejects", async () => {
    const owner = await signupAdmin("Owner", "tc3@example.com");
    const customer = await signupCustomer("Shopper TC3", "tc3-cust@example.com");
    const { product } = await createStoreAndProduct(owner.token, 3);

    const spy = vi
      .spyOn(Reservation, "create")
      .mockRejectedValueOnce(new Error("Simulated DB write failure"));

    try {
      const res = await request(app)
        .post("/api/reservations")
        .set("Authorization", `Bearer ${customer.token}`)
        .send(reservationPayload(product.id, { quantity: 2 }));

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: {
          code: "INTERNAL_ERROR",
          message: "Something went wrong",
        },
      });
    } finally {
      spy.mockRestore();
    }

    const dbProd = await Product.findById(product.id);
    expect(dbProd.stock).toBe(3);
    expect(await Reservation.countDocuments({ productId: product.id })).toBe(0);
    await assertStockSumInvariant(product.id, 3);
  });

  it("Customer hold security: links hold to customerId, omits reservationToken/tokenHash, and blocks unauthenticated GET", async () => {
    const owner = await signupAdmin("Owner", "token-check@example.com");
    const customer = await signupCustomer("Shopper Auth", "token-check-cust@example.com");
    const { product } = await createStoreAndProduct(owner.token, 2);

    const createRes = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${customer.token}`)
      .send(reservationPayload(product.id, { quantity: 1 }));
    expect(createRes.status).toBe(201);
    expect(createRes.body.reservationToken).toBeUndefined();
    expect(createRes.body.tokenHash).toBeUndefined();
    expect(createRes.body.customerId).toBe(customer.user.id);

    const stored = await Reservation.findById(createRes.body.id).select("+tokenHash").lean();
    expect(stored.tokenHash).toBeNull();
    expect(String(stored.customerId)).toBe(customer.user.id);

    const anonGet = await request(app).get(`/api/reservations/${createRes.body.id}`);
    expect(anonGet.status).toBe(401);

    const getRes = await request(app)
      .get(`/api/reservations/${createRes.body.id}`)
      .set("Authorization", `Bearer ${customer.token}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.tokenHash).toBeUndefined();
    expect(getRes.body.reservationToken).toBeUndefined();
    await assertStockSumInvariant(product.id, 2);
  });

  it("TC-5: multiple active reservations maintain exact stock arithmetic (5 -> 3 -> 1 -> 409 -> 0) and sum invariant", async () => {
    const owner = await signupAdmin("Owner", "tc5@example.com");
    const customer = await signupCustomer("Shopper TC5", "tc5-cust@example.com");
    const { product } = await createStoreAndProduct(owner.token, 5);

    const r1 = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${customer.token}`)
      .send(reservationPayload(product.id, { quantity: 2 }));
    expect(r1.status).toBe(201);
    expect((await Product.findById(product.id)).stock).toBe(3);
    await assertStockSumInvariant(product.id, 5);

    const r2 = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${customer.token}`)
      .send(reservationPayload(product.id, { quantity: 2 }));
    expect(r2.status).toBe(201);
    expect((await Product.findById(product.id)).stock).toBe(1);
    await assertStockSumInvariant(product.id, 5);

    const r3Fail = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${customer.token}`)
      .send(reservationPayload(product.id, { quantity: 2 }));
    expect(r3Fail.status).toBe(409);
    expect((await Product.findById(product.id)).stock).toBe(1);
    await assertStockSumInvariant(product.id, 5);

    const r3Ok = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${customer.token}`)
      .send(reservationPayload(product.id, { quantity: 1 }));
    expect(r3Ok.status).toBe(201);
    expect((await Product.findById(product.id)).stock).toBe(0);
    await assertStockSumInvariant(product.id, 5);
  });

  it("Cancel restores stock once and rejects a second cancel with 409", async () => {
    const owner = await signupAdmin("Owner", "cancel@example.com");
    const customer = await signupCustomer("Shopper Cancel", "cancel-cust@example.com");
    const { product } = await createStoreAndProduct(owner.token, 4);

    const created = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${customer.token}`)
      .send(reservationPayload(product.id, { quantity: 2 }));
    expect(created.status).toBe(201);
    expect((await Product.findById(product.id)).stock).toBe(2);

    const cancel1 = await request(app)
      .patch(`/api/reservations/${created.body.id}/cancel`)
      .set("Authorization", `Bearer ${customer.token}`);
    expect(cancel1.status).toBe(200);
    expect(cancel1.body.status).toBe("cancelled");
    expect(cancel1.body.cancelledAt).toBeTruthy();
    expect((await Product.findById(product.id)).stock).toBe(4);
    await assertStockSumInvariant(product.id, 4);

    const cancel2 = await request(app)
      .patch(`/api/reservations/${created.body.id}/cancel`)
      .set("Authorization", `Bearer ${customer.token}`);
    expect(cancel2.status).toBe(409);
    expect((await Product.findById(product.id)).stock).toBe(4);
    await assertStockSumInvariant(product.id, 4);
  });

  it("Pickup transitions active to picked_up without changing stock and rejects a second pickup with 409", async () => {
    const owner = await signupAdmin("Owner", "pickup@example.com");
    const customer = await signupCustomer("Shopper Pickup", "pickup-cust@example.com");
    const { product } = await createStoreAndProduct(owner.token, 4);

    const created = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${customer.token}`)
      .send(reservationPayload(product.id, { quantity: 2 }));
    expect(created.status).toBe(201);
    expect((await Product.findById(product.id)).stock).toBe(2);

    const pickup1 = await request(app)
      .patch(`/api/reservations/${created.body.id}/pickup`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(pickup1.status).toBe(200);
    expect(pickup1.body.status).toBe("picked_up");
    expect(pickup1.body.pickedUpAt).toBeTruthy();
    expect((await Product.findById(product.id)).stock).toBe(2);
    await assertStockSumInvariant(product.id, 4);

    const pickup2 = await request(app)
      .patch(`/api/reservations/${created.body.id}/pickup`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(pickup2.status).toBe(409);
    expect((await Product.findById(product.id)).stock).toBe(2);
    await assertStockSumInvariant(product.id, 4);
  });

  it("TC-11: enforces authenticated customer & store-owner authorization on POST, GET, and cancel", async () => {
    const owner = await signupAdmin("Owner", "br19-owner@example.com");
    const otherAdmin = await signupAdmin("Other", "br19-other@example.com");
    const custOwner = await signupCustomer("Customer Owner", "br19-cust1@example.com");
    const otherCust = await signupCustomer("Other Customer", "br19-cust2@example.com");
    const { product } = await createStoreAndProduct(owner.token, 10);

    async function makeFreshHold() {
      const res = await request(app)
        .post("/api/reservations")
        .set("Authorization", `Bearer ${custOwner.token}`)
        .send(reservationPayload(product.id, { quantity: 1 }));
      expect(res.status).toBe(201);
      return res.body;
    }

    // 1. Anonymous, bad JWT, or store_admin on POST -> rejected and stock stays unchanged
    const anonCreate = await request(app)
      .post("/api/reservations")
      .send(reservationPayload(product.id, { quantity: 1 }));
    expect(anonCreate.status).toBe(401);
    const badJwtCreate = await request(app)
      .post("/api/reservations")
      .set("Authorization", "Bearer not.a.jwt")
      .send(reservationPayload(product.id, { quantity: 1 }));
    expect(badJwtCreate.status).toBe(401);
    const adminCreate = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${owner.token}`)
      .send(reservationPayload(product.id, { quantity: 1 }));
    expect(adminCreate.status).toBe(403);
    expect((await Product.findById(product.id)).stock).toBe(10);

    // 2. Owning customer JWT -> 200 (GET & cancel)
    const h1 = await makeFreshHold();
    expect(
      (await request(app).get(`/api/reservations/${h1.id}`).set("Authorization", `Bearer ${custOwner.token}`)).status
    ).toBe(200);
    expect(
      (await request(app).patch(`/api/reservations/${h1.id}/cancel`).set("Authorization", `Bearer ${custOwner.token}`)).status
    ).toBe(200);

    // 3. Legacy X-Reservation-Token header without JWT -> 401 (no anonymous token access)
    const h2 = await makeFreshHold();
    const fakeHeaderVal = crypto.randomBytes(32).toString("hex");
    expect(
      (await request(app).get(`/api/reservations/${h2.id}`).set("X-Reservation-Token", fakeHeaderVal)).status
    ).toBe(401);
    expect(
      (await request(app).patch(`/api/reservations/${h2.id}/cancel`).set("X-Reservation-Token", fakeHeaderVal)).status
    ).toBe(401);

    // 4. Other customer JWT -> 403
    expect(
      (await request(app).get(`/api/reservations/${h2.id}`).set("Authorization", `Bearer ${otherCust.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).patch(`/api/reservations/${h2.id}/cancel`).set("Authorization", `Bearer ${otherCust.token}`)).status
    ).toBe(403);

    // 5. Store owner JWT -> 200 (even if stray X-Reservation-Token is present)
    expect(
      (
        await request(app)
          .get(`/api/reservations/${h2.id}`)
          .set("Authorization", `Bearer ${owner.token}`)
          .set("X-Reservation-Token", "bad!token")
      ).status
    ).toBe(200);
    expect(
      (await request(app).patch(`/api/reservations/${h2.id}/cancel`).set("Authorization", `Bearer ${owner.token}`)).status
    ).toBe(200);

    // 6. Other store admin JWT -> 403
    const h3 = await makeFreshHold();
    expect(
      (await request(app).get(`/api/reservations/${h3.id}`).set("Authorization", `Bearer ${otherAdmin.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).patch(`/api/reservations/${h3.id}/cancel`).set("Authorization", `Bearer ${otherAdmin.token}`)).status
    ).toBe(403);

    // 7. No credentials -> 401
    expect((await request(app).get(`/api/reservations/${h3.id}`)).status).toBe(401);
    expect((await request(app).patch(`/api/reservations/${h3.id}/cancel`)).status).toBe(401);

    // 8. Cancel body with shopperPhone -> 400, and reservation stays active
    const cancelWithPhone = await request(app)
      .patch(`/api/reservations/${h3.id}/cancel`)
      .set("Authorization", `Bearer ${custOwner.token}`)
      .send({ shopperPhone: "9123456789" });
    expect(cancelWithPhone.status).toBe(400);
    expect(cancelWithPhone.body.error.code).toBe("VALIDATION_ERROR");
    expect((await Reservation.findById(h3.id)).status).toBe("active");

    await assertStockSumInvariant(product.id, 10);
  });

  it("TC-12 (reservation) & store reservation listing: enforces ownership, pagination, status filter, and 400 on bad status", async () => {
    const owner = await signupAdmin("Owner", "list-owner@example.com");
    const other = await signupAdmin("Other", "list-other@example.com");
    const customer = await signupCustomer("List Shopper", "list-cust@example.com");
    const { store, product } = await createStoreAndProduct(owner.token, 10);

    const baseTime = Date.UTC(2026, 11, 18, 14, 0, 0);
    setClockForTests(() => baseTime);
    const r1 = (
      await request(app)
        .post("/api/reservations")
        .set("Authorization", `Bearer ${customer.token}`)
        .send(reservationPayload(product.id, { shopperName: "Shopper 1" }))
    ).body;

    setClockForTests(() => baseTime + 1000);
    const r2 = (
      await request(app)
        .post("/api/reservations")
        .set("Authorization", `Bearer ${customer.token}`)
        .send(reservationPayload(product.id, { shopperName: "Shopper 2" }))
    ).body;

    setClockForTests(() => baseTime + 2000);
    const r3 = (
      await request(app)
        .post("/api/reservations")
        .set("Authorization", `Bearer ${customer.token}`)
        .send(reservationPayload(product.id, { shopperName: "Shopper 3" }))
    ).body;

    // Pick up r2
    await request(app)
      .patch(`/api/reservations/${r2.id}/pickup`)
      .set("Authorization", `Bearer ${owner.token}`);

    // Cross-store 403 on list and pickup
    const crossList = await request(app)
      .get(`/api/stores/${store.id}/reservations`)
      .set("Authorization", `Bearer ${other.token}`);
    expect(crossList.status).toBe(403);

    const crossPickup = await request(app)
      .patch(`/api/reservations/${r1.id}/pickup`)
      .set("Authorization", `Bearer ${other.token}`);
    expect(crossPickup.status).toBe(403);
    expect((await Reservation.findById(r1.id)).status).toBe("active");

    // Owner paginated list
    const page1 = await request(app)
      .get(`/api/stores/${store.id}/reservations?page=1&limit=2`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(page1.status).toBe(200);
    expect(page1.body.totalItems).toBe(3);
    expect(page1.body.totalPages).toBe(2);
    expect(page1.body.items.map((i) => i.id)).toEqual([r3.id, r2.id]);
    expect(page1.body.items.every((i) => i.tokenHash === undefined && i.reservationToken === undefined)).toBe(true);

    const pickedOnly = await request(app)
      .get(`/api/stores/${store.id}/reservations?status=picked_up`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(pickedOnly.status).toBe(200);
    expect(pickedOnly.body.totalItems).toBe(1);
    expect(pickedOnly.body.items[0].id).toBe(r2.id);

    const badStatus = await request(app)
      .get(`/api/stores/${store.id}/reservations?status=invalid_status`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(badStatus.status).toBe(400);
    expect(badStatus.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("Validation: rejects quantity 0 and 11, invalid productId, and forbidden fields with 400 VALIDATION_ERROR", async () => {
    const owner = await signupAdmin("Owner", "val-res@example.com");
    const customer = await signupCustomer("Validation Shopper", "val-cust@example.com");
    const { product } = await createStoreAndProduct(owner.token, 5);

    for (const badBody of [
      reservationPayload(product.id, { quantity: 0 }),
      reservationPayload(product.id, { quantity: 11 }),
      reservationPayload("not-an-object-id"),
      reservationPayload(product.id, { status: "picked_up" }),
      reservationPayload(product.id, { tokenHash: "a".repeat(64) }),
      reservationPayload(product.id, { expiresAt: new Date().toISOString() }),
      reservationPayload(product.id, { createdBy: owner.user.id }),
    ]) {
      const res = await request(app)
        .post("/api/reservations")
        .set("Authorization", `Bearer ${customer.token}`)
        .send(badBody);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }

    // Pickup rejects non-empty body
    const created = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${customer.token}`)
      .send(reservationPayload(product.id));
    const badPickupBody = await request(app)
      .patch(`/api/reservations/${created.body.id}/pickup`)
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ note: "picked up" });
    expect(badPickupBody.status).toBe(400);
    expect(badPickupBody.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("Check 2 (Pickup 403 vs 404): returns 403 when non-owner admin calls pickup (reservation stays active) and 404 for missing ObjectId", async () => {
    const adminA = await signupAdmin("Admin A", "pickup-a@example.com");
    const adminB = await signupAdmin("Admin B", "pickup-b@example.com");
    const customer = await signupCustomer("Pickup Check Shopper", "pickup-check-cust@example.com");
    const { product } = await createStoreAndProduct(adminA.token, 3);

    const hold = (
      await request(app)
        .post("/api/reservations")
        .set("Authorization", `Bearer ${customer.token}`)
        .send(reservationPayload(product.id, { quantity: 1 }))
    ).body;

    const forbiddenRes = await request(app)
      .patch(`/api/reservations/${hold.id}/pickup`)
      .set("Authorization", `Bearer ${adminB.token}`);
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.body.error.code).toBe("FORBIDDEN");
    expect((await Reservation.findById(hold.id)).status).toBe("active");

    const missingId = new mongoose.Types.ObjectId().toString();
    const notFoundRes = await request(app)
      .patch(`/api/reservations/${missingId}/pickup`)
      .set("Authorization", `Bearer ${adminA.token}`);
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.body.error.code).toBe("NOT_FOUND");
  });

  it("Check 4 (Empty body): allows no body/no Content-Type on cancel and pickup, and rejects JSON or raw body even without Content-Type", async () => {
    const owner = await signupAdmin("Owner", "empty-body@example.com");
    const customer = await signupCustomer("Empty Body Shopper", "empty-body-cust@example.com");
    const { product } = await createStoreAndProduct(owner.token, 5);

    const sendRawPatchNoContentType = (serverUrl, pathStr, rawBody, authToken = owner.token) =>
      new Promise((resolve, reject) => {
        const url = new URL(pathStr, serverUrl);
        const req = http.request(
          url,
          {
            method: "PATCH",
            headers: {
              Authorization: `Bearer ${authToken}`,
              ...(rawBody !== undefined ? { "Content-Length": Buffer.byteLength(rawBody) } : {}),
            },
          },
          (res) => {
            let chunks = "";
            res.on("data", (d) => {
              chunks += d;
            });
            res.on("end", () => {
              resolve({ status: res.statusCode, body: chunks ? JSON.parse(chunks) : null });
            });
          }
        );
        req.on("error", reject);
        if (rawBody !== undefined) {
          req.write(rawBody);
        }
        req.end();
      });

    const srv = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${srv.address().port}`;

    try {
      // Cancel with no body & no Content-Type -> 200
      const hCancelOk = (
        await request(app)
          .post("/api/reservations")
          .set("Authorization", `Bearer ${customer.token}`)
          .send(reservationPayload(product.id))
      ).body;
      const rawNoBodyCancel = await new Promise((resolve, reject) => {
        const req = http.request(
          new URL(`/api/reservations/${hCancelOk.id}/cancel`, baseUrl),
          {
            method: "PATCH",
            headers: { Authorization: `Bearer ${customer.token}` },
          },
          (res) => {
            let chunks = "";
            res.on("data", (d) => {
              chunks += d;
            });
            res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(chunks) }));
          }
        );
        req.on("error", reject);
        req.end();
      });
      expect(rawNoBodyCancel.status).toBe(200);
      expect(rawNoBodyCancel.body.status).toBe("cancelled");

      // Cancel with JSON body {"shopperPhone":"9876543210"} + Content-Type: application/json -> 400
      const hCancelBadJson = (
        await request(app)
          .post("/api/reservations")
          .set("Authorization", `Bearer ${customer.token}`)
          .send(reservationPayload(product.id))
      ).body;
      const badJsonCancel = await request(app)
        .patch(`/api/reservations/${hCancelBadJson.id}/cancel`)
        .set("Authorization", `Bearer ${customer.token}`)
        .set("Content-Type", "application/json")
        .send({ shopperPhone: "9876543210" });
      expect(badJsonCancel.status).toBe(400);
      expect(badJsonCancel.body.error.code).toBe("VALIDATION_ERROR");
      expect((await Reservation.findById(hCancelBadJson.id)).status).toBe("active");

      // Cancel with body and NO Content-Type header -> 400
      const rawBodyNoCtCancel = await sendRawPatchNoContentType(
        baseUrl,
        `/api/reservations/${hCancelBadJson.id}/cancel`,
        '{"shopperPhone":"9876543210"}',
        customer.token
      );
      expect(rawBodyNoCtCancel.status).toBe(400);
      expect(rawBodyNoCtCancel.body.error.code).toBe("VALIDATION_ERROR");
      expect((await Reservation.findById(hCancelBadJson.id)).status).toBe("active");

      // Pickup with no body & no Content-Type -> 200
      const hPickupOk = (
        await request(app)
          .post("/api/reservations")
          .set("Authorization", `Bearer ${customer.token}`)
          .send(reservationPayload(product.id))
      ).body;
      const noBodyPickup = await sendRawPatchNoContentType(
        baseUrl,
        `/api/reservations/${hPickupOk.id}/pickup`,
        undefined
      );
      expect(noBodyPickup.status).toBe(200);
      expect(noBodyPickup.body.status).toBe("picked_up");

      // Pickup with JSON body {"shopperPhone":"9876543210"} + Content-Type: application/json -> 400
      const hPickupBad = (
        await request(app)
          .post("/api/reservations")
          .set("Authorization", `Bearer ${customer.token}`)
          .send(reservationPayload(product.id))
      ).body;
      const badJsonPickup = await request(app)
        .patch(`/api/reservations/${hPickupBad.id}/pickup`)
        .set("Authorization", `Bearer ${owner.token}`)
        .set("Content-Type", "application/json")
        .send({ shopperPhone: "9876543210" });
      expect(badJsonPickup.status).toBe(400);
      expect(badJsonPickup.body.error.code).toBe("VALIDATION_ERROR");
      expect((await Reservation.findById(hPickupBad.id)).status).toBe("active");

      // Pickup with body and NO Content-Type header -> 400
      const rawBodyNoCtPickup = await sendRawPatchNoContentType(
        baseUrl,
        `/api/reservations/${hPickupBad.id}/pickup`,
        '{"shopperPhone":"9876543210"}'
      );
      expect(rawBodyNoCtPickup.status).toBe(400);
      expect(rawBodyNoCtPickup.body.error.code).toBe("VALIDATION_ERROR");
      expect((await Reservation.findById(hPickupBad.id)).status).toBe("active");
    } finally {
      await new Promise((resolve) => srv.close(resolve));
    }
  });

  it("Part 2a-d (Empty-body edge cases): tests Content-Length 0, empty application/json, chunked empty, and whitespace-only JSON on cancel and pickup with no side effects", async () => {
    const owner = await signupAdmin("Owner", "empty-edge@example.com");
    const customer = await signupCustomer("Edge Shopper", "empty-edge-cust@example.com");
    const { product } = await createStoreAndProduct(owner.token, 10);

    const srv = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const port = srv.address().port;

    const sendRawSocketHttp = (rawRequest) =>
      new Promise((resolve, reject) => {
        const socket = net.connect(port, "127.0.0.1", () => {
          socket.write(rawRequest);
        });
        let raw = "";
        socket.on("data", (chunk) => {
          raw += chunk.toString("utf8");
        });
        socket.on("end", () => {
          const splitIndex = raw.indexOf("\r\n\r\n");
          const head = splitIndex >= 0 ? raw.slice(0, splitIndex) : raw;
          const bodyStr = splitIndex >= 0 ? raw.slice(splitIndex + 4) : "";
          const status = Number.parseInt(head.split(" ")[1], 10);
          resolve({ status, body: bodyStr ? JSON.parse(bodyStr) : null });
        });
        socket.on("error", reject);
      });

    try {
      // Case a: Content-Length: 0, no body, no Content-Type -> 200 on cancel and pickup
      const hCancelA = (
        await request(app)
          .post("/api/reservations")
          .set("Authorization", `Bearer ${customer.token}`)
          .send(reservationPayload(product.id))
      ).body;
      const cancelA = await sendRawSocketHttp(
        `PATCH /api/reservations/${hCancelA.id}/cancel HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${customer.token}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`
      );
      expect(cancelA.status).toBe(200);
      expect(cancelA.body.status).toBe("cancelled");

      const hPickupA = (
        await request(app)
          .post("/api/reservations")
          .set("Authorization", `Bearer ${customer.token}`)
          .send(reservationPayload(product.id))
      ).body;
      const pickupA = await sendRawSocketHttp(
        `PATCH /api/reservations/${hPickupA.id}/pickup HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${owner.token}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`
      );
      expect(pickupA.status).toBe(200);
      expect(pickupA.body.status).toBe("picked_up");

      // Case b: exact empty body "" (0 bytes) sent as application/json -> 200 on cancel and pickup
      const hCancelB = (
        await request(app)
          .post("/api/reservations")
          .set("Authorization", `Bearer ${customer.token}`)
          .send(reservationPayload(product.id))
      ).body;
      const cancelB = await sendRawSocketHttp(
        `PATCH /api/reservations/${hCancelB.id}/cancel HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${customer.token}\r\nContent-Type: application/json\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`
      );
      expect(cancelB.status).toBe(200);
      expect(cancelB.body.status).toBe("cancelled");

      const hPickupB = (
        await request(app)
          .post("/api/reservations")
          .set("Authorization", `Bearer ${customer.token}`)
          .send(reservationPayload(product.id))
      ).body;
      const pickupB = await sendRawSocketHttp(
        `PATCH /api/reservations/${hPickupB.id}/pickup HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${owner.token}\r\nContent-Type: application/json\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`
      );
      expect(pickupB.status).toBe(200);
      expect(pickupB.body.status).toBe("picked_up");

      // Case c: Transfer-Encoding: chunked with empty body and no Content-Type -> 400 VALIDATION_ERROR; stock & status unchanged
      const hShared = (
        await request(app)
          .post("/api/reservations")
          .set("Authorization", `Bearer ${customer.token}`)
          .send(reservationPayload(product.id, { quantity: 2 }))
      ).body;
      const stockBeforeRejects = (await Product.findById(product.id)).stock;

      const cancelC = await sendRawSocketHttp(
        `PATCH /api/reservations/${hShared.id}/cancel HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${customer.token}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n0\r\n\r\n`
      );
      expect(cancelC.status).toBe(400);
      expect(cancelC.body.error.code).toBe("VALIDATION_ERROR");
      expect((await Reservation.findById(hShared.id)).status).toBe("active");
      expect((await Product.findById(product.id)).stock).toBe(stockBeforeRejects);

      const pickupC = await sendRawSocketHttp(
        `PATCH /api/reservations/${hShared.id}/pickup HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${owner.token}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n0\r\n\r\n`
      );
      expect(pickupC.status).toBe(400);
      expect(pickupC.body.error.code).toBe("VALIDATION_ERROR");
      expect((await Reservation.findById(hShared.id)).status).toBe("active");
      expect((await Product.findById(product.id)).stock).toBe(stockBeforeRejects);

      // Case d: whitespace-only body ("   ") sent as application/json -> 400 VALIDATION_ERROR (Malformed JSON); stock & status unchanged
      const cancelD = await sendRawSocketHttp(
        `PATCH /api/reservations/${hShared.id}/cancel HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${customer.token}\r\nContent-Type: application/json\r\nContent-Length: 3\r\nConnection: close\r\n\r\n   `
      );
      expect(cancelD.status).toBe(400);
      expect(cancelD.body.error.code).toBe("VALIDATION_ERROR");
      expect(cancelD.body.error.message).toBe("Malformed JSON");
      expect((await Reservation.findById(hShared.id)).status).toBe("active");
      expect((await Product.findById(product.id)).stock).toBe(stockBeforeRejects);

      const pickupD = await sendRawSocketHttp(
        `PATCH /api/reservations/${hShared.id}/pickup HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${owner.token}\r\nContent-Type: application/json\r\nContent-Length: 3\r\nConnection: close\r\n\r\n   `
      );
      expect(pickupD.status).toBe(400);
      expect(pickupD.body.error.code).toBe("VALIDATION_ERROR");
      expect(pickupD.body.error.message).toBe("Malformed JSON");
      expect((await Reservation.findById(hShared.id)).status).toBe("active");
      expect((await Product.findById(product.id)).stock).toBe(stockBeforeRejects);
    } finally {
      await new Promise((resolve) => srv.close(resolve));
    }
  });

  it("TC-46: GET /api/reservations/:reservationId includes store contact with valid customer JWT and returns 401 without store data when unauthenticated", async () => {
    const owner = await signupAdmin("Owner", "tc46-owner@example.com");
    const customer = await signupCustomer("TC46 Shopper", "tc46-cust@example.com");
    const { store, product } = await createStoreAndProduct(owner.token, 5);

    const createRes = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${customer.token}`)
      .send(reservationPayload(product.id, { quantity: 1 }));
    expect(createRes.status).toBe(201);
    expect(createRes.body.store).toBeUndefined();

    const unauthRes = await request(app).get(`/api/reservations/${createRes.body.id}`);
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.body.error.code).toBe("UNAUTHORIZED");
    expect(unauthRes.body.store).toBeUndefined();

    const getRes = await request(app)
      .get(`/api/reservations/${createRes.body.id}`)
      .set("Authorization", `Bearer ${customer.token}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.store).toEqual({
      id: store.id,
      name: store.name,
      address: store.address,
      phone: store.phone,
      city: store.city,
      pinCode: store.pinCode,
      mallName: store.mallName,
      verificationStatus: "unverified",
    });
  });

  it("Release-gate auth invariant: failed authorization never modifies stock or expires another user's hold", async () => {
    const T = Date.UTC(2026, 11, 18, 16, 0, 0);
    setClockForTests(() => T);

    const owner = await signupAdmin("Owner", "rg-owner@example.com");
    const otherAdmin = await signupAdmin("Other Admin", "rg-other-admin@example.com");
    const custOwner = await signupCustomer("Cust One", "rg-cust1@example.com");
    const otherCust = await signupCustomer("Cust Two", "rg-cust2@example.com");
    const { store, product } = await createStoreAndProduct(owner.token, 5);

    const holdRes = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${custOwner.token}`)
      .send(reservationPayload(product.id, { quantity: 2 }));
    expect(holdRes.status).toBe(201);
    const holdId = holdRes.body.id;
    expect((await Product.findById(product.id)).stock).toBe(3);

    // Role isolation across customer and admin reservation routes
    expect(
      (await request(app).get("/api/customers/reservations").set("Authorization", `Bearer ${owner.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get(`/api/stores/${store.id}/reservations`).set("Authorization", `Bearer ${custOwner.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).patch(`/api/reservations/${holdId}/pickup`).set("Authorization", `Bearer ${custOwner.token}`)).status
    ).toBe(403);

    // Failed cancellations (anonymous, bad JWT, wrong customer, non-owner admin) never change status or stock
    expect((await request(app).patch(`/api/reservations/${holdId}/cancel`)).status).toBe(401);
    expect(
      (await request(app).patch(`/api/reservations/${holdId}/cancel`).set("Authorization", "Bearer bad.jwt")).status
    ).toBe(401);
    expect(
      (await request(app).patch(`/api/reservations/${holdId}/cancel`).set("Authorization", `Bearer ${otherCust.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).patch(`/api/reservations/${holdId}/cancel`).set("Authorization", `Bearer ${otherAdmin.token}`)).status
    ).toBe(403);
    expect((await Reservation.findById(holdId)).status).toBe("active");
    expect((await Product.findById(product.id)).stock).toBe(3);

    // Advance clock past 30 minutes: unauthorized GET must return 403 BEFORE releasing expiry or modifying stock
    setClockForTests(() => T + 31 * 60 * 1000);
    expect(
      (await request(app).get(`/api/reservations/${holdId}`).set("Authorization", `Bearer ${otherCust.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get(`/api/reservations/${holdId}`).set("Authorization", `Bearer ${otherAdmin.token}`)).status
    ).toBe(403);
    expect((await Reservation.findById(holdId)).status).toBe("active");
    expect((await Product.findById(product.id)).stock).toBe(3);

    // Authorized owner GET now triggers read-time expiry once and restores stock cleanly
    const ownerGet = await request(app)
      .get(`/api/reservations/${holdId}`)
      .set("Authorization", `Bearer ${custOwner.token}`);
    expect(ownerGet.status).toBe(200);
    expect(ownerGet.body.status).toBe("expired");
    expect((await Product.findById(product.id)).stock).toBe(5);
  });
});
