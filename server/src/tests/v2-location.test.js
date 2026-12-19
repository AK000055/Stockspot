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

function independentHaversineKm(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function seedAdmin() {
  const res = await request(app).post("/api/auth/signup").send({
    name: "Location Admin",
    email: "loc-admin@example.com",
    password: "StrongPassword123",
  });
  expect(res.status).toBe(201);
  return res.body;
}

describe("Store coordinates and geospatial distance search (TC-31 to TC-36)", () => {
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

  it("TC-31: rejects unpaired lat/lng on search and unpaired latitude/longitude on store create and update with 400", async () => {
    const searchMissingLng = await request(app)
      .get("/api/products/search")
      .query({ lat: "17.7385" });
    expect(searchMissingLng.status).toBe(400);
    expect(searchMissingLng.body.error.code).toBe("VALIDATION_ERROR");

    const searchMissingLat = await request(app)
      .get("/api/products/search")
      .query({ lng: "83.3185" });
    expect(searchMissingLat.status).toBe(400);
    expect(searchMissingLat.body.error.code).toBe("VALIDATION_ERROR");

    const { token } = await seedAdmin();
    const createSingleCoord = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Half Coord Store",
        city: "Visakhapatnam",
        pinCode: "530002",
        address: "Main Road 1",
        phone: "9848011223",
        latitude: 17.7385,
      });
    expect(createSingleCoord.status).toBe(400);
    expect(createSingleCoord.body.error.code).toBe("VALIDATION_ERROR");

    const createdOk = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Valid Coord Store",
        city: "Visakhapatnam",
        pinCode: "530002",
        address: "Main Road 2",
        phone: "9848011224",
        latitude: 17.7385,
        longitude: 83.3185,
      });
    expect(createdOk.status).toBe(201);
    expect(createdOk.body.location).toEqual({
      type: "Point",
      coordinates: [83.3185, 17.7385],
    });

    const patchSingleCoord = await request(app)
      .patch(`/api/stores/${createdOk.body.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ longitude: 83.32 });
    expect(patchSingleCoord.status).toBe(400);
    expect(patchSingleCoord.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("TC-32: rejects sort=distance and radiusKm without lat and lng with 400", async () => {
    const sortWithoutCoords = await request(app)
      .get("/api/products/search")
      .query({ sort: "distance" });
    expect(sortWithoutCoords.status).toBe(400);
    expect(sortWithoutCoords.body.error.code).toBe("VALIDATION_ERROR");

    const radiusWithoutCoords = await request(app)
      .get("/api/products/search")
      .query({ radiusKm: "10" });
    expect(radiusWithoutCoords.status).toBe(400);
    expect(radiusWithoutCoords.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("TC-33: radiusKm=25 includes store ~5 km away and excludes store ~40 km away", async () => {
    const { user } = await seedAdmin();
    const origin = { lat: 17.7385, lng: 83.3185 };

    // ~5 km north
    const nearStore = await Store.create({
      createdBy: user.id,
      name: "Near Store",
      city: "visakhapatnam",
      pinCode: "530002",
      address: "5km North Road",
      phone: "9848011223",
      location: { type: "Point", coordinates: [83.3185, 17.7835] },
    });

    // ~40 km north
    const farStore = await Store.create({
      createdBy: user.id,
      name: "Far Store",
      city: "visakhapatnam",
      pinCode: "530002",
      address: "40km North Road",
      phone: "9848011224",
      location: { type: "Point", coordinates: [83.3185, 18.0982] },
    });

    await Product.create([
      {
        storeId: nearStore._id,
        name: "Near Shoe",
        brand: "Nike",
        category: "shoes",
        price: 3000,
        stock: 2,
        attributes: {},
      },
      {
        storeId: farStore._id,
        name: "Far Shoe",
        brand: "Nike",
        category: "shoes",
        price: 2500,
        stock: 5,
        attributes: {},
      },
    ]);

    const res = await request(app).get("/api/products/search").query({
      lat: String(origin.lat),
      lng: String(origin.lng),
      radiusKm: "25",
    });

    expect(res.status).toBe(200);
    expect(res.body.totalItems).toBe(1);
    expect(res.body.items[0].name).toBe("Near Shoe");
    expect(res.body.items[0].distanceKm).toBeCloseTo(5.0, 0);
  });

  it("TC-34: orders results by distanceKm ascending matching independent haversine calculation within 0.1 km", async () => {
    const { user } = await seedAdmin();
    const origin = { lat: 17.7385, lng: 83.3185 };

    const sMid = await Store.create({
      createdBy: user.id,
      name: "Mid Store",
      city: "visakhapatnam",
      pinCode: "530002",
      address: "Mid Road",
      phone: "9848011111",
      location: { type: "Point", coordinates: [83.3485, 17.7715] },
    });
    const sFar = await Store.create({
      createdBy: user.id,
      name: "Edge Store",
      city: "visakhapatnam",
      pinCode: "530002",
      address: "Edge Road",
      phone: "9848022222",
      location: { type: "Point", coordinates: [83.3885, 17.8085] },
    });
    const sClose = await Store.create({
      createdBy: user.id,
      name: "Close Store",
      city: "visakhapatnam",
      pinCode: "530002",
      address: "Close Road",
      phone: "9848033333",
      location: { type: "Point", coordinates: [83.3265, 17.7495] },
    });

    await Product.create([
      { storeId: sMid._id, name: "Mid Item", brand: "Puma", category: "shoes", price: 1000, stock: 3, attributes: {} },
      { storeId: sFar._id, name: "Edge Item", brand: "Puma", category: "shoes", price: 500, stock: 3, attributes: {} },
      { storeId: sClose._id, name: "Close Item", brand: "Puma", category: "shoes", price: 2000, stock: 3, attributes: {} },
    ]);

    const res = await request(app).get("/api/products/search").query({
      lat: String(origin.lat),
      lng: String(origin.lng),
      radiusKm: "25",
      sort: "distance",
    });

    expect(res.status).toBe(200);
    expect(res.body.items.map((i) => i.name)).toEqual(["Close Item", "Mid Item", "Edge Item"]);

    const storeCoordById = {
      [sClose.id]: [17.7495, 83.3265],
      [sMid.id]: [17.7715, 83.3485],
      [sFar.id]: [17.8085, 83.3885],
    };

    for (let idx = 0; idx < res.body.items.length; idx += 1) {
      const item = res.body.items[idx];
      const [sLat, sLng] = storeCoordById[item.storeId];
      const expectedDist = independentHaversineKm(origin.lat, origin.lng, sLat, sLng);
      expect(Math.abs(item.distanceKm - expectedDist)).toBeLessThanOrEqual(0.1);
      if (idx > 0) {
        expect(item.distanceKm).toBeGreaterThanOrEqual(res.body.items[idx - 1].distanceKm);
      }
    }
  });

  it("TC-35: excludes stores without location when coordinates are sent", async () => {
    const { user } = await seedAdmin();

    const withLocation = await Store.create({
      createdBy: user.id,
      name: "Located Store",
      city: "visakhapatnam",
      pinCode: "530002",
      address: "Located Road",
      phone: "9848011223",
      location: { type: "Point", coordinates: [83.3285, 17.7485] },
    });

    const withoutLocation = await Store.create({
      createdBy: user.id,
      name: "Unlocated Store",
      city: "visakhapatnam",
      pinCode: "530002",
      address: "Unlocated Road",
      phone: "9848011224",
    });

    await Product.create([
      { storeId: withLocation._id, name: "Located Watch", brand: "Casio", category: "watches", price: 4500, stock: 2, attributes: {} },
      { storeId: withoutLocation._id, name: "Unlocated Watch", brand: "Casio", category: "watches", price: 4000, stock: 4, attributes: {} },
    ]);

    const res = await request(app).get("/api/products/search").query({
      city: "visakhapatnam",
      lat: "17.7385",
      lng: "83.3185",
      radiusKm: "25",
    });

    expect(res.status).toBe(200);
    expect(res.body.totalItems).toBe(1);
    expect(res.body.items[0].name).toBe("Located Watch");
  });

  it("TC-36: returns distanceKm rounded to one decimal place and includes store.verificationStatus", async () => {
    const { user } = await seedAdmin();
    // ~4.4 km northeast so tenth digit is non-zero
    const store = await Store.create({
      createdBy: user.id,
      name: "Decimal Store",
      city: "visakhapatnam",
      pinCode: "530002",
      address: "Decimal Road",
      phone: "9848011223",
      verificationStatus: "verified",
      location: { type: "Point", coordinates: [83.3385, 17.7725] },
    });

    await Product.create({
      storeId: store._id,
      name: "Decimal Backpack",
      brand: "Samsonite",
      category: "luggage",
      price: 8999,
      stock: 3,
      attributes: { size: "cabin" },
    });

    const res = await request(app).get("/api/products/search").query({
      lat: "17.7385",
      lng: "83.3185",
    });

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    const item = res.body.items[0];
    expect(typeof item.distanceKm).toBe("number");
    expect(String(item.distanceKm)).toMatch(/^\d+\.\d$/);
    expect(item.store.verificationStatus).toBe("verified");
  });
});
