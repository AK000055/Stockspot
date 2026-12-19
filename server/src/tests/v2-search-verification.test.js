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

const FORBIDDEN_STORE_KEYS = ["createdBy", "verifiedBy", "rejectionReason", "location", "gstin"];
const ALLOWED_STORE_KEYS = [
  "id",
  "name",
  "city",
  "pinCode",
  "mallName",
  "address",
  "phone",
  "verificationStatus",
];

describe("Search always returns store.verificationStatus with and without coordinates", () => {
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

  it("returns exact seeded verificationStatus on every item with and without coordinates and omits sensitive store fields", async () => {
    const owner = await User.create({
      name: "Search Verify Owner",
      email: "sv-owner@example.com",
      passwordHash: "$2b$12$examplehashvalueexamplehashvalue12345678901234567890",
      role: "store_admin",
    });

    const reviewer = await User.create({
      name: "Search Verify Reviewer",
      email: "sv-reviewer@example.com",
      passwordHash: "$2b$12$examplehashvalueexamplehashvalue12345678901234567890",
      role: "platform_reviewer",
    });

    const now = new Date();
    const [verifiedStore, pendingStore, unverifiedStore] = await Promise.all([
      Store.create({
        createdBy: owner._id,
        name: "Verified Vizag Store",
        city: "visakhapatnam",
        pinCode: "530002",
        address: "10 Beach Road",
        phone: "9848011111",
        location: { type: "Point", coordinates: [83.3185, 17.7385] },
        gstin: "37ABCDE1234F1Z1",
        verificationStatus: "verified",
        verificationRequestedAt: now,
        verifiedAt: now,
        verifiedBy: reviewer._id,
      }),
      Store.create({
        createdBy: owner._id,
        name: "Pending Vizag Store",
        city: "visakhapatnam",
        pinCode: "530002",
        address: "20 Beach Road",
        phone: "9848022222",
        location: { type: "Point", coordinates: [83.3195, 17.7395] },
        gstin: "37ABCDE1234F1Z2",
        verificationStatus: "pending",
        verificationRequestedAt: now,
      }),
      Store.create({
        createdBy: owner._id,
        name: "Unverified Vizag Store",
        city: "visakhapatnam",
        pinCode: "530002",
        address: "30 Beach Road",
        phone: "9848033333",
        location: { type: "Point", coordinates: [83.3205, 17.7405] },
        verificationStatus: "unverified",
        rejectionReason: "Previous note",
      }),
    ]);

    await Promise.all([
      Product.create({
        storeId: verifiedStore._id,
        name: "Status Runner V",
        brand: "Nike",
        category: "shoes",
        price: 5000,
        stock: 4,
      }),
      Product.create({
        storeId: pendingStore._id,
        name: "Status Runner P",
        brand: "Nike",
        category: "shoes",
        price: 5100,
        stock: 4,
      }),
      Product.create({
        storeId: unverifiedStore._id,
        name: "Status Runner U",
        brand: "Nike",
        category: "shoes",
        price: 5200,
        stock: 4,
      }),
    ]);

    const expectedByStoreId = new Map([
      [String(verifiedStore._id), "verified"],
      [String(pendingStore._id), "pending"],
      [String(unverifiedStore._id), "unverified"],
    ]);

    const noCoordsRes = await request(app)
      .get("/api/products/search")
      .query({ city: "visakhapatnam", pinCode: "530002" });
    expect(noCoordsRes.status).toBe(200);
    expect(noCoordsRes.body.items).toHaveLength(3);

    const withCoordsRes = await request(app)
      .get("/api/products/search")
      .query({ lat: "17.7385", lng: "83.3185", radiusKm: "10" });
    expect(withCoordsRes.status).toBe(200);
    expect(withCoordsRes.body.items).toHaveLength(3);

    for (const res of [noCoordsRes, withCoordsRes]) {
      for (const item of res.body.items) {
        expect(item.store.verificationStatus).toBe(expectedByStoreId.get(item.store.id));
        expect(Object.keys(item.store).sort()).toEqual([...ALLOWED_STORE_KEYS].sort());
        for (const forbidden of FORBIDDEN_STORE_KEYS) {
          expect(Object.hasOwn(item.store, forbidden)).toBe(false);
        }
      }
    }
  });
});
