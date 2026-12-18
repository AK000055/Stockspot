import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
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

async function signupAdmin(name, email) {
  const res = await request(app).post("/api/auth/signup").send({
    name,
    email,
    password: "StrongPassword123",
  });
  expect(res.status).toBe(201);
  return { token: res.body.token, user: res.body.user };
}

function sampleStorePayload(overrides = {}) {
  return {
    name: "Urban Stride Footwear",
    city: "Bengaluru",
    pinCode: "560001",
    mallName: "Orion Mall",
    address: "Shop 24, Brigade Gateway",
    phone: "9876543210",
    ...overrides,
  };
}

describe("Store management", () => {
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

  it("TC-13: returns only the authenticated admin's stores sorted by createdAt descending", async () => {
    const adminA = await signupAdmin("Admin A", "admin-a@example.com");
    const adminB = await signupAdmin("Admin B", "admin-b@example.com");

    const baseTime = Date.UTC(2026, 11, 18, 10, 0, 0);
    setClockForTests(() => baseTime);
    const storeA1 = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${adminA.token}`)
      .send(sampleStorePayload({ name: "Store A1" }));
    expect(storeA1.status).toBe(201);

    setClockForTests(() => baseTime + 1000);
    const storeB1 = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${adminB.token}`)
      .send(sampleStorePayload({ name: "Store B1" }));
    expect(storeB1.status).toBe(201);

    setClockForTests(() => baseTime + 2000);
    const storeA2 = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${adminA.token}`)
      .send(sampleStorePayload({ name: "Store A2" }));
    expect(storeA2.status).toBe(201);

    const listRes = await request(app)
      .get("/api/stores")
      .set("Authorization", `Bearer ${adminA.token}`);

    expect(listRes.status).toBe(200);
    expect(Array.isArray(listRes.body)).toBe(true);
    expect(listRes.body).toHaveLength(2);
    expect(listRes.body.map((s) => s.id)).toEqual([storeA2.body.id, storeA1.body.id]);
    expect(listRes.body.every((s) => s.createdBy === adminA.user.id)).toBe(true);
  });

  it("Store create: enforces JWT, rejects createdBy in body with 400, and sets createdBy from req.user.id", async () => {
    const noAuthRes = await request(app).post("/api/stores").send(sampleStorePayload());
    expect(noAuthRes.status).toBe(401);

    const admin = await signupAdmin("Admin A", "create-owner@example.com");

    const clientCreatedByRes = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${admin.token}`)
      .send(sampleStorePayload({ createdBy: admin.user.id }));
    expect(clientCreatedByRes.status).toBe(400);
    expect(clientCreatedByRes.body.error.code).toBe("VALIDATION_ERROR");

    const createRes = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${admin.token}`)
      .send(sampleStorePayload());
    expect(createRes.status).toBe(201);
    expect(createRes.body.createdBy).toBe(admin.user.id);
    expect(createRes.body.city).toBe("bengaluru");
  });

  it("Public GET /api/stores/:storeId omits createdBy, returns 400 for bad ID, and 404 for missing store", async () => {
    const badIdRes = await request(app).get("/api/stores/not-an-object-id");
    expect(badIdRes.status).toBe(400);
    expect(badIdRes.body.error.code).toBe("VALIDATION_ERROR");

    const missingId = new mongoose.Types.ObjectId().toString();
    const missingRes = await request(app).get(`/api/stores/${missingId}`);
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe("NOT_FOUND");

    const admin = await signupAdmin("Admin A", "public-store@example.com");
    const created = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${admin.token}`)
      .send(sampleStorePayload());

    const publicRes = await request(app).get(`/api/stores/${created.body.id}`);
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.id).toBe(created.body.id);
    expect(publicRes.body.name).toBe("Urban Stride Footwear");
    expect(publicRes.body.createdBy).toBeUndefined();
  });

  it("TC-12 (store): rejects cross-store PATCH and DELETE with 403 while enforcing 400 -> 404 -> 403 order", async () => {
    const adminA = await signupAdmin("Admin A", "cross-a@example.com");
    const adminB = await signupAdmin("Admin B", "cross-b@example.com");

    const storeB = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${adminB.token}`)
      .send(sampleStorePayload({ name: "B Original Store" }));
    const storeBId = storeB.body.id;

    // 400 bad body takes precedence over 403 non-owner
    const badBodyOnB = await request(app)
      .patch(`/api/stores/${storeBId}`)
      .set("Authorization", `Bearer ${adminA.token}`)
      .send({});
    expect(badBodyOnB.status).toBe(400);

    // 404 missing store takes precedence over 403
    const missingId = new mongoose.Types.ObjectId().toString();
    const missingPatch = await request(app)
      .patch(`/api/stores/${missingId}`)
      .set("Authorization", `Bearer ${adminA.token}`)
      .send({ name: "Updated" });
    expect(missingPatch.status).toBe(404);

    // 403 on valid PATCH by non-owner
    const crossPatch = await request(app)
      .patch(`/api/stores/${storeBId}`)
      .set("Authorization", `Bearer ${adminA.token}`)
      .send({ name: "Hijacked Store" });
    expect(crossPatch.status).toBe(403);
    expect(crossPatch.body.error.code).toBe("FORBIDDEN");

    // 403 on DELETE by non-owner
    const crossDelete = await request(app)
      .delete(`/api/stores/${storeBId}`)
      .set("Authorization", `Bearer ${adminA.token}`);
    expect(crossDelete.status).toBe(403);
    expect(crossDelete.body.error.code).toBe("FORBIDDEN");

    const untouched = await Store.findById(storeBId);
    expect(untouched).not.toBeNull();
    expect(untouched.name).toBe("B Original Store");
  });

  it("TC-20 (seeded): blocks store DELETE while products exist (409), succeeds after product delete, and keeps historical reservations", async () => {
    const admin = await signupAdmin("Admin A", "tc20@example.com");
    const storeRes = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${admin.token}`)
      .send(sampleStorePayload());
    const storeId = storeRes.body.id;

    const prodRes = await request(app)
      .post(`/api/stores/${storeId}/products`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({
        name: "Runner Pro",
        brand: "Nike",
        category: "shoes",
        price: 5999,
        stock: 0,
        attributes: { size: "UK 9" },
      });
    expect(prodRes.status).toBe(201);
    const productId = prodRes.body.id;

    const blockedStoreDelete = await request(app)
      .delete(`/api/stores/${storeId}`)
      .set("Authorization", `Bearer ${admin.token}`);
    expect(blockedStoreDelete.status).toBe(409);
    expect(blockedStoreDelete.body.error.code).toBe("CONFLICT");

    const seededRes = await Reservation.create({
      productId,
      storeId,
      shopperName: "Rohan Mehta",
      shopperPhone: "9123456789",
      quantity: 1,
      status: "picked_up",
      pickedUpAt: new Date(),
      tokenHash: crypto.createHash("sha256").update("seeded-picked-up").digest("hex"),
      productSnapshot: {
        name: "Runner Pro",
        brand: "Nike",
        price: 5999,
        attributes: { size: "UK 9" },
      },
    });

    const delProdRes = await request(app)
      .delete(`/api/products/${productId}`)
      .set("Authorization", `Bearer ${admin.token}`);
    expect(delProdRes.status).toBe(200);
    expect(delProdRes.body).toEqual({ deleted: true, id: productId });

    const delStoreRes = await request(app)
      .delete(`/api/stores/${storeId}`)
      .set("Authorization", `Bearer ${admin.token}`);
    expect(delStoreRes.status).toBe(200);
    expect(delStoreRes.body).toEqual({ deleted: true, id: storeId });

    const keptReservation = await Reservation.findById(seededRes._id);
    expect(keptReservation).not.toBeNull();
    expect(keptReservation.status).toBe("picked_up");
  });

  it("TC-21 (store): rejects invalid pinCode, empty PATCH body, and unknown fields with 400 VALIDATION_ERROR", async () => {
    const admin = await signupAdmin("Admin A", "tc21-store@example.com");

    const badPin = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${admin.token}`)
      .send(sampleStorePayload({ pinCode: "5600" }));
    expect(badPin.status).toBe(400);
    expect(badPin.body.error.code).toBe("VALIDATION_ERROR");

    const unknownFieldCreate = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${admin.token}`)
      .send(sampleStorePayload({ extra: true }));
    expect(unknownFieldCreate.status).toBe(400);
    expect(unknownFieldCreate.body.error.code).toBe("VALIDATION_ERROR");

    const created = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${admin.token}`)
      .send(sampleStorePayload());

    const emptyPatch = await request(app)
      .patch(`/api/stores/${created.body.id}`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({});
    expect(emptyPatch.status).toBe(400);
    expect(emptyPatch.body.error.code).toBe("VALIDATION_ERROR");
  });
});
