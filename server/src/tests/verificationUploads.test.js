import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import User from "../models/User.js";
import Store from "../models/Store.js";
import Product from "../models/Product.js";
import Reservation from "../models/Reservation.js";
import { createApp } from "../app.js";
import { hashPassword } from "../services/authService.js";
import { createAuthRateLimiters } from "../middleware/rateLimit.js";
import { assertTestJwtSecret, connectTestDB, getValidatedTestMongoUri } from "./testEnv.js";

const TEST_MONGODB_URI = getValidatedTestMongoUri();
assertTestJwtSecret();

const rateLimiters = createAuthRateLimiters();
const app = createApp({ rateLimiters });

const VALID_PDF_BYTES = Buffer.from("%PDF-1.4\n%Mock Business Registration\n%%EOF\n", "utf8");
const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const FAKE_PNG_EXE_BYTES = Buffer.from("MZ_THIS_IS_NOT_A_PNG_FILE", "utf8");

describe("Store verification evidence uploads, history, and suspension", () => {
  let tempUploadDir;

  beforeAll(async () => {
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), "stockspot-ver-uploads-"));
    process.env.VERIFICATION_UPLOAD_DIR = tempUploadDir;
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
    delete process.env.VERIFICATION_UPLOAD_DIR;
    if (tempUploadDir) {
      await fs.rm(tempUploadDir, { recursive: true, force: true });
    }
    rateLimiters.shutdown();
    await mongoose.connection.close();
  });

  async function seedReviewerAndAdmins() {
    const reviewerPass = "Reviewer#2026!";
    await User.create({
      name: "Reviewer",
      email: "reviewer@stockspot.local",
      passwordHash: await hashPassword(reviewerPass),
      role: "platform_reviewer",
    });
    const revLogin = await request(app).post("/api/auth/login").send({
      email: "reviewer@stockspot.local",
      password: reviewerPass,
    });

    const owner1 = await request(app).post("/api/auth/signup").send({
      name: "Owner One",
      email: "owner1-doc@example.com",
      password: "Password#1234",
    });
    const owner2 = await request(app).post("/api/auth/signup").send({
      name: "Owner Two",
      email: "owner2-doc@example.com",
      password: "Password#1234",
    });

    return {
      reviewerToken: revLogin.body.token,
      owner1Token: owner1.body.token,
      owner2Token: owner2.body.token,
    };
  }

  it("validates uploaded verification documents by magic bytes & size, stores privately, and records review history", async () => {
    const { reviewerToken, owner1Token, owner2Token } = await seedReviewerAndAdmins();

    const storeRes = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${owner1Token}`)
      .send({
        name: "Doc Verified Store",
        city: "visakhapatnam",
        pinCode: "530002",
        address: "10 Beach Road",
        phone: "9848011223",
      });
    const storeId = storeRes.body.id;

    // Disguised executable claiming image/png fails magic-byte check with 400
    const badMagic = await request(app)
      .post(`/api/stores/${storeId}/verification-request`)
      .set("Authorization", `Bearer ${owner1Token}`)
      .field("declaration", "true")
      .attach("documents", FAKE_PNG_EXE_BYTES, {
        filename: "malware.png",
        contentType: "image/png",
      });
    expect(badMagic.status).toBe(400);
    expect(badMagic.body.error.code).toBe("VALIDATION_ERROR");

    // Oversized file > 2 MB rejected with 400
    const tooLargeBuf = Buffer.concat([VALID_PDF_BYTES, Buffer.alloc(2 * 1024 * 1024 + 64)]);
    const oversized = await request(app)
      .post(`/api/stores/${storeId}/verification-request`)
      .set("Authorization", `Bearer ${owner1Token}`)
      .field("declaration", "true")
      .attach("documents", tooLargeBuf, {
        filename: "huge.pdf",
        contentType: "application/pdf",
      });
    expect(oversized.status).toBe(400);

    // Valid PDF + PNG upload succeeds
    const validUpload = await request(app)
      .post(`/api/stores/${storeId}/verification-request`)
      .set("Authorization", `Bearer ${owner1Token}`)
      .field("declaration", "true")
      .field("gstin", "29ABCDE1234F1Z5")
      .attach("documents", VALID_PDF_BYTES, {
        filename: "trade-license.pdf",
        contentType: "application/pdf",
      })
      .attach("documents", VALID_PNG_BYTES, {
        filename: "shop-signboard.png",
        contentType: "image/png",
      });
    expect(validUpload.status).toBe(200);
    expect(validUpload.body.verificationStatus).toBe("pending");
    expect(validUpload.body.verificationDocuments).toHaveLength(2);
    expect(validUpload.body.verificationDocuments[0].storageKey).toBeUndefined();
    expect(validUpload.body.verificationHistory).toHaveLength(1);
    expect(validUpload.body.verificationHistory[0].action).toBe("submitted");

    const docId = validUpload.body.verificationDocuments[0].id;

    // Public store endpoint never exposes documents, history, gstin, or internal moderation/audit fields
    const publicStore = await request(app).get(`/api/stores/${storeId}`);
    expect(publicStore.status).toBe(200);
    expect(publicStore.body.verificationDocuments).toBeUndefined();
    expect(publicStore.body.verificationHistory).toBeUndefined();
    expect(publicStore.body.gstin).toBeUndefined();
    expect(publicStore.body.rejectionReason).toBeUndefined();
    expect(publicStore.body.suspendedReason).toBeUndefined();
    expect(publicStore.body.createdBy).toBeUndefined();
    expect(publicStore.body.verifiedBy).toBeUndefined();
    expect(publicStore.body.verifiedAt).toBeUndefined();
    expect(publicStore.body.verificationRequestedAt).toBeUndefined();

    // Document download isolation: unauthenticated 401, other admin 403, owner 200, reviewer 200
    const unauthDownload = await request(app).get(
      `/api/stores/${storeId}/verification-documents/${docId}`
    );
    expect(unauthDownload.status).toBe(401);

    const otherAdminDownload = await request(app)
      .get(`/api/stores/${storeId}/verification-documents/${docId}`)
      .set("Authorization", `Bearer ${owner2Token}`);
    expect(otherAdminDownload.status).toBe(403);

    const ownerDownload = await request(app)
      .get(`/api/stores/${storeId}/verification-documents/${docId}`)
      .set("Authorization", `Bearer ${owner1Token}`);
    expect(ownerDownload.status).toBe(200);
    expect(ownerDownload.headers["x-content-type-options"]).toBe("nosniff");

    const reviewerDownload = await request(app)
      .get(`/api/admin/stores/${storeId}/verification-documents/${docId}`)
      .set("Authorization", `Bearer ${reviewerToken}`);
    expect(reviewerDownload.status).toBe(200);
  });

  it("supports suspending verified stores, hiding suspended stores from search/holds, and reinstating them", async () => {
    const { reviewerToken, owner1Token } = await seedReviewerAndAdmins();

    const storeRes = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${owner1Token}`)
      .send({
        name: "Suspend Test Store",
        city: "bengaluru",
        pinCode: "560001",
        address: "Church Street 12",
        phone: "9876543210",
      });
    const storeId = storeRes.body.id;

    const prodRes = await request(app)
      .post(`/api/stores/${storeId}/products`)
      .set("Authorization", `Bearer ${owner1Token}`)
      .send({
        name: "Canvas Tote",
        brand: "Fjall",
        category: "luggage",
        price: 1999,
        stock: 4,
      });
    const productId = prodRes.body.id;

    // Submit & approve
    await request(app)
      .post(`/api/stores/${storeId}/verification-request`)
      .set("Authorization", `Bearer ${owner1Token}`)
      .send({ declaration: true });

    await request(app)
      .patch(`/api/admin/stores/${storeId}/verification`)
      .set("Authorization", `Bearer ${reviewerToken}`)
      .send({ decision: "approve" });

    // Suspend requires reason
    const suspendMissingReason = await request(app)
      .patch(`/api/admin/stores/${storeId}/verification`)
      .set("Authorization", `Bearer ${reviewerToken}`)
      .send({ decision: "suspend" });
    expect(suspendMissingReason.status).toBe(400);

    const suspendOk = await request(app)
      .patch(`/api/admin/stores/${storeId}/verification`)
      .set("Authorization", `Bearer ${reviewerToken}`)
      .send({ decision: "suspend", reason: "Mismatch in reported storefront phone number" });
    expect(suspendOk.status).toBe(200);
    expect(suspendOk.body.verificationStatus).toBe("suspended");
    expect(suspendOk.body.suspendedReason).toBe("Mismatch in reported storefront phone number");
    expect(suspendOk.body.verificationHistory.map((h) => h.action)).toEqual([
      "submitted",
      "approved",
      "suspended",
    ]);

    // Suspended stores are hidden from public store detail, product detail, search, and blocked from new holds
    const pubStoreHidden = await request(app).get(`/api/stores/${storeId}`);
    expect(pubStoreHidden.status).toBe(404);

    const pubProdHidden = await request(app).get(`/api/products/${productId}`);
    expect(pubProdHidden.status).toBe(404);

    const searchRes = await request(app).get("/api/products/search?city=bengaluru");
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.items).toHaveLength(0);

    const custRes = await request(app).post("/api/auth/customer/signup").send({
      name: "Blocked Shopper",
      email: "blocked-shopper@example.com",
      password: "Password123!",
    });
    expect(custRes.status).toBe(201);

    const reserveBlocked = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${custRes.body.token}`)
      .send({
        productId,
        shopperName: "Blocked Shopper",
        shopperPhone: "9876500000",
        quantity: 1,
      });
    expect(reserveBlocked.status).toBe(403);

    // Stock was not decremented when hold failed
    const prodStill = await Product.findById(productId);
    expect(prodStill.stock).toBe(4);

    // Reinstate restores verified status and public searchability
    const reinstateRes = await request(app)
      .patch(`/api/admin/stores/${storeId}/verification`)
      .set("Authorization", `Bearer ${reviewerToken}`)
      .send({ decision: "reinstate", reason: "Phone confirmed by reviewer" });
    expect(reinstateRes.status).toBe(200);
    expect(reinstateRes.body.verificationStatus).toBe("verified");

    const searchAfterReinstate = await request(app).get("/api/products/search?city=bengaluru");
    expect(searchAfterReinstate.body.items).toHaveLength(1);
  });
});
