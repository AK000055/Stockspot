import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import User from "../models/User.js";
import Store from "../models/Store.js";
import Product from "../models/Product.js";
import Reservation from "../models/Reservation.js";
import { createApp } from "../app.js";
import { createAuthRateLimiters } from "../middleware/rateLimit.js";
import { hashPassword } from "../services/authService.js";
import { assertTestJwtSecret, connectTestDB, getValidatedTestMongoUri } from "./testEnv.js";

const TEST_MONGODB_URI = getValidatedTestMongoUri();
assertTestJwtSecret();

const rateLimiters = createAuthRateLimiters();
const app = createApp({ rateLimiters });

async function signupStoreAdmin(name, email) {
  const res = await request(app).post("/api/auth/signup").send({
    name,
    email,
    password: "StrongPassword123",
  });
  expect(res.status).toBe(201);
  return res.body;
}

async function seedAndLoginReviewer(email = "reviewer@stockspot.local") {
  const password = "ReviewerPassword123";
  const passwordHash = await hashPassword(password);
  const reviewer = await User.create({
    name: "Reviewer",
    email,
    passwordHash,
    role: "platform_reviewer",
  });

  const loginRes = await request(app).post("/api/auth/login").send({
    email,
    password,
  });
  expect(loginRes.status).toBe(200);
  expect(loginRes.body.user.role).toBe("platform_reviewer");
  return { token: loginRes.body.token, user: reviewer };
}

async function createOwnerStore(token, overrides = {}) {
  const res = await request(app)
    .post("/api/stores")
    .set("Authorization", `Bearer ${token}`)
    .send({
      name: "Verify Target Store",
      city: "Visakhapatnam",
      pinCode: "530002",
      address: "10 Beach Road",
      phone: "9848011223",
      latitude: 17.7385,
      longitude: 83.3185,
      ...overrides,
    });
  expect(res.status).toBe(201);
  return res.body;
}

describe("Store verification workflow and store-cap rules (TC-37 to TC-43)", () => {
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

  it("TC-37: returns 400 VALIDATION_ERROR when more than 500 stores match a coordinate search", async () => {
    const { user } = await signupStoreAdmin("Many Stores Admin", "many-stores@example.com");
    const docs = Array.from({ length: 501 }, (_, i) => ({
      createdBy: user.id,
      name: `Store ${i}`,
      city: "visakhapatnam",
      pinCode: "530002",
      address: `Street ${i}, Vizag`,
      phone: "9848011223",
      location: { type: "Point", coordinates: [83.3185, 17.7385] },
    }));
    await Store.insertMany(docs);

    const res = await request(app).get("/api/products/search").query({
      lat: "17.7385",
      lng: "83.3185",
      radiusKm: "25",
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.message).toMatch(/Reduce radiusKm/i);
  });

  it("TC-38: owning store_admin requests verification (200) and sets status to pending", async () => {
    const { token } = await signupStoreAdmin("Owner A", "tc38@example.com");
    const store = await createOwnerStore(token);
    expect(store.verificationStatus).toBe("unverified");

    const badDecl = await request(app)
      .post(`/api/stores/${store.id}/verification-request`)
      .set("Authorization", `Bearer ${token}`)
      .send({ declaration: false });
    expect(badDecl.status).toBe(400);

    const badGstin = await request(app)
      .post(`/api/stores/${store.id}/verification-request`)
      .set("Authorization", `Bearer ${token}`)
      .send({ gstin: "INVALID", declaration: true });
    expect(badGstin.status).toBe(400);

    const reqRes = await request(app)
      .post(`/api/stores/${store.id}/verification-request`)
      .set("Authorization", `Bearer ${token}`)
      .send({ gstin: "37abcde1234f1z5", declaration: true });

    expect(reqRes.status).toBe(200);
    expect(reqRes.body.verificationStatus).toBe("pending");
    expect(reqRes.body.gstin).toBe("37ABCDE1234F1Z5");
    expect(reqRes.body.verificationRequestedAt).toBeTruthy();
  });

  it("TC-39: returns 409 CONFLICT when requesting verification a second time while pending or verified", async () => {
    const { token } = await signupStoreAdmin("Owner A", "tc39@example.com");
    const store = await createOwnerStore(token);

    const first = await request(app)
      .post(`/api/stores/${store.id}/verification-request`)
      .set("Authorization", `Bearer ${token}`)
      .send({ declaration: true });
    expect(first.status).toBe(200);

    const second = await request(app)
      .post(`/api/stores/${store.id}/verification-request`)
      .set("Authorization", `Bearer ${token}`)
      .send({ declaration: true });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("CONFLICT");
  });

  it("TC-40: rejects non-owner verification requests with 403 FORBIDDEN", async () => {
    const ownerA = await signupStoreAdmin("Owner A", "tc40-a@example.com");
    const ownerB = await signupStoreAdmin("Owner B", "tc40-b@example.com");
    const store = await createOwnerStore(ownerA.token);

    const res = await request(app)
      .post(`/api/stores/${store.id}/verification-request`)
      .set("Authorization", `Bearer ${ownerB.token}`)
      .send({ declaration: true });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
    expect((await Store.findById(store.id)).verificationStatus).toBe("unverified");
  });

  it("TC-41: rejects store_admin tokens on platform reviewer routes with 403 FORBIDDEN", async () => {
    const admin = await signupStoreAdmin("Admin", "tc41@example.com");
    const store = await createOwnerStore(admin.token);

    const noAuthList = await request(app).get("/api/admin/verifications");
    expect(noAuthList.status).toBe(401);

    const adminList = await request(app)
      .get("/api/admin/verifications")
      .set("Authorization", `Bearer ${admin.token}`);
    expect(adminList.status).toBe(403);
    expect(adminList.body.error.code).toBe("FORBIDDEN");

    const adminPatch = await request(app)
      .patch(`/api/admin/stores/${store.id}/verification`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ decision: "approve" });
    expect(adminPatch.status).toBe(403);
    expect(adminPatch.body.error.code).toBe("FORBIDDEN");
  });

  it("TC-42: reviewer lists pending requests, approves store (200), and verified status appears in search", async () => {
    const owner = await signupStoreAdmin("Owner", "tc42-owner@example.com");
    const reviewer = await seedAndLoginReviewer("tc42-rev@example.com");
    const store = await createOwnerStore(owner.token);

    await Product.create({
      storeId: store.id,
      name: "Verified Shoe",
      brand: "Nike",
      category: "shoes",
      price: 4999,
      stock: 4,
      attributes: { size: "UK 8" },
    });

    await request(app)
      .post(`/api/stores/${store.id}/verification-request`)
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ gstin: "37ABCDE1234F1Z5", declaration: true });

    const queueRes = await request(app)
      .get("/api/admin/verifications")
      .set("Authorization", `Bearer ${reviewer.token}`);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.items).toHaveLength(1);
    expect(queueRes.body.items[0].id).toBe(store.id);
    expect(queueRes.body.items[0].verificationStatus).toBe("pending");
    expect(queueRes.body.items[0].passwordHash).toBeUndefined();

    const approveRes = await request(app)
      .patch(`/api/admin/stores/${store.id}/verification`)
      .set("Authorization", `Bearer ${reviewer.token}`)
      .send({ decision: "approve" });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.verificationStatus).toBe("verified");
    expect(approveRes.body.verifiedBy).toBe(reviewer.user.id);
    expect(approveRes.body.verifiedAt).toBeTruthy();

    const searchRes = await request(app).get("/api/products/search").query({
      lat: "17.7385",
      lng: "83.3185",
      radiusKm: "10",
    });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.items).toHaveLength(1);
    expect(searchRes.body.items[0].store.verificationStatus).toBe("verified");
  });

  it("TC-43: approving a non-pending store returns 409 and rejecting without reason returns 400 (while reject with reason allows re-request)", async () => {
    const owner = await signupStoreAdmin("Owner", "tc43-owner@example.com");
    const reviewer = await seedAndLoginReviewer("tc43-rev@example.com");
    const store = await createOwnerStore(owner.token);

    // Unverified store cannot be approved
    const approveUnverified = await request(app)
      .patch(`/api/admin/stores/${store.id}/verification`)
      .set("Authorization", `Bearer ${reviewer.token}`)
      .send({ decision: "approve" });
    expect(approveUnverified.status).toBe(409);
    expect(approveUnverified.body.error.code).toBe("CONFLICT");

    await request(app)
      .post(`/api/stores/${store.id}/verification-request`)
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ declaration: true });

    // Reject without reason -> 400
    const rejectNoReason = await request(app)
      .patch(`/api/admin/stores/${store.id}/verification`)
      .set("Authorization", `Bearer ${reviewer.token}`)
      .send({ decision: "reject" });
    expect(rejectNoReason.status).toBe(400);
    expect(rejectNoReason.body.error.code).toBe("VALIDATION_ERROR");

    // Reason on approve -> 400
    const approveWithReason = await request(app)
      .patch(`/api/admin/stores/${store.id}/verification`)
      .set("Authorization", `Bearer ${reviewer.token}`)
      .send({ decision: "approve", reason: "Not allowed" });
    expect(approveWithReason.status).toBe(400);

    // Valid reject -> 200
    const rejectOk = await request(app)
      .patch(`/api/admin/stores/${store.id}/verification`)
      .set("Authorization", `Bearer ${reviewer.token}`)
      .send({ decision: "reject", reason: "Address needs clearer landmark details" });
    expect(rejectOk.status).toBe(200);
    expect(rejectOk.body.verificationStatus).toBe("rejected");
    expect(rejectOk.body.rejectionReason).toBe("Address needs clearer landmark details");

    // Rejected store cannot be approved directly -> 409
    const approveRejected = await request(app)
      .patch(`/api/admin/stores/${store.id}/verification`)
      .set("Authorization", `Bearer ${reviewer.token}`)
      .send({ decision: "approve" });
    expect(approveRejected.status).toBe(409);

    // Owner can re-request after rejection and rejectionReason clears
    const rerequest = await request(app)
      .post(`/api/stores/${store.id}/verification-request`)
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ declaration: true });
    expect(rerequest.status).toBe(200);
    expect(rerequest.body.verificationStatus).toBe("pending");
    expect(rerequest.body.rejectionReason).toBeNull();
  });
});
