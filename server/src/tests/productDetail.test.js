import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { connectDB } from "../config/db.js";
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

describe("Public product detail and route order", () => {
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

  afterAll(async () => {
    rateLimiters.shutdown();
    await mongoose.connection.close();
  });

  it("TC-18: GET /api/products/search returns 200 (not 400), valid ID returns 200 with embedded store and no createdBy, malformed returns 400, missing returns 404", async () => {
    const searchRes = await request(app).get("/api/products/search");
    expect(searchRes.status).toBe(200);
    expect(searchRes.body).toEqual({
      items: [],
      page: 1,
      limit: 20,
      totalItems: 0,
      totalPages: 0,
    });

    const badIdRes = await request(app).get("/api/products/not-a-valid-id");
    expect(badIdRes.status).toBe(400);
    expect(badIdRes.body.error.code).toBe("VALIDATION_ERROR");

    const missingId = new mongoose.Types.ObjectId().toString();
    const missingRes = await request(app).get(`/api/products/${missingId}`);
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe("NOT_FOUND");

    const owner = await User.create({
      name: "Owner",
      email: "detail-owner@example.com",
      passwordHash: "$2b$12$examplehashvalueexamplehashvalue12345678901234567890",
    });
    const store = await Store.create({
      createdBy: owner._id,
      name: "Detail Store",
      city: "Bengaluru",
      pinCode: "560001",
      mallName: "Phoenix Mall",
      address: "Whitefield Main Road",
      phone: "9876543210",
    });
    const product = await Product.create({
      storeId: store._id,
      name: "Classic Watch",
      brand: "Casio",
      category: "watches",
      sku: "CS-101",
      price: 3999,
      stock: 4,
      attributes: { strap: "leather" },
    });

    const detailRes = await request(app).get(`/api/products/${product.id}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body).toEqual({
      id: product.id,
      storeId: store.id,
      name: "Classic Watch",
      brand: "Casio",
      category: "watches",
      sku: "CS-101",
      price: 3999,
      stock: 4,
      attributes: { strap: "leather" },
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      store: {
        id: store.id,
        name: "Detail Store",
        city: "bengaluru",
        pinCode: "560001",
        mallName: "Phoenix Mall",
        address: "Whitefield Main Road",
        phone: "9876543210",
      },
    });
    expect(detailRes.body.createdBy).toBeUndefined();
    expect(detailRes.body.store.createdBy).toBeUndefined();
    expect(detailRes.body.tokenHash).toBeUndefined();
  });

  it("returns 200 with stock: 0 for a zero-stock product detail", async () => {
    const owner = await User.create({
      name: "Owner",
      email: "zero-stock-owner@example.com",
      passwordHash: "$2b$12$examplehashvalueexamplehashvalue12345678901234567890",
    });
    const store = await Store.create({
      createdBy: owner._id,
      name: "Zero Stock Store",
      city: "Bengaluru",
      pinCode: "560001",
      address: "MG Road",
      phone: "9876543210",
    });
    const product = await Product.create({
      storeId: store._id,
      name: "Sold Out Bag",
      brand: "Samsonite",
      category: "luggage",
      price: 9999,
      stock: 0,
      attributes: { color: "navy" },
    });

    const res = await request(app).get(`/api/products/${product.id}`);
    expect(res.status).toBe(200);
    expect(res.body.stock).toBe(0);
    expect(res.body.store.id).toBe(store.id);
  });
});
