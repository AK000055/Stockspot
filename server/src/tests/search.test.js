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

async function seedOwner(email = "owner@example.com") {
  return User.create({
    name: "Store Owner",
    email,
    passwordHash: "$2b$12$examplehashvalueexamplehashvalue12345678901234567890",
    role: "store_admin",
  });
}

async function seedStore(ownerId, overrides = {}) {
  return Store.create({
    createdBy: ownerId,
    name: "Default Store",
    city: "Bengaluru",
    pinCode: "560001",
    mallName: "Orion Mall",
    address: "Shop 12, Brigade Gateway",
    phone: "9876543210",
    ...overrides,
  });
}

describe("Public product search", () => {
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

  it("TC-15 (search): filters by category and attr.strap=resin, and returns both same-name Air Runner variants on q=Air Runner", async () => {
    const owner = await seedOwner();
    const store = await seedStore(owner._id);

    await Product.create([
      {
        storeId: store._id,
        name: "G-Shock GA-2100",
        brand: "Casio",
        category: "watches",
        sku: "W-RESIN",
        price: 8995,
        stock: 2,
        attributes: { strap: "resin", color: "olive" },
      },
      {
        storeId: store._id,
        name: "Edifice Metal",
        brand: "Casio",
        category: "watches",
        sku: "W-STEEL",
        price: 12995,
        stock: 2,
        attributes: { strap: "steel", color: "silver" },
      },
      {
        storeId: store._id,
        name: "Air Runner",
        brand: "Nike",
        category: "shoes",
        sku: "AR-8",
        price: 7999,
        stock: 3,
        attributes: { size: "UK 8" },
      },
      {
        storeId: store._id,
        name: "Air Runner",
        brand: "Nike",
        category: "shoes",
        sku: "AR-9",
        price: 8199,
        stock: 1,
        attributes: { size: "UK 9" },
      },
    ]);

    const watchRes = await request(app)
      .get("/api/products/search")
      .query({ category: "watches", "attr.strap": "resin" });
    expect(watchRes.status).toBe(200);
    expect(watchRes.body.totalItems).toBe(1);
    expect(watchRes.body.items[0].name).toBe("G-Shock GA-2100");
    expect(watchRes.body.items[0].attributes.strap).toBe("resin");

    const qRes = await request(app)
      .get("/api/products/search")
      .query({ q: "Air Runner" });
    expect(qRes.status).toBe(200);
    expect(qRes.body.totalItems).toBe(2);
    expect(qRes.body.items.map((i) => i.sku).sort()).toEqual(["AR-8", "AR-9"]);
  });

  it("TC-16 (search): filters by city and pinCode across multiple stores, paginates page=2&limit=2, and rejects limit=101", async () => {
    const owner = await seedOwner();
    const blrStore1 = await seedStore(owner._id, {
      name: "BLR North",
      city: "Bengaluru",
      pinCode: "560001",
    });
    const blrStore2 = await seedStore(owner._id, {
      name: "BLR Central",
      city: "Bengaluru",
      pinCode: "560001",
    });
    const mumStore = await seedStore(owner._id, {
      name: "Mumbai Store",
      city: "Mumbai",
      pinCode: "400001",
    });

    await Product.create([
      { storeId: blrStore1._id, name: "Item 100", brand: "A", category: "shoes", price: 100, stock: 2 },
      { storeId: blrStore2._id, name: "Item 200", brand: "A", category: "shoes", price: 200, stock: 2 },
      { storeId: blrStore1._id, name: "Item 300", brand: "A", category: "shoes", price: 300, stock: 2 },
      { storeId: blrStore2._id, name: "Item 400", brand: "A", category: "shoes", price: 400, stock: 2 },
      { storeId: blrStore1._id, name: "Item 500", brand: "A", category: "shoes", price: 500, stock: 2 },
      { storeId: mumStore._id, name: "Mumbai Item", brand: "A", category: "shoes", price: 150, stock: 2 },
    ]);

    const allBlr = await request(app)
      .get("/api/products/search")
      .query({ city: "BENGALURU", pinCode: "560001" });
    expect(allBlr.status).toBe(200);
    expect(allBlr.body.totalItems).toBe(5);
    expect(allBlr.body.items.every((i) => i.store.city === "bengaluru")).toBe(true);
    expect(new Set(allBlr.body.items.map((i) => i.store.name))).toEqual(
      new Set(["BLR North", "BLR Central"])
    );

    const page2 = await request(app)
      .get("/api/products/search")
      .query({ city: "bengaluru", pinCode: "560001", page: "2", limit: "2" });
    expect(page2.status).toBe(200);
    expect(page2.body.page).toBe(2);
    expect(page2.body.limit).toBe(2);
    expect(page2.body.totalItems).toBe(5);
    expect(page2.body.totalPages).toBe(3);
    expect(page2.body.items.map((i) => i.name)).toEqual(["Item 300", "Item 400"]);

    const badLimit = await request(app)
      .get("/api/products/search")
      .query({ limit: "101" });
    expect(badLimit.status).toBe(400);
    expect(badLimit.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("excludes zero-stock products by default and includes them with inStockOnly=false", async () => {
    const owner = await seedOwner();
    const store = await seedStore(owner._id);

    await Product.create([
      { storeId: store._id, name: "In Stock", brand: "Brand", category: "shoes", price: 100, stock: 2 },
      { storeId: store._id, name: "Out Of Stock", brand: "Brand", category: "shoes", price: 100, stock: 0 },
    ]);

    const defaultRes = await request(app).get("/api/products/search");
    expect(defaultRes.status).toBe(200);
    expect(defaultRes.body.totalItems).toBe(1);
    expect(defaultRes.body.items[0].name).toBe("In Stock");

    const allRes = await request(app)
      .get("/api/products/search")
      .query({ inStockOnly: "false" });
    expect(allRes.status).toBe(200);
    expect(allRes.body.totalItems).toBe(2);
  });

  it("combines AND filters, handles empty store matches, rejects minPrice > maxPrice, handles sorting with _id tie-breaker, and handles pages beyond totalPages", async () => {
    const owner = await seedOwner();
    const storeBlr = await seedStore(owner._id, { city: "Bengaluru", pinCode: "560001" });
    const storeDel = await seedStore(owner._id, { city: "Delhi", pinCode: "110001" });

    const baseTime = Date.UTC(2026, 11, 18, 12, 0, 0);
    setClockForTests(() => baseTime);
    const p1 = await Product.create({
      storeId: storeBlr._id,
      name: "Alpha Shoe",
      brand: "Nike",
      category: "shoes",
      price: 2000,
      stock: 1,
    });

    setClockForTests(() => baseTime + 1000);
    const p2 = await Product.create({
      storeId: storeBlr._id,
      name: "Beta Shoe",
      brand: "Nike",
      category: "shoes",
      price: 2000,
      stock: 5,
    });

    setClockForTests(() => baseTime + 2000);
    const p3 = await Product.create({
      storeId: storeBlr._id,
      name: "Gamma Shoe",
      brand: "Nike",
      category: "shoes",
      price: 4000,
      stock: 3,
    });

    await Product.create({
      storeId: storeDel._id,
      name: "Delhi Shoe",
      brand: "Nike",
      category: "shoes",
      price: 1500,
      stock: 10,
    });

    const combined = await request(app)
      .get("/api/products/search")
      .query({ category: "shoes", brand: "nike", maxPrice: "2500", city: "Bengaluru" });
    expect(combined.status).toBe(200);
    expect(combined.body.totalItems).toBe(2);
    // Equal price (2000) tie-broken by _id ascending
    const expectedTieIds = [p1.id, p2.id].sort();
    expect(combined.body.items.map((i) => i.id)).toEqual(expectedTieIds);

    const noLocation = await request(app)
      .get("/api/products/search")
      .query({ city: "nonexistentcity" });
    expect(noLocation.status).toBe(200);
    expect(noLocation.body).toEqual({
      items: [],
      page: 1,
      limit: 20,
      totalItems: 0,
      totalPages: 0,
    });

    const badPriceRange = await request(app)
      .get("/api/products/search")
      .query({ minPrice: "5000", maxPrice: "1000" });
    expect(badPriceRange.status).toBe(400);
    expect(badPriceRange.body.error.code).toBe("VALIDATION_ERROR");

    const priceDesc = await request(app)
      .get("/api/products/search")
      .query({ city: "Bengaluru", sort: "price_desc" });
    expect(priceDesc.status).toBe(200);
    expect(priceDesc.body.items.map((i) => i.id)).toEqual([p3.id, ...expectedTieIds]);

    const stockDesc = await request(app)
      .get("/api/products/search")
      .query({ city: "Bengaluru", sort: "stock_desc" });
    expect(stockDesc.status).toBe(200);
    expect(stockDesc.body.items.map((i) => i.id)).toEqual([p2.id, p3.id, p1.id]);

    const newest = await request(app)
      .get("/api/products/search")
      .query({ city: "Bengaluru", sort: "newest" });
    expect(newest.status).toBe(200);
    expect(newest.body.items.map((i) => i.id)).toEqual([p3.id, p2.id, p1.id]);

    const beyondPage = await request(app)
      .get("/api/products/search")
      .query({ city: "Bengaluru", page: "5", limit: "2" });
    expect(beyondPage.status).toBe(200);
    expect(beyondPage.body.items).toEqual([]);
    expect(beyondPage.body.totalItems).toBe(3);
    expect(beyondPage.body.totalPages).toBe(2);
  });

  it("TC-17: escapes regex characters safely and rejects invalid attribute keys, lengths, duplicates, and unknown params", async () => {
    const owner = await seedOwner();
    const storeLiteral = await seedStore(owner._id, {
      name: "Literal Store",
      mallName: "Mall.* Central",
    });
    const storePlain = await seedStore(owner._id, {
      name: "Plain Store",
      mallName: "Mall Plaza",
    });

    await Product.create([
      {
        storeId: storeLiteral._id,
        name: "Nike (Air)+[1]* Special",
        brand: "Nike",
        category: "shoes",
        price: 5000,
        stock: 2,
        attributes: { color: "black+white" },
      },
      {
        storeId: storePlain._id,
        name: "Nike Air111",
        brand: "Nike",
        category: "shoes",
        price: 5000,
        stock: 2,
        attributes: { color: "blackkwhite" },
      },
    ]);

    const qLiteral = await request(app)
      .get("/api/products/search")
      .query({ q: "Nike (Air)+[1]*" });
    expect(qLiteral.status).toBe(200);
    expect(qLiteral.body.totalItems).toBe(1);
    expect(qLiteral.body.items[0].name).toBe("Nike (Air)+[1]* Special");

    const mallLiteral = await request(app)
      .get("/api/products/search")
      .query({ mallName: "Mall.*" });
    expect(mallLiteral.status).toBe(200);
    expect(mallLiteral.body.totalItems).toBe(1);
    expect(mallLiteral.body.items[0].store.mallName).toBe("Mall.* Central");

    const attrLiteral = await request(app)
      .get("/api/products/search")
      .query({ "attr.color": "black+white" });
    expect(attrLiteral.status).toBe(200);
    expect(attrLiteral.body.totalItems).toBe(1);
    expect(attrLiteral.body.items[0].attributes.color).toBe("black+white");

    // Verify embedded store shape and absence of createdBy
    const item = attrLiteral.body.items[0];
    expect(item.store).toEqual({
      id: storeLiteral.id,
      name: "Literal Store",
      city: "bengaluru",
      pinCode: "560001",
      mallName: "Mall.* Central",
      address: "Shop 12, Brigade Gateway",
      phone: "9876543210",
    });
    expect(item.store.createdBy).toBeUndefined();
    expect(item.createdBy).toBeUndefined();

    // Invalid cases (all 400 VALIDATION_ERROR)
    expect((await request(app).get("/api/products/search").query({ "attr.bad$key": "1" })).status).toBe(400);
    expect((await request(app).get("/api/products/search").query({ q: "a".repeat(101) })).status).toBe(400);

    const elevenAttrs = Object.fromEntries(
      Array.from({ length: 11 }, (_, i) => [`attr.k${i}`, "v"])
    );
    expect((await request(app).get("/api/products/search").query(elevenAttrs)).status).toBe(400);

    expect((await request(app).get("/api/products/search?q=one&q=two")).status).toBe(400);
    expect((await request(app).get("/api/products/search").query({ qq: "shoes" })).status).toBe(400);
  });
});
