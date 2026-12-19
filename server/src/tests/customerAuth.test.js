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

describe("Customer authentication, role separation, and reservations", () => {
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

  it("registers and logs in a customer while rejecting role spoofing and blocking cross-portal logins", async () => {
    const spoofRes = await request(app).post("/api/auth/customer/signup").send({
      name: "Role Spoofer",
      email: "spoofer@example.com",
      password: "Password#1234",
      role: "store_admin",
    });
    expect(spoofRes.status).toBe(400);
    expect(spoofRes.body.error.code).toBe("VALIDATION_ERROR");

    const signupRes = await request(app).post("/api/auth/customer/signup").send({
      name: "Meera Nair",
      email: "Meera@Example.com",
      password: "Password#1234",
    });
    expect(signupRes.status).toBe(201);
    expect(signupRes.body.user).toEqual({
      id: expect.any(String),
      name: "Meera Nair",
      email: "meera@example.com",
      role: "customer",
    });
    expect(signupRes.body.user.passwordHash).toBeUndefined();

    // Customer cannot log into admin portal
    const adminPortalTry = await request(app).post("/api/auth/login").send({
      email: "meera@example.com",
      password: "Password#1234",
    });
    expect(adminPortalTry.status).toBe(401);

    // Store admin cannot log into customer portal
    await request(app).post("/api/auth/signup").send({
      name: "Owner Admin",
      email: "owner@example.com",
      password: "Password#1234",
    });
    const wrongPortalTry = await request(app).post("/api/auth/customer/login").send({
      email: "owner@example.com",
      password: "Password#1234",
    });
    expect(wrongPortalTry.status).toBe(401);

    const custLogin = await request(app).post("/api/auth/customer/login").send({
      email: "meera@example.com",
      password: "Password#1234",
    });
    expect(custLogin.status).toBe(200);
    expect(custLogin.body.user.role).toBe("customer");
  });

  it("enforces role permissions across admin, customer, and profile endpoints", async () => {
    const custSignup = await request(app).post("/api/auth/customer/signup").send({
      name: "Customer One",
      email: "cust1@example.com",
      password: "Password#1234",
    });
    const custToken = custSignup.body.token;

    const adminSignup = await request(app).post("/api/auth/signup").send({
      name: "Admin One",
      email: "admin1@example.com",
      password: "Password#1234",
    });
    const adminToken = adminSignup.body.token;

    // Customer cannot access store admin or reviewer APIs
    const storeListAsCust = await request(app)
      .get("/api/stores")
      .set("Authorization", `Bearer ${custToken}`);
    expect(storeListAsCust.status).toBe(403);

    const createStoreAsCust = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${custToken}`)
      .send({
        name: "Unauthorized Store",
        city: "bengaluru",
        pinCode: "560001",
        address: "100 Feet Road",
        phone: "9876543210",
      });
    expect(createStoreAsCust.status).toBe(403);

    const verificationsAsCust = await request(app)
      .get("/api/admin/verifications")
      .set("Authorization", `Bearer ${custToken}`);
    expect(verificationsAsCust.status).toBe(403);

    // Admin cannot access customer reservations API
    const custHoldsAsAdmin = await request(app)
      .get("/api/customers/reservations")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(custHoldsAsAdmin.status).toBe(403);

    // Profile GET & PATCH (/api/auth/me)
    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${custToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe("cust1@example.com");

    const patchRoleSpoof = await request(app)
      .patch("/api/auth/me")
      .set("Authorization", `Bearer ${custToken}`)
      .send({ name: "Updated Name", role: "store_admin" });
    expect(patchRoleSpoof.status).toBe(400);

    const patchOk = await request(app)
      .patch("/api/auth/me")
      .set("Authorization", `Bearer ${custToken}`)
      .send({ name: "Customer Updated" });
    expect(patchOk.status).toBe(200);
    expect(patchOk.body.user.name).toBe("Customer Updated");
    expect(patchOk.body.user.role).toBe("customer");
  });

  it("associates reservations for signed-in customers, isolates customer history, and rejects anonymous/admin holds", async () => {
    const adminRes = await request(app).post("/api/auth/signup").send({
      name: "Merchant",
      email: "merchant@example.com",
      password: "Password#1234",
    });
    const adminToken = adminRes.body.token;

    const storeRes = await request(app)
      .post("/api/stores")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Central Outlet",
        city: "bengaluru",
        pinCode: "560001",
        address: "MG Road 1",
        phone: "9876543210",
      });

    const prodRes = await request(app)
      .post(`/api/stores/${storeRes.body.id}/products`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "City Sneaker",
        brand: "Nike",
        category: "shoes",
        price: 4500,
        stock: 5,
        attributes: { size: "UK 9" },
      });

    const cust1 = await request(app).post("/api/auth/customer/signup").send({
      name: "Shopper One",
      email: "shopper1@example.com",
      password: "Password#1234",
    });
    const cust2 = await request(app).post("/api/auth/customer/signup").send({
      name: "Shopper Two",
      email: "shopper2@example.com",
      password: "Password#1234",
    });

    // Invalid Authorization header on POST /api/reservations fails 401
    const badBearerHold = await request(app)
      .post("/api/reservations")
      .set("Authorization", "Bearer invalid.jwt.token")
      .send({
        productId: prodRes.body.id,
        shopperName: "Shopper One",
        shopperPhone: "9876543211",
        quantity: 1,
      });
    expect(badBearerHold.status).toBe(401);

    // Signed-in customer hold
    const custHoldRes = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${cust1.body.token}`)
      .send({
        productId: prodRes.body.id,
        shopperName: "Shopper One",
        shopperPhone: "9876543211",
        quantity: 2,
      });
    expect(custHoldRes.status).toBe(201);
    expect(custHoldRes.body.customerId).toBe(cust1.body.user.id);

    // Customer 1 sees hold in /api/customers/reservations
    const listCust1 = await request(app)
      .get("/api/customers/reservations")
      .set("Authorization", `Bearer ${cust1.body.token}`);
    expect(listCust1.status).toBe(200);
    expect(listCust1.body.totalItems).toBe(1);
    expect(listCust1.body.items[0].id).toBe(custHoldRes.body.id);

    // Customer 2 does not see Customer 1's hold and cannot access/cancel it
    const listCust2 = await request(app)
      .get("/api/customers/reservations")
      .set("Authorization", `Bearer ${cust2.body.token}`);
    expect(listCust2.body.totalItems).toBe(0);

    const readOther = await request(app)
      .get(`/api/reservations/${custHoldRes.body.id}`)
      .set("Authorization", `Bearer ${cust2.body.token}`);
    expect(readOther.status).toBe(403);

    // Customer 1 cancels using their JWT (no X-Reservation-Token needed) and restores stock
    const cancelAsOwner = await request(app)
      .patch(`/api/reservations/${custHoldRes.body.id}/cancel`)
      .set("Authorization", `Bearer ${cust1.body.token}`);
    expect(cancelAsOwner.status).toBe(200);
    expect(cancelAsOwner.body.status).toBe("cancelled");

    const prodAfterCancel = await Product.findById(prodRes.body.id);
    expect(prodAfterCancel.stock).toBe(5);

    // Guest / anonymous hold is rejected and stock stays unchanged
    const anonHoldRes = await request(app).post("/api/reservations").send({
      productId: prodRes.body.id,
      shopperName: "Guest User",
      shopperPhone: "9876543212",
      quantity: 1,
    });
    expect(anonHoldRes.status).toBe(401);
    expect(anonHoldRes.body.error.code).toBe("UNAUTHORIZED");
    expect((await Product.findById(prodRes.body.id)).stock).toBe(5);

    // Store admin cannot create customer reservations and stock stays unchanged
    const adminHoldRes = await request(app)
      .post("/api/reservations")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        productId: prodRes.body.id,
        shopperName: "Store Admin",
        shopperPhone: "9876543212",
        quantity: 1,
      });
    expect(adminHoldRes.status).toBe(403);
    expect(adminHoldRes.body.error.code).toBe("FORBIDDEN");
    expect((await Product.findById(prodRes.body.id)).stock).toBe(5);
  });

  it("blocks privilege escalation via client-supplied role on customer and admin signup", async () => {
    const custEsc = await request(app).post("/api/auth/customer/signup").send({
      name: "Escalator",
      email: "escalator1@example.com",
      password: "Password123!",
      role: "platform_reviewer",
    });
    expect(custEsc.status).toBe(400);

    const adminEsc = await request(app).post("/api/auth/signup").send({
      name: "Escalator Two",
      email: "escalator2@example.com",
      password: "Password123!",
      role: "platform_reviewer",
    });
    expect(adminEsc.status).toBe(400);
  });
});
