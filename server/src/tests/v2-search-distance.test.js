import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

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

async function signupOwner(email = "dist-owner@example.com") {
  const res = await request(app).post("/api/auth/signup").send({
    name: "Distance Owner",
    email,
    password: "StrongPassword123",
  });
  expect(res.status).toBe(201);
  return res.body;
}

describe("Store protected fields and 5000-product distance cap (TC-44, TC-45)", () => {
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
    await rateLimiters.resetAll();
    await Promise.all([
      Reservation.deleteMany({}),
      Product.deleteMany({}),
      Store.deleteMany({}),
      User.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    rateLimiters.shutdown();
    await mongoose.connection.close();
  });

  it("TC-44: rejects client-supplied verificationStatus, verifiedBy, verifiedAt, verificationRequestedAt, rejectionReason, and raw location object with 400", async () => {
    const { token, user } = await signupOwner("tc44@example.com");

    const basePayload = {
      name: "Protected Fields Store",
      city: "Visakhapatnam",
      pinCode: "530002",
      address: "10 Beach Road",
      phone: "9848011223",
    };

    const forbiddenPayloads = [
      { verificationStatus: "verified" },
      { verifiedBy: user.id },
      { verifiedAt: new Date().toISOString() },
      { verificationRequestedAt: new Date().toISOString() },
      { rejectionReason: "spoof" },
      { location: { type: "Point", coordinates: [83.3185, 17.7385] } },
    ];

    for (const extra of forbiddenPayloads) {
      const createRes = await request(app)
        .post("/api/stores")
        .set("Authorization", `Bearer ${token}`)
        .send({ ...basePayload, ...extra });
      expect(createRes.status).toBe(400);
      expect(createRes.body.error.code).toBe("VALIDATION_ERROR");
    }

    const validCreate = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${token}`)
      .send(basePayload);
    expect(validCreate.status).toBe(201);

    for (const extra of forbiddenPayloads) {
      const patchRes = await request(app)
        .patch(`/api/stores/${validCreate.body.id}`)
        .set("Authorization", `Bearer ${token}`)
        .send(extra);
      expect(patchRes.status).toBe(400);
      expect(patchRes.body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("TC-45: returns 400 VALIDATION_ERROR when more than 5000 matching products are queried with sort=distance", async () => {
    const { user } = await signupOwner("tc45@example.com");
    const store = await Store.create({
      createdBy: user.id,
      name: "Bulk Catalog Store",
      city: "visakhapatnam",
      pinCode: "530002",
      address: "100 Harbor Road",
      phone: "9848011223",
      location: { type: "Point", coordinates: [83.3185, 17.7385] },
    });

    const products = Array.from({ length: 5001 }, (_, i) => ({
      storeId: store._id,
      name: `Bulk Item ${i}`,
      brand: i === 0 ? "UniqueBrand" : "CommonBrand",
      category: "shoes",
      sku: null,
      price: 1000,
      stock: 5,
      attributes: {},
    }));
    await Product.insertMany(products, { ordered: false });

    const blockedRes = await request(app).get("/api/products/search").query({
      lat: "17.7385",
      lng: "83.3185",
      radiusKm: "25",
      sort: "distance",
    });
    expect(blockedRes.status).toBe(400);
    expect(blockedRes.body.error.code).toBe("VALIDATION_ERROR");
    expect(blockedRes.body.error.message).toMatch(/Narrow your filters or radiusKm/i);

    // Narrowing with brand filter or using non-distance sort still succeeds
    const narrowedRes = await request(app).get("/api/products/search").query({
      lat: "17.7385",
      lng: "83.3185",
      radiusKm: "25",
      sort: "distance",
      brand: "UniqueBrand",
    });
    expect(narrowedRes.status).toBe(200);
    expect(narrowedRes.body.totalItems).toBe(1);

    const dbSortRes = await request(app).get("/api/products/search").query({
      lat: "17.7385",
      lng: "83.3185",
      radiusKm: "25",
      sort: "price_asc",
    });
    expect(dbSortRes.status).toBe(200);
    expect(dbSortRes.body.totalItems).toBe(5001);
  });
});
