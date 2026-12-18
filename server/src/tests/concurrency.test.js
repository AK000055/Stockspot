import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { connectDB } from "../config/db.js";
import { resetClockForTests, setClockForTests } from "../config/clock.js";
import User from "../models/User.js";
import Store from "../models/Store.js";
import Product from "../models/Product.js";
import Reservation from "../models/Reservation.js";
import { createApp } from "../app.js";
import { createAuthRateLimiters } from "../middleware/rateLimit.js";
import { runExpirySweepOnce } from "../jobs/expirySweep.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, "../../../.env");
if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath, quiet: true });
}

function getValidatedTestMongoUri() {
  const uri = typeof process.env.TEST_MONGODB_URI === "string" ? process.env.TEST_MONGODB_URI.trim() : "";
  if (!uri) {
    console.error("TEST_MONGODB_URI is required to run tests.");
    process.exit(1);
  }
  const dbName = new URL(uri).pathname.replace(/^\//, "");
  if (!dbName.endsWith("_test")) {
    console.error(`Refusing to run tests: database "${dbName}" must end in "_test".`);
    process.exit(1);
  }
  return uri;
}

const TEST_MONGODB_URI = getValidatedTestMongoUri();
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.trim().length < 32) {
  console.error("JWT_SECRET must be set to at least 32 characters for tests.");
  process.exit(1);
}

const rateLimiters = createAuthRateLimiters();
const app = createApp({ rateLimiters });
const THIRTY_ONE_MINUTES_MS = 31 * 60 * 1000;

async function signupAdmin(email) {
  const res = await request(app).post("/api/auth/signup").send({
    name: "Concurrency Owner",
    email,
    password: "StrongPassword123",
  });
  expect(res.status).toBe(201);
  return { token: res.body.token, user: res.body.user };
}

async function createStoreAndProduct(token, stock = 3) {
  const storeRes = await request(app)
    .post("/api/stores")
    .set("Authorization", `Bearer ${token}`)
    .send({
      name: "Race Store",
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
      name: "Race Watch",
      brand: "Casio",
      category: "watches",
      price: 8995,
      stock,
      attributes: { strap: "resin" },
    });
  expect(prodRes.status).toBe(201);

  return { store: storeRes.body, product: prodRes.body };
}

describe("Concurrency invariants", () => {
  beforeAll(async () => {
    await connectDB(TEST_MONGODB_URI);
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

  it("Product DELETE and POST /api/reservations racing never leave an active reservation referencing a deleted product", async () => {
    const owner = await signupAdmin("del-vs-res@example.com");
    let deleteWonCount = 0;
    let reservationWonCount = 0;

    for (let i = 0; i < 5; i++) {
      const { product } = await createStoreAndProduct(owner.token, 2);

      const [delRes, reserveRes] = await Promise.all([
        request(app)
          .delete(`/api/products/${product.id}`)
          .set("Authorization", `Bearer ${owner.token}`),
        request(app).post("/api/reservations").send({
          productId: product.id,
          shopperName: "Rohan Mehta",
          shopperPhone: "9123456789",
          quantity: 1,
        }),
      ]);

      const dbProduct = await Product.findById(product.id).lean();
      const reservations = await Reservation.find({ productId: product.id }).lean();

      // Invariant: no active reservation may point at a deleted product
      for (const r of reservations) {
        if (r.status === "active") {
          const resolvedProd = await Product.findById(r.productId).lean();
          expect(resolvedProd).not.toBeNull();
        }
      }

      if (delRes.status === 200) {
        deleteWonCount += 1;
        expect([404, 409]).toContain(reserveRes.status);
        expect(dbProduct).toBeNull();
        expect(reservations.every((r) => r.status !== "active")).toBe(true);
      } else {
        reservationWonCount += 1;
        expect(delRes.status).toBe(409);
        expect(reserveRes.status).toBe(201);
        expect(dbProduct).not.toBeNull();
        const created = reservations.find((r) => String(r._id) === reserveRes.body.id);
        expect(created).toBeDefined();
        expect(created.status).toBe("active");
      }
    }

    expect(deleteWonCount + reservationWonCount).toBe(5);
    console.log(
      `RACE_OUTCOMES_5_RUNS: deleteWon=${deleteWonCount}, reservationWon=${reservationWonCount}`
    );
  });

  it("Expire and cancel running concurrently on the same reservation restore stock exactly once", async () => {
    const T = Date.UTC(2026, 11, 18, 10, 0, 0);
    setClockForTests(() => T);

    const owner = await signupAdmin("exp-vs-cancel@example.com");
    const { product } = await createStoreAndProduct(owner.token, 4);

    const reserveRes = await request(app).post("/api/reservations").send({
      productId: product.id,
      shopperName: "Rohan Mehta",
      shopperPhone: "9123456789",
      quantity: 3,
    });
    expect(reserveRes.status).toBe(201);
    expect((await Product.findById(product.id)).stock).toBe(1);

    setClockForTests(() => T + THIRTY_ONE_MINUTES_MS);

    const [sweepReleased, cancelRes] = await Promise.all([
      runExpirySweepOnce(100),
      request(app)
        .patch(`/api/reservations/${reserveRes.body.id}/cancel`)
        .set("X-Reservation-Token", reserveRes.body.reservationToken),
    ]);

    expect(cancelRes.status).toBe(409);
    expect([0, 1]).toContain(sweepReleased);
    expect((await Product.findById(product.id)).stock).toBe(4);
    expect((await Reservation.findById(reserveRes.body.id)).status).toBe("expired");
  });

  it("delete-first: reservation after committed delete is rejected and leaves no active hold", async () => {
    const owner = await signupAdmin("delete-first@example.com");
    const { product } = await createStoreAndProduct(owner.token, 2);

    const delRes = await request(app)
      .delete(`/api/products/${product.id}`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body).toEqual({ deleted: true, id: product.id });
    expect(await Product.findById(product.id)).toBeNull();

    const reserveRes = await request(app).post("/api/reservations").send({
      productId: product.id,
      shopperName: "Rohan Mehta",
      shopperPhone: "9123456789",
      quantity: 1,
    });
    expect(reserveRes.status).toBe(404);
    expect(reserveRes.body.error.code).toBe("NOT_FOUND");

    expect(await Product.countDocuments({ _id: product.id })).toBe(0);
    expect(
      await Reservation.countDocuments({ productId: product.id, status: "active" })
    ).toBe(0);
    expect(await Reservation.countDocuments({ productId: product.id })).toBe(0);
  });

  it("active hold blocks delete until cancelled, then delete succeeds with no orphaned active holds", async () => {
    const owner = await signupAdmin("hold-blocks-delete@example.com");
    const { product } = await createStoreAndProduct(owner.token, 2);

    const reserveRes = await request(app).post("/api/reservations").send({
      productId: product.id,
      shopperName: "Rohan Mehta",
      shopperPhone: "9123456789",
      quantity: 1,
    });
    expect(reserveRes.status).toBe(201);
    expect((await Product.findById(product.id)).stock).toBe(1);

    const blockedDel = await request(app)
      .delete(`/api/products/${product.id}`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(blockedDel.status).toBe(409);
    expect(blockedDel.body.error.code).toBe("CONFLICT");

    // Proof of no side effects on rejected delete
    const prodAfterBlockedDel = await Product.findById(product.id);
    expect(prodAfterBlockedDel).not.toBeNull();
    expect(prodAfterBlockedDel.stock).toBe(1);
    expect((await Reservation.findById(reserveRes.body.id)).status).toBe("active");

    const cancelRes = await request(app)
      .patch(`/api/reservations/${reserveRes.body.id}/cancel`)
      .set("X-Reservation-Token", reserveRes.body.reservationToken);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.status).toBe("cancelled");
    expect((await Product.findById(product.id)).stock).toBe(2);

    const okDel = await request(app)
      .delete(`/api/products/${product.id}`)
      .set("Authorization", `Bearer ${owner.token}`);
    expect(okDel.status).toBe(200);
    expect(okDel.body).toEqual({ deleted: true, id: product.id });
    expect(await Product.findById(product.id)).toBeNull();
    expect(
      await Reservation.countDocuments({ productId: product.id, status: "active" })
    ).toBe(0);
  });
});
