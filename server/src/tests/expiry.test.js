import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { resetClockForTests, setClockForTests } from "../config/clock.js";
import User from "../models/User.js";
import Store from "../models/Store.js";
import Product from "../models/Product.js";
import Reservation from "../models/Reservation.js";
import { createApp } from "../app.js";
import { createAuthRateLimiters } from "../middleware/rateLimit.js";
import { runExpirySweepOnce } from "../jobs/expirySweep.js";
import { assertTestJwtSecret, connectTestDB, getValidatedTestMongoUri } from "./testEnv.js";

const TEST_MONGODB_URI = getValidatedTestMongoUri();
assertTestJwtSecret();

const rateLimiters = createAuthRateLimiters();
const app = createApp({ rateLimiters });
const THIRTY_ONE_MINUTES_MS = 31 * 60 * 1000;

async function signupAdmin(email = "expiry-owner@example.com") {
  const res = await request(app).post("/api/auth/signup").send({
    name: "Expiry Owner",
    email,
    password: "StrongPassword123",
  });
  expect(res.status).toBe(201);
  return { token: res.body.token, user: res.body.user };
}

async function createStoreAndProduct(token, stock = 1) {
  const storeRes = await request(app)
    .post("/api/stores")
    .set("Authorization", `Bearer ${token}`)
    .send({
      name: "Expiry Store",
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
      name: "Expiry Sneaker",
      brand: "Nike",
      category: "shoes",
      price: 5000,
      stock,
      attributes: { size: "UK 9" },
    });
  expect(prodRes.status).toBe(201);

  return { store: storeRes.body, product: prodRes.body };
}

describe("Reservation expiry release and background sweep", () => {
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
    resetClockForTests();
  });

  afterAll(async () => {
    rateLimiters.shutdown();
    await mongoose.connection.close();
  });

  async function createCustomerHold(productId, quantity, email = "exp-cust@example.com") {
    const custRes = await request(app).post("/api/auth/customer/signup").send({
      name: "Expiry Shopper",
      email,
      password: "Password123!",
    });
    expect(custRes.status).toBe(201);

    const holdRes = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${custRes.body.token}`)
      .send({
        productId,
        shopperName: "Expiry Shopper",
        shopperPhone: "9123456789",
        quantity,
      });
    expect(holdRes.status).toBe(201);
    return { ...holdRes.body, customerToken: custRes.body.token };
  }

  it("TC-6: read-time expiry release on GET /api/products/search restores stock and marks reservation expired", async () => {
    const T = Date.UTC(2026, 11, 18, 10, 0, 0);
    setClockForTests(() => T);

    const owner = await signupAdmin("tc6@example.com");
    const { product } = await createStoreAndProduct(owner.token, 1);
    const hold = await createCustomerHold(product.id, 1, "tc6-cust@example.com");

    expect((await Product.findById(product.id)).stock).toBe(0);

    setClockForTests(() => T + THIRTY_ONE_MINUTES_MS);

    const searchRes = await request(app)
      .get("/api/products/search")
      .query({ inStockOnly: "true" });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.totalItems).toBe(1);
    expect(searchRes.body.items[0].id).toBe(product.id);
    expect(searchRes.body.items[0].stock).toBe(1);

    const stored = await Reservation.findById(hold.id);
    expect(stored.status).toBe("expired");
    expect(stored.expiredAt).toEqual(new Date(T + THIRTY_ONE_MINUTES_MS));
  });

  it("TC-7: runExpirySweepOnce restores stock once and second sweep is a no-op", async () => {
    const T = Date.UTC(2026, 11, 18, 10, 0, 0);
    setClockForTests(() => T);

    const owner = await signupAdmin("tc7@example.com");
    const { product } = await createStoreAndProduct(owner.token, 2);
    await createCustomerHold(product.id, 2, "tc7-cust@example.com");
    expect((await Product.findById(product.id)).stock).toBe(0);

    setClockForTests(() => T + THIRTY_ONE_MINUTES_MS);

    const released1 = await runExpirySweepOnce(100);
    expect(released1).toBe(1);
    expect((await Product.findById(product.id)).stock).toBe(2);

    const released2 = await runExpirySweepOnce(100);
    expect(released2).toBe(0);
    expect((await Product.findById(product.id)).stock).toBe(2);
  });

  it("TC-8: concurrent read-time release and background sweep restore stock exactly once", async () => {
    const T = Date.UTC(2026, 11, 18, 10, 0, 0);
    setClockForTests(() => T);

    const owner = await signupAdmin("tc8@example.com");
    const { product } = await createStoreAndProduct(owner.token, 1);
    const hold = await createCustomerHold(product.id, 1, "tc8-cust@example.com");
    expect((await Product.findById(product.id)).stock).toBe(0);

    setClockForTests(() => T + THIRTY_ONE_MINUTES_MS);

    const [searchRes] = await Promise.all([
      request(app).get("/api/products/search").query({ inStockOnly: "true" }),
      runExpirySweepOnce(100),
    ]);

    expect(searchRes.status).toBe(200);
    expect((await Product.findById(product.id)).stock).toBe(1);
    expect((await Reservation.findById(hold.id)).status).toBe("expired");
  });

  it("TC-9: search read-time expiry release is bounded to 100 reservations per request", async () => {
    const T = Date.UTC(2026, 11, 18, 10, 0, 0);
    setClockForTests(() => T);

    const owner = await signupAdmin("tc9@example.com");
    const { store, product } = await createStoreAndProduct(owner.token, 200);

    // Seed 120 active reservations of quantity 1 and adjust stock to 80
    await Product.updateOne({ _id: product.id }, { $set: { stock: 80 } });
    const batch = Array.from({ length: 120 }, (_, i) => ({
      productId: product.id,
      storeId: store.id,
      shopperName: `Shopper ${i}`,
      shopperPhone: "9123456789",
      quantity: 1,
      status: "active",
      tokenHash: crypto.createHash("sha256").update(`tc9-tok-${i}`).digest("hex"),
      productSnapshot: {
        name: product.name,
        brand: product.brand,
        price: product.price,
        attributes: { size: "UK 9" },
      },
    }));
    await Reservation.create(batch);

    setClockForTests(() => T + THIRTY_ONE_MINUTES_MS);

    const searchRes = await request(app).get("/api/products/search");
    expect(searchRes.status).toBe(200);

    const expiredCount = await Reservation.countDocuments({
      productId: product.id,
      status: "expired",
    });
    const activeCount = await Reservation.countDocuments({
      productId: product.id,
      status: "active",
    });

    expect(expiredCount).toBe(100);
    expect(activeCount).toBe(20);
    expect((await Product.findById(product.id)).stock).toBe(180);
  });

  it("TC-10: expired holds reject pickup (409) and cancel (409), return status expired on GET (200), and restore stock once", async () => {
    const T = Date.UTC(2026, 11, 18, 10, 0, 0);
    setClockForTests(() => T);

    const owner = await signupAdmin("tc10@example.com");
    const { product } = await createStoreAndProduct(owner.token, 3);

    const custRes = await request(app).post("/api/auth/customer/signup").send({
      name: "TC10 Shopper",
      email: "tc10-cust@example.com",
      password: "Password123!",
    });
    expect(custRes.status).toBe(201);
    const custToken = custRes.body.token;

    const createOneHold = async () => {
      const r = await request(app)
        .post("/api/reservations")
        .set("Authorization", `Bearer ${custToken}`)
        .send({
          productId: product.id,
          shopperName: "TC10 Shopper",
          shopperPhone: "9123456789",
          quantity: 1,
        });
      expect(r.status).toBe(201);
      return r.body;
    };

    const hPickup = await createOneHold();
    const hCancel = await createOneHold();
    const hGet = await createOneHold();
    expect((await Product.findById(product.id)).stock).toBe(0);

    setClockForTests(() => T + THIRTY_ONE_MINUTES_MS);

    // 1. Pickup on expired hold -> 409, restores 1 unit
    const pickupRes = await request(app)
      .patch(`/api/reservations/${hPickup.id}/pickup`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(pickupRes.status).toBe(409);
    expect((await Product.findById(product.id)).stock).toBe(1);

    // 2. Cancel on expired hold -> 409, restores 1 unit
    const cancelRes = await request(app)
      .patch(`/api/reservations/${hCancel.id}/cancel`)
      .set("Authorization", `Bearer ${custToken}`);
    expect(cancelRes.status).toBe(409);
    expect((await Product.findById(product.id)).stock).toBe(2);

    // 3. GET on expired hold -> 200 with status expired, restores 1 unit
    const getRes = await request(app)
      .get(`/api/reservations/${hGet.id}`)
      .set("Authorization", `Bearer ${custToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.status).toBe("expired");
    expect(getRes.body.expiredAt).toBeTruthy();
    expect((await Product.findById(product.id)).stock).toBe(3);

    // Subsequent pickup/cancel on already-expired hold stays 409 and does not change stock
    const retryPickup = await request(app)
      .patch(`/api/reservations/${hGet.id}/pickup`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(retryPickup.status).toBe(409);
    expect((await Product.findById(product.id)).stock).toBe(3);
  });

  it("Product DELETE blocks while active hold exists (409) and succeeds after expiry via read-time release (200)", async () => {
    const T = Date.UTC(2026, 11, 18, 10, 0, 0);
    setClockForTests(() => T);

    const owner = await signupAdmin("del-exp@example.com");
    const { product } = await createStoreAndProduct(owner.token, 2);
    const hold = await createCustomerHold(product.id, 1, "del-exp-cust@example.com");

    const blocked = await request(app)
      .delete(`/api/products/${product.id}`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(blocked.status).toBe(409);

    setClockForTests(() => T + THIRTY_ONE_MINUTES_MS);

    const deleted = await request(app)
      .delete(`/api/products/${product.id}`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ deleted: true, id: product.id });
    expect((await Reservation.findById(hold.id)).status).toBe("expired");
  });

  it("Sweep idempotency: concurrent sweeps release each expired reservation at most once", async () => {
    const T = Date.UTC(2026, 11, 18, 10, 0, 0);
    setClockForTests(() => T);

    const owner = await signupAdmin("sweep-race@example.com");
    const { product } = await createStoreAndProduct(owner.token, 5);
    await createCustomerHold(product.id, 2, "sweep-cust1@example.com");
    await createCustomerHold(product.id, 3, "sweep-cust2@example.com");
    expect((await Product.findById(product.id)).stock).toBe(0);

    setClockForTests(() => T + THIRTY_ONE_MINUTES_MS);

    const [c1, c2] = await Promise.all([
      runExpirySweepOnce(100),
      runExpirySweepOnce(100),
    ]);

    expect(c1 + c2).toBe(2);
    expect((await Product.findById(product.id)).stock).toBe(5);
    expect(await runExpirySweepOnce(100)).toBe(0);
  });
});
