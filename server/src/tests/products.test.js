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

async function createTestStore(token, name = "Test Store") {
  const res = await request(app)
    .post("/api/stores")
    .set("Authorization", `Bearer ${token}`)
    .send({
      name,
      city: "Bengaluru",
      pinCode: "560001",
      address: "100 MG Road",
      phone: "9876543210",
    });
  expect(res.status).toBe(201);
  return res.body;
}

describe("Product and stock management", () => {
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

  it("TC-12 (product): rejects cross-store product create, list, PATCH, DELETE, and stock PATCH with 403 while enforcing 400 -> 404 -> 403", async () => {
    const adminA = await signupAdmin("Admin A", "prod-cross-a@example.com");
    const adminB = await signupAdmin("Admin B", "prod-cross-b@example.com");
    const storeB = await createTestStore(adminB.token, "B Store");

    const prodBRes = await request(app)
      .post(`/api/stores/${storeB.id}/products`)
      .set("Authorization", `Bearer ${adminB.token}`)
      .send({
        name: "G-Shock GA-2100",
        brand: "Casio",
        category: "watches",
        price: 8995,
        stock: 4,
        attributes: { strap: "resin" },
      });
    expect(prodBRes.status).toBe(201);
    const prodBId = prodBRes.body.id;

    // 400 bad ID/body before 404/403
    expect(
      (
        await request(app)
          .patch("/api/products/bad-id")
          .set("Authorization", `Bearer ${adminA.token}`)
          .send({ price: 500 })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .patch(`/api/products/${prodBId}/stock`)
          .set("Authorization", `Bearer ${adminA.token}`)
          .send({ delta: 0 })
      ).status
    ).toBe(400);

    // 404 missing resource before 403
    const missingId = new mongoose.Types.ObjectId().toString();
    expect(
      (
        await request(app)
          .patch(`/api/products/${missingId}/stock`)
          .set("Authorization", `Bearer ${adminA.token}`)
          .send({ delta: -1 })
      ).status
    ).toBe(404);

    // 403 cross-store attempts
    expect(
      (
        await request(app)
          .post(`/api/stores/${storeB.id}/products`)
          .set("Authorization", `Bearer ${adminA.token}`)
          .send({ name: "Hijack Shoe", brand: "Nike", category: "shoes", price: 100 })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .get(`/api/stores/${storeB.id}/products`)
          .set("Authorization", `Bearer ${adminA.token}`)
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/products/${prodBId}`)
          .set("Authorization", `Bearer ${adminA.token}`)
          .send({ price: 1 })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .delete(`/api/products/${prodBId}`)
          .set("Authorization", `Bearer ${adminA.token}`)
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/products/${prodBId}/stock`)
          .set("Authorization", `Bearer ${adminA.token}`)
          .send({ delta: -1 })
      ).status
    ).toBe(403);

    const untouched = await Product.findById(prodBId);
    expect(untouched).not.toBeNull();
    expect(untouched.price).toBe(8995);
    expect(untouched.stock).toBe(4);
  });

  it("TC-19 (product, seeded): blocks DELETE while active future reservation exists (409), succeeds after cancel (200), and supports metadata PATCH", async () => {
    const admin = await signupAdmin("Admin A", "tc19@example.com");
    const store = await createTestStore(admin.token);

    const T = Date.UTC(2026, 11, 18, 12, 0, 0);
    setClockForTests(() => T);

    const prodRes = await request(app)
      .post(`/api/stores/${store.id}/products`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({
        name: "Oxford Shirt",
        brand: "Fabindia",
        category: "clothing",
        sku: "FAB-OX-L",
        price: 2499,
        stock: 2,
        attributes: { size: "L" },
      });
    const productId = prodRes.body.id;

    // Metadata update keeps stock untouched
    const patchRes = await request(app)
      .patch(`/api/products/${productId}`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ price: 2799 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.price).toBe(2799);
    expect(patchRes.body.stock).toBe(2);

    const seeded = await Reservation.create({
      productId,
      storeId: store.id,
      shopperName: "Rohan Mehta",
      shopperPhone: "9123456789",
      quantity: 1,
      status: "active",
      tokenHash: crypto.createHash("sha256").update("active-hold-token").digest("hex"),
      productSnapshot: {
        name: "Oxford Shirt",
        brand: "Fabindia",
        price: 2499,
        attributes: { size: "L" },
      },
    });

    // Clock still at T, so expiresAt = T + 30m > now
    const blockedDelete = await request(app)
      .delete(`/api/products/${productId}`)
      .set("Authorization", `Bearer ${admin.token}`);
    expect(blockedDelete.status).toBe(409);
    expect(blockedDelete.body.error.code).toBe("CONFLICT");

    await Reservation.findByIdAndUpdate(seeded._id, {
      status: "cancelled",
      cancelledAt: new Date(T + 1000),
    });

    const deleteRes = await request(app)
      .delete(`/api/products/${productId}`)
      .set("Authorization", `Bearer ${admin.token}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({ deleted: true, id: productId });

    const historical = await Reservation.findById(seeded._id);
    expect(historical).not.toBeNull();
    expect(historical.status).toBe("cancelled");
  });

  it("TC-15: creates shoes, watches, clothing, and luggage variants plus two same-name Air Runner variants with different SKUs", async () => {
    const admin = await signupAdmin("Admin A", "tc15@example.com");
    const store = await createTestStore(admin.token);

    const variants = [
      {
        name: "Air Runner",
        brand: "Nike",
        category: "shoes",
        sku: "AR-UK8-BLK",
        price: 7999,
        stock: 3,
        attributes: { size: "UK 8", color: "black" },
      },
      {
        name: "Air Runner",
        brand: "Nike",
        category: "shoes",
        sku: "AR-UK9-WHT",
        price: 7999,
        stock: 2,
        attributes: { size: "UK 9", color: "white" },
      },
      {
        name: "G-Shock GA-2100",
        brand: "Casio",
        category: "watches",
        sku: "CS-2100",
        price: 8995,
        attributes: { strap: "resin", dial_size: "45mm" },
      },
      {
        name: "Oxford Shirt",
        brand: "Fabindia",
        category: "clothing",
        price: 2499,
        attributes: { size: "L", fit: "regular" },
      },
      {
        name: "Octolite Spinner",
        brand: "Samsonite",
        category: "luggage",
        sku: "SM-OCT-55",
        price: 14500,
        attributes: { size: "55cm", shell: "hard" },
      },
    ];

    for (const v of variants) {
      const res = await request(app)
        .post(`/api/stores/${store.id}/products`)
        .set("Authorization", `Bearer ${admin.token}`)
        .send(v);
      expect(res.status).toBe(201);
    }

    const listAll = await request(app)
      .get(`/api/stores/${store.id}/products`)
      .set("Authorization", `Bearer ${admin.token}`);
    expect(listAll.status).toBe(200);
    expect(listAll.body.totalItems).toBe(5);

    const airRunners = listAll.body.items.filter((p) => p.name === "Air Runner");
    expect(airRunners).toHaveLength(2);
    expect(airRunners.map((p) => p.sku).sort()).toEqual(["AR-UK8-BLK", "AR-UK9-WHT"]);

    const watchesOnly = await request(app)
      .get(`/api/stores/${store.id}/products?category=WATCHES`)
      .set("Authorization", `Bearer ${admin.token}`);
    expect(watchesOnly.status).toBe(200);
    expect(watchesOnly.body.totalItems).toBe(1);
    expect(watchesOnly.body.items[0].category).toBe("watches");
  });

  it("TC-22: rejects duplicate non-null sku in the same store (409) and allows same sku in another store (201)", async () => {
    const admin = await signupAdmin("Admin A", "tc22@example.com");
    const store1 = await createTestStore(admin.token, "Store 1");
    const store2 = await createTestStore(admin.token, "Store 2");

    const first = await request(app)
      .post(`/api/stores/${store1.id}/products`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ name: "Shoe A", brand: "Nike", category: "shoes", sku: "SKU-100", price: 1000 });
    expect(first.status).toBe(201);

    const dupSameStore = await request(app)
      .post(`/api/stores/${store1.id}/products`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ name: "Shoe B", brand: "Nike", category: "shoes", sku: "SKU-100", price: 1200 });
    expect(dupSameStore.status).toBe(409);
    expect(dupSameStore.body.error.code).toBe("CONFLICT");

    // Changing SKU via PATCH to existing SKU in same store also returns 409
    const otherProd = await request(app)
      .post(`/api/stores/${store1.id}/products`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ name: "Shoe C", brand: "Nike", category: "shoes", sku: "SKU-200", price: 1300 });
    expect(otherProd.status).toBe(201);

    const patchDup = await request(app)
      .patch(`/api/products/${otherProd.body.id}`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ sku: "SKU-100" });
    expect(patchDup.status).toBe(409);
    expect(patchDup.body.error.code).toBe("CONFLICT");

    const sameSkuOtherStore = await request(app)
      .post(`/api/stores/${store2.id}/products`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ name: "Shoe D", brand: "Nike", category: "shoes", sku: "SKU-100", price: 1000 });
    expect(sameSkuOtherStore.status).toBe(201);
  });

  it("TC-4: enforces stock bounds and delta validation on PATCH /api/products/:productId/stock", async () => {
    const admin = await signupAdmin("Admin A", "tc4@example.com");
    const store = await createTestStore(admin.token);

    const pLow = (
      await request(app)
        .post(`/api/stores/${store.id}/products`)
        .set("Authorization", `Bearer ${admin.token}`)
        .send({ name: "Low Stock Item", brand: "Brand", category: "shoes", price: 100, stock: 3 })
    ).body;

    const underflow = await request(app)
      .patch(`/api/products/${pLow.id}/stock`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ delta: -5 });
    expect(underflow.status).toBe(409);
    expect(underflow.body.error.code).toBe("CONFLICT");
    expect((await Product.findById(pLow.id)).stock).toBe(3);

    const pHigh = (
      await request(app)
        .post(`/api/stores/${store.id}/products`)
        .set("Authorization", `Bearer ${admin.token}`)
        .send({ name: "High Stock Item", brand: "Brand", category: "shoes", price: 100, stock: 999800 })
    ).body;

    const overflow = await request(app)
      .patch(`/api/products/${pHigh.id}/stock`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ delta: 500 });
    expect(overflow.status).toBe(409);
    expect(overflow.body.error.code).toBe("CONFLICT");
    expect((await Product.findById(pHigh.id)).stock).toBe(999800);

    const badDelta = await request(app)
      .patch(`/api/products/${pLow.id}/stock`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ delta: 1000001 });
    expect(badDelta.status).toBe(400);
    expect(badDelta.body.error.code).toBe("VALIDATION_ERROR");

    const exactZero = await request(app)
      .patch(`/api/products/${pLow.id}/stock`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ delta: -3 });
    expect(exactZero.status).toBe(200);
    expect(exactZero.body.stock).toBe(0);
  });

  it("Concurrency: two parallel PATCH stock calls with delta -1 on stock 1 yield one 200 and one 409, final stock 0", async () => {
    const admin = await signupAdmin("Admin A", "race@example.com");
    const store = await createTestStore(admin.token);

    const prod = (
      await request(app)
        .post(`/api/stores/${store.id}/products`)
        .set("Authorization", `Bearer ${admin.token}`)
        .send({ name: "Last Unit", brand: "Brand", category: "watches", price: 500, stock: 1 })
    ).body;

    const [r1, r2] = await Promise.all([
      request(app)
        .patch(`/api/products/${prod.id}/stock`)
        .set("Authorization", `Bearer ${admin.token}`)
        .send({ delta: -1 }),
      request(app)
        .patch(`/api/products/${prod.id}/stock`)
        .set("Authorization", `Bearer ${admin.token}`)
        .send({ delta: -1 }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    expect((await Product.findById(prod.id)).stock).toBe(0);
  });

  it("TC-16 (product): allows price 50000000 (201), paginates with skip=(page-1)*limit, and rejects limit=101 (400)", async () => {
    const admin = await signupAdmin("Admin A", "tc16@example.com");
    const store = await createTestStore(admin.token);

    const baseTime = Date.UTC(2026, 11, 18, 12, 0, 0);
    const createdIds = [];
    for (let i = 1; i <= 5; i++) {
      setClockForTests(() => baseTime + i * 1000);
      const res = await request(app)
        .post(`/api/stores/${store.id}/products`)
        .set("Authorization", `Bearer ${admin.token}`)
        .send({
          name: `Item ${i}`,
          brand: "Brand",
          category: "watches",
          price: i === 1 ? 50000000 : i * 1000,
          stock: 2,
        });
      expect(res.status).toBe(201);
      createdIds.push(res.body.id);
    }

    // Sorted createdAt descending -> [Item 5, Item 4, Item 3, Item 2, Item 1]
    // page=2, limit=2 -> skip 2 -> [Item 3, Item 2] (3rd and 4th items)
    const page2 = await request(app)
      .get(`/api/stores/${store.id}/products?page=2&limit=2`)
      .set("Authorization", `Bearer ${admin.token}`);
    expect(page2.status).toBe(200);
    expect(page2.body.page).toBe(2);
    expect(page2.body.limit).toBe(2);
    expect(page2.body.totalItems).toBe(5);
    expect(page2.body.totalPages).toBe(3);
    expect(page2.body.items.map((p) => p.name)).toEqual(["Item 3", "Item 2"]);

    const badLimit = await request(app)
      .get(`/api/stores/${store.id}/products?limit=101`)
      .set("Authorization", `Bearer ${admin.token}`);
    expect(badLimit.status).toBe(400);
    expect(badLimit.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("TC-21 (product): rejects price -1, stock in PATCH metadata (with details for stock), and unknown fields with 400 VALIDATION_ERROR", async () => {
    const admin = await signupAdmin("Admin A", "tc21-prod@example.com");
    const store = await createTestStore(admin.token);

    const negPrice = await request(app)
      .post(`/api/stores/${store.id}/products`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ name: "Bad Price", brand: "Nike", category: "shoes", price: -1 });
    expect(negPrice.status).toBe(400);
    expect(negPrice.body.error.code).toBe("VALIDATION_ERROR");

    const unknownField = await request(app)
      .post(`/api/stores/${store.id}/products`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ name: "Extra Field", brand: "Nike", category: "shoes", price: 100, weight: "500g" });
    expect(unknownField.status).toBe(400);
    expect(unknownField.body.error.code).toBe("VALIDATION_ERROR");

    const prod = (
      await request(app)
        .post(`/api/stores/${store.id}/products`)
        .set("Authorization", `Bearer ${admin.token}`)
        .send({ name: "Valid Item", brand: "Nike", category: "shoes", price: 100, stock: 5 })
    ).body;

    const stockInPatch = await request(app)
      .patch(`/api/products/${prod.id}`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ stock: 99 });
    expect(stockInPatch.status).toBe(400);
    expect(stockInPatch.body.error.code).toBe("VALIDATION_ERROR");
    expect(stockInPatch.body.error.details.some((d) => d.field === "stock")).toBe(true);
  });
});
