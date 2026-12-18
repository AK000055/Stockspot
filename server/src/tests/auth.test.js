import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { connectDB } from "../config/db.js";
import User from "../models/User.js";
import { createApp } from "../app.js";
import { requireAuth } from "../middleware/auth.js";
import { createAuthRateLimiters } from "../middleware/rateLimit.js";
import { getBcryptRounds, signToken } from "../services/authService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, "../../../.env");
if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath, quiet: true });
}

function getValidatedTestMongoUri() {
  const uri = typeof process.env.TEST_MONGODB_URI === "string" ? process.env.TEST_MONGODB_URI.trim() : "";
  if (!uri) {
    console.error("TEST_MONGODB_URI is required to run tests. Set it in .env or environment.");
    process.exit(1);
  }

  let dbName = "";
  try {
    dbName = new URL(uri).pathname.replace(/^\//, "");
  } catch {
    console.error("TEST_MONGODB_URI is not a valid MongoDB connection URI.");
    process.exit(1);
  }

  if (!dbName.endsWith("_test")) {
    console.error(
      `Refusing to run tests: database name "${dbName}" in TEST_MONGODB_URI must end in "_test".`
    );
    process.exit(1);
  }

  return uri;
}

function assertSafeResponseBody(res) {
  const raw = JSON.stringify(res.body);
  expect(raw).not.toContain("stack");
  expect(raw).not.toContain("passwordHash");
  expect(raw).not.toContain(process.env.JWT_SECRET);
}

function assertSecurityHeaders(res) {
  expect(res.headers["x-content-type-options"]).toBe("nosniff");
  expect(res.headers["x-frame-options"]).toBe("DENY");
  expect(res.headers["referrer-policy"]).toBe("no-referrer");
  expect(res.headers["x-powered-by"]).toBeUndefined();
}

const TEST_MONGODB_URI = getValidatedTestMongoUri();
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.trim().length < 32) {
  console.error("JWT_SECRET must be set to at least 32 characters in the environment for tests.");
  process.exit(1);
}

const rateLimiters = createAuthRateLimiters();
const app = createApp({
  rateLimiters,
  setupExtraRoutes(expressApp) {
    expressApp.get("/api/test-protected", requireAuth, (req, res) => {
      return res.status(200).json({ user: req.user });
    });
  },
});

describe("Store admin authentication", () => {
  beforeAll(async () => {
    await connectDB(TEST_MONGODB_URI);
    await mongoose.connection.dropDatabase();
    await User.syncIndexes();
  });

  beforeEach(async () => {
    await rateLimiters.resetAll();
    await User.deleteMany({});
  });

  afterAll(async () => {
    rateLimiters.shutdown();
    await mongoose.connection.close();
  });

  it("signs up a store admin with 201, token, store_admin role, and no passwordHash", async () => {
    const res = await request(app).post("/api/auth/signup").send({
      name: "  Asha Rao  ",
      email: "  Asha@KicksStore.IN ",
      password: "StrongPassword123",
    });

    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe("string");
    expect(res.body.token.split(".")).toHaveLength(3);
    expect(res.body.user).toEqual({
      id: expect.any(String),
      name: "Asha Rao",
      email: "asha@kicksstore.in",
      role: "store_admin",
    });
    expect(res.body.user.passwordHash).toBeUndefined();
    assertSecurityHeaders(res);
    assertSafeResponseBody(res);
  });

  it("stores password as a bcrypt hash whose cost factor matches BCRYPT_ROUNDS", async () => {
    const plain = "StrongPassword123";
    const res = await request(app).post("/api/auth/signup").send({
      name: "Asha Rao",
      email: "bcrypt-check@example.com",
      password: plain,
    });

    expect(res.status).toBe(201);
    const stored = await User.findOne({ email: "bcrypt-check@example.com" }).select("+passwordHash");
    expect(stored).not.toBeNull();
    expect(stored.passwordHash).not.toBe(plain);

    const expectedRounds = String(getBcryptRounds()).padStart(2, "0");
    expect(stored.passwordHash.startsWith(`$2b$${expectedRounds}$`)).toBe(true);
    assertSafeResponseBody(res);
  });

  it("returns 409 CONFLICT on duplicate signup with different email casing", async () => {
    const first = await request(app).post("/api/auth/signup").send({
      name: "Asha Rao",
      email: "Owner@Example.com",
      password: "StrongPassword123",
    });
    expect(first.status).toBe(201);

    const duplicate = await request(app).post("/api/auth/signup").send({
      name: "Other Name",
      email: "OWNER@example.com",
      password: "AnotherPassword123",
    });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual({
      error: {
        code: "CONFLICT",
        message: "An account with this email already exists",
      },
    });
    assertSecurityHeaders(duplicate);
    assertSafeResponseBody(duplicate);
  });

  it("rejects client-supplied role on signup with 400 VALIDATION_ERROR and role detail", async () => {
    const res = await request(app).post("/api/auth/signup").send({
      name: "Asha Rao",
      email: "role-test@example.com",
      password: "StrongPassword123",
      role: "store_admin",
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.some((d) => d.field === "role")).toBe(true);
    assertSecurityHeaders(res);
    assertSafeResponseBody(res);
  });

  it("rejects unknown fields on signup with 400 VALIDATION_ERROR", async () => {
    const res = await request(app).post("/api/auth/signup").send({
      name: "Asha Rao",
      email: "unknown-field@example.com",
      password: "StrongPassword123",
      isSuperAdmin: true,
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.some((d) => d.field === "isSuperAdmin")).toBe(true);
    assertSafeResponseBody(res);
  });

  it("rejects 7-character and 73-character passwords on signup with 400", async () => {
    const tooShort = await request(app).post("/api/auth/signup").send({
      name: "Asha Rao",
      email: "short-pass@example.com",
      password: "a".repeat(7),
    });
    expect(tooShort.status).toBe(400);
    expect(tooShort.body.error.code).toBe("VALIDATION_ERROR");
    assertSafeResponseBody(tooShort);

    const tooLong = await request(app).post("/api/auth/signup").send({
      name: "Asha Rao",
      email: "long-pass@example.com",
      password: "a".repeat(73),
    });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.code).toBe("VALIDATION_ERROR");
    expect(tooLong.body.error.details.some((d) => d.field === "password")).toBe(true);
    assertSafeResponseBody(tooLong);
  });

  it("rejects a 25-character 4-byte emoji password (>72 UTF-8 bytes) at signup with 400 and returns 401 at login", async () => {
    const emojiPassword = "😀".repeat(25);
    expect([...emojiPassword]).toHaveLength(25);
    expect(Buffer.byteLength(emojiPassword, "utf8")).toBe(100);

    const signupRes = await request(app).post("/api/auth/signup").send({
      name: "Asha Rao",
      email: "emoji@example.com",
      password: emojiPassword,
    });
    expect(signupRes.status).toBe(400);
    expect(signupRes.body.error.code).toBe("VALIDATION_ERROR");
    expect(signupRes.body.error.details.some((d) => d.field === "password")).toBe(true);
    assertSafeResponseBody(signupRes);

    await request(app).post("/api/auth/signup").send({
      name: "Asha Rao",
      email: "emoji-login@example.com",
      password: "StrongPassword123",
    });

    const loginRes = await request(app).post("/api/auth/login").send({
      email: "emoji-login@example.com",
      password: emojiPassword,
    });
    expect(loginRes.status).toBe(401);
    expect(loginRes.body).toEqual({
      error: {
        code: "UNAUTHORIZED",
        message: "Invalid email or password",
      },
    });
    assertSafeResponseBody(loginRes);
  });

  it("logs in an existing store admin and returns 200 with token and user", async () => {
    await request(app).post("/api/auth/signup").send({
      name: "Asha Rao",
      email: "login-ok@example.com",
      password: "StrongPassword123",
    });

    const res = await request(app).post("/api/auth/login").send({
      email: "  LOGIN-OK@EXAMPLE.COM ",
      password: "StrongPassword123",
    });

    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe("string");
    expect(res.body.user).toEqual({
      id: expect.any(String),
      name: "Asha Rao",
      email: "login-ok@example.com",
      role: "store_admin",
    });
    expect(res.body.user.passwordHash).toBeUndefined();
    assertSecurityHeaders(res);
    assertSafeResponseBody(res);
  });

  it("returns identical 401 UNAUTHORIZED body for wrong password and unknown email", async () => {
    await request(app).post("/api/auth/signup").send({
      name: "Asha Rao",
      email: "existing@example.com",
      password: "StrongPassword123",
    });

    const wrongPasswordRes = await request(app).post("/api/auth/login").send({
      email: "existing@example.com",
      password: "WrongPassword999",
    });

    const unknownEmailRes = await request(app).post("/api/auth/login").send({
      email: "does-not-exist@example.com",
      password: "WrongPassword999",
    });

    expect(wrongPasswordRes.status).toBe(401);
    expect(unknownEmailRes.status).toBe(401);
    expect(wrongPasswordRes.body).toEqual({
      error: {
        code: "UNAUTHORIZED",
        message: "Invalid email or password",
      },
    });
    expect(unknownEmailRes.body).toEqual(wrongPasswordRes.body);
    assertSecurityHeaders(wrongPasswordRes);
    assertSecurityHeaders(unknownEmailRes);
    assertSafeResponseBody(wrongPasswordRes);
    assertSafeResponseBody(unknownEmailRes);
  });

  it("rejects client-supplied role on login with 400 VALIDATION_ERROR", async () => {
    const res = await request(app).post("/api/auth/login").send({
      email: "existing@example.com",
      password: "StrongPassword123",
      role: "store_admin",
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.some((d) => d.field === "role")).toBe(true);
    assertSafeResponseBody(res);
  });

  it("enforces requireAuth across missing, malformed, tampered, wrong-secret, alg=none, expired, and deleted-user tokens", async () => {
    const signupRes = await request(app).post("/api/auth/signup").send({
      name: "Asha Rao",
      email: "protected@example.com",
      password: "StrongPassword123",
    });
    const validToken = signupRes.body.token;
    const userId = signupRes.body.user.id;

    // Valid token works
    const okRes = await request(app)
      .get("/api/test-protected")
      .set("Authorization", `Bearer ${validToken}`);
    expect(okRes.status).toBe(200);
    expect(okRes.body.user).toEqual({ id: userId, role: "store_admin" });

    // No Authorization header
    const noHeader = await request(app).get("/api/test-protected");
    expect(noHeader.status).toBe(401);
    expect(noHeader.body.error.code).toBe("UNAUTHORIZED");
    assertSafeResponseBody(noHeader);

    // "Bearer" with no token
    const bearerNoToken = await request(app)
      .get("/api/test-protected")
      .set("Authorization", "Bearer");
    expect(bearerNoToken.status).toBe(401);
    expect(bearerNoToken.body.error.code).toBe("UNAUTHORIZED");

    // Tampered token
    const parts = validToken.split(".");
    const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -1)}${parts[2].endsWith("a") ? "b" : "a"}`;
    const tamperedRes = await request(app)
      .get("/api/test-protected")
      .set("Authorization", `Bearer ${tampered}`);
    expect(tamperedRes.status).toBe(401);
    expect(tamperedRes.body.error.code).toBe("UNAUTHORIZED");

    // Token signed with a different secret
    const wrongSecretToken = jwt.sign(
      { sub: userId, role: "store_admin" },
      "completely-different-test-secret-value-1234",
      { algorithm: "HS256", expiresIn: "1h" }
    );
    const wrongSecretRes = await request(app)
      .get("/api/test-protected")
      .set("Authorization", `Bearer ${wrongSecretToken}`);
    expect(wrongSecretRes.status).toBe(401);
    expect(wrongSecretRes.body.error.code).toBe("UNAUTHORIZED");

    // Token with algorithm "none"
    const algNoneHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const algNonePayload = Buffer.from(
      JSON.stringify({ sub: userId, role: "store_admin", exp: Math.floor(Date.now() / 1000) + 3600 })
    ).toString("base64url");
    const algNoneToken = `${algNoneHeader}.${algNonePayload}.`;
    const algNoneRes = await request(app)
      .get("/api/test-protected")
      .set("Authorization", `Bearer ${algNoneToken}`);
    expect(algNoneRes.status).toBe(401);
    expect(algNoneRes.body.error.code).toBe("UNAUTHORIZED");

    // Expired token signed with past exp using the same secret
    const expiredToken = signToken({ _id: userId, role: "store_admin" }, { expiresIn: "-10s" });
    const expiredRes = await request(app)
      .get("/api/test-protected")
      .set("Authorization", `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe("UNAUTHORIZED");

    // Valid token for a deleted user
    await User.findByIdAndDelete(userId);
    const deletedUserRes = await request(app)
      .get("/api/test-protected")
      .set("Authorization", `Bearer ${validToken}`);
    expect(deletedUserRes.status).toBe(401);
    expect(deletedUserRes.body.error.code).toBe("UNAUTHORIZED");
    assertSecurityHeaders(deletedUserRes);
    assertSafeResponseBody(deletedUserRes);
  });

  it("rate-limits 6th signup and 11th login with 429 RATE_LIMITED and Retry-After header", async () => {
    for (let i = 1; i <= 5; i++) {
      const res = await request(app)
        .post("/api/auth/signup")
        .send({
          name: `Admin ${i}`,
          email: `ratelimit-signup-${i}@example.com`,
          password: "StrongPassword123",
        });
      expect(res.status).toBe(201);
    }

    const sixthSignup = await request(app)
      .post("/api/auth/signup")
      .send({
        name: "Admin 6",
        email: "ratelimit-signup-6@example.com",
        password: "StrongPassword123",
      });
    expect(sixthSignup.status).toBe(429);
    expect(sixthSignup.body).toEqual({
      error: {
        code: "RATE_LIMITED",
        message: "Too many attempts. Try again later.",
      },
    });
    expect(sixthSignup.headers["retry-after"]).toBeDefined();
    assertSecurityHeaders(sixthSignup);
    assertSafeResponseBody(sixthSignup);

    for (let i = 1; i <= 10; i++) {
      const res = await request(app)
        .post("/api/auth/login")
        .send({
          email: `ratelimit-login-${i}@example.com`,
          password: "WrongPassword123",
        });
      expect(res.status).toBe(401);
    }

    const eleventhLogin = await request(app)
      .post("/api/auth/login")
      .send({
        email: "ratelimit-login-11@example.com",
        password: "WrongPassword123",
      });
    expect(eleventhLogin.status).toBe(429);
    expect(eleventhLogin.body).toEqual({
      error: {
        code: "RATE_LIMITED",
        message: "Too many attempts. Try again later.",
      },
    });
    expect(eleventhLogin.headers["retry-after"]).toBeDefined();
    assertSecurityHeaders(eleventhLogin);
    assertSafeResponseBody(eleventhLogin);
  }, 30000);
});
