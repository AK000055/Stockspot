import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import * as OTPAuth from "otpauth";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import User from "../models/User.js";
import { createApp } from "../app.js";
import { resetClockForTests, setClockForTests } from "../config/clock.js";
import { createAuthRateLimiters } from "../middleware/rateLimit.js";
import { decryptTotpSecret, deriveEncryptionKey, encryptTotpSecret } from "../services/totpService.js";
import { assertTestJwtSecret, connectTestDB, getValidatedTestMongoUri } from "./testEnv.js";

const TEST_MONGODB_URI = getValidatedTestMongoUri();
assertTestJwtSecret();

const rateLimiters = createAuthRateLimiters({ mfaLimit: 20 });
const app = createApp({ rateLimiters });

function generateTotpAt(secretBase32, ms) {
  return new OTPAuth.TOTP({
    issuer: "StockSpot",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  }).generate({ timestamp: ms });
}

const originalTotpEncKey = process.env.TOTP_ENC_KEY;
const originalMongoUri = process.env.MONGODB_URI;

describe("Admin Two-Factor Authentication (TOTP MFA)", () => {
  beforeAll(async () => {
    process.env.TOTP_ENC_KEY = crypto.randomBytes(32).toString("hex");
    await connectTestDB(TEST_MONGODB_URI);
    await mongoose.connection.dropDatabase();
    await User.syncIndexes();
  });

  beforeEach(async () => {
    resetClockForTests();
    await rateLimiters.resetAll();
    await User.deleteMany({});
  });

  afterEach(() => {
    resetClockForTests();
  });

  afterAll(async () => {
    if (originalTotpEncKey === undefined) {
      delete process.env.TOTP_ENC_KEY;
    } else {
      process.env.TOTP_ENC_KEY = originalTotpEncKey;
    }
    if (originalMongoUri === undefined) {
      delete process.env.MONGODB_URI;
    } else {
      process.env.MONGODB_URI = originalMongoUri;
    }
    rateLimiters.shutdown();
    await mongoose.connection.close();
  });

  it("enrolls TOTP, encrypts secret at rest, requires MFA challenge on login, prevents code replay, and supports disable", async () => {
    const t0 = 1_780_000_000_000;
    setClockForTests(() => t0);

    const signupRes = await request(app).post("/api/auth/signup").send({
      name: "Secure Merchant",
      email: "mfa-admin@example.com",
      password: "Password#1234",
    });
    expect(signupRes.status).toBe(201);
    const adminToken = signupRes.body.token;

    // Customer role cannot call TOTP setup
    const custRes = await request(app).post("/api/auth/customer/signup").send({
      name: "Customer",
      email: "mfa-cust@example.com",
      password: "Password#1234",
    });
    const custSetupTry = await request(app)
      .post("/api/auth/totp/setup")
      .set("Authorization", `Bearer ${custRes.body.token}`);
    expect(custSetupTry.status).toBe(403);

    // 1. Setup generates otpauthUri & encrypts pending secret at rest
    const setupRes = await request(app)
      .post("/api/auth/totp/setup")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(setupRes.status).toBe(200);
    expect(setupRes.body.otpauthUri).toContain("otpauth://totp/");
    expect(setupRes.body.manualKey).toMatch(/^[A-Z2-7]+$/);
    const secretBase32 = setupRes.body.manualKey;

    const dbUserBefore = await User.findById(signupRes.body.user.id).select(
      "+totpPendingSecretEncrypted +totpSecretEncrypted"
    );
    expect(dbUserBefore.totpEnabled).toBe(false);
    expect(dbUserBefore.totpPendingSecretEncrypted).toBeTruthy();
    expect(dbUserBefore.totpPendingSecretEncrypted).not.toContain(secretBase32);

    // 2. Enable rejects wrong code and activates with valid code + returns recovery codes once
    const badEnable = await request(app)
      .post("/api/auth/totp/enable")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: "000000" });
    expect(badEnable.status).toBe(401);

    const codeEnable = generateTotpAt(secretBase32, t0);
    const enableRes = await request(app)
      .post("/api/auth/totp/enable")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: codeEnable });
    expect(enableRes.status).toBe(200);
    expect(enableRes.body.totpEnabled).toBe(true);
    expect(enableRes.body.recoveryCodes).toHaveLength(8);
    const recoveryCodes = enableRes.body.recoveryCodes;

    // Secret is never exposed in API profile responses
    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.totpEnabled).toBe(true);
    expect(JSON.stringify(meRes.body)).not.toContain(secretBase32);

    // 3. Login now issues mfaToken ONLY (cannot access protected routes before TOTP verification)
    const loginStep1 = await request(app).post("/api/auth/login").send({
      email: "mfa-admin@example.com",
      password: "Password#1234",
    });
    expect(loginStep1.status).toBe(200);
    expect(loginStep1.body).toEqual({
      mfaRequired: true,
      mfaToken: expect.any(String),
    });

    const mfaTokenAsBearer = await request(app)
      .get("/api/stores")
      .set("Authorization", `Bearer ${loginStep1.body.mfaToken}`);
    expect(mfaTokenAsBearer.status).toBe(401);

    // 4. Advance clock by 30s -> verify succeeds, replay fails
    const t1 = t0 + 30_000;
    setClockForTests(() => t1);
    const step1Code = generateTotpAt(secretBase32, t1);

    const verifyOk = await request(app).post("/api/auth/totp/verify").send({
      mfaToken: loginStep1.body.mfaToken,
      code: step1Code,
    });
    expect(verifyOk.status).toBe(200);
    expect(typeof verifyOk.body.token).toBe("string");
    expect(verifyOk.body.user.email).toBe("mfa-admin@example.com");

    const storesAfterMfa = await request(app)
      .get("/api/stores")
      .set("Authorization", `Bearer ${verifyOk.body.token}`);
    expect(storesAfterMfa.status).toBe(200);

    // Replay of the exact same code in the same time step must fail
    const loginStepReplay = await request(app).post("/api/auth/login").send({
      email: "mfa-admin@example.com",
      password: "Password#1234",
    });
    const replayAttempt = await request(app).post("/api/auth/totp/verify").send({
      mfaToken: loginStepReplay.body.mfaToken,
      code: step1Code,
    });
    expect(replayAttempt.status).toBe(401);

    // Expired code (> 60s old, outside window=1) fails
    const tFuture = t1 + 120_000;
    setClockForTests(() => tFuture);
    const expiredCodeTry = await request(app).post("/api/auth/totp/verify").send({
      mfaToken: loginStepReplay.body.mfaToken,
      code: step1Code,
    });
    expect(expiredCodeTry.status).toBe(401);

    // Single-use recovery code succeeds once and fails on reuse
    const recoveryOk = await request(app).post("/api/auth/totp/verify").send({
      mfaToken: loginStepReplay.body.mfaToken,
      recoveryCode: recoveryCodes[0],
    });
    expect(recoveryOk.status).toBe(200);

    const recoveryReuse = await request(app).post("/api/auth/totp/verify").send({
      mfaToken: loginStepReplay.body.mfaToken,
      recoveryCode: recoveryCodes[0],
    });
    expect(recoveryReuse.status).toBe(401);

    // 5. Disable requires BOTH password AND current TOTP/recovery code
    const t2 = tFuture + 30_000;
    setClockForTests(() => t2);
    const disableWrongPw = await request(app)
      .post("/api/auth/totp/disable")
      .set("Authorization", `Bearer ${verifyOk.body.token}`)
      .send({
        password: "WrongPassword",
        code: generateTotpAt(secretBase32, t2),
      });
    expect(disableWrongPw.status).toBe(401);

    const disableOk = await request(app)
      .post("/api/auth/totp/disable")
      .set("Authorization", `Bearer ${verifyOk.body.token}`)
      .send({
        password: "Password#1234",
        code: generateTotpAt(secretBase32, t2),
      });
    expect(disableOk.status).toBe(200);
    expect(disableOk.body.totpEnabled).toBe(false);

    // Direct login now issues JWT without MFA challenge
    const directLogin = await request(app).post("/api/auth/login").send({
      email: "mfa-admin@example.com",
      password: "Password#1234",
    });
    expect(directLogin.status).toBe(200);
    expect(typeof directLogin.body.token).toBe("string");
    expect(directLogin.body.mfaRequired).toBeUndefined();
  }, 15000);

  it("locks verification attempts with 429 after 5 failed TOTP codes", async () => {
    const t0 = 1_780_100_000_000;
    setClockForTests(() => t0);

    const signupRes = await request(app).post("/api/auth/signup").send({
      name: "Lockout Admin",
      email: "lockout@example.com",
      password: "Password#1234",
    });
    const setupRes = await request(app)
      .post("/api/auth/totp/setup")
      .set("Authorization", `Bearer ${signupRes.body.token}`);
    const secretBase32 = setupRes.body.manualKey;

    await request(app)
      .post("/api/auth/totp/enable")
      .set("Authorization", `Bearer ${signupRes.body.token}`)
      .send({ code: generateTotpAt(secretBase32, t0) });

    const loginRes = await request(app).post("/api/auth/login").send({
      email: "lockout@example.com",
      password: "Password#1234",
    });

    for (let i = 0; i < 5; i += 1) {
      const failRes = await request(app).post("/api/auth/totp/verify").send({
        mfaToken: loginRes.body.mfaToken,
        code: "999999",
      });
      expect(failRes.status).toBe(401);
    }

    // Even valid OTP on the 6th try is blocked with 429 while locked
    const t1 = t0 + 30_000;
    setClockForTests(() => t1);
    const lockedRes = await request(app).post("/api/auth/totp/verify").send({
      mfaToken: loginRes.body.mfaToken,
      code: generateTotpAt(secretBase32, t1),
    });
    expect(lockedRes.status).toBe(429);
    expect(lockedRes.body.error.code).toBe("RATE_LIMITED");
  }, 15000);

  it("hardens TOTP_ENC_KEY: rejects missing/invalid keys with no JWT_SECRET fallback and detects key mismatch", async () => {
    const validKeyHex = crypto.randomBytes(32).toString("hex");
    const otherKeyHex = crypto.randomBytes(32).toString("hex");

    expect(() => deriveEncryptionKey("")).toThrow(/TOTP_ENC_KEY/);
    expect(() => deriveEncryptionKey(null)).toThrow(/TOTP_ENC_KEY/);
    expect(() => deriveEncryptionKey("short-hex")).toThrow(/64-character hex/);
    const savedEnvKey = process.env.TOTP_ENC_KEY;
    try {
      delete process.env.TOTP_ENC_KEY;
      expect(() => deriveEncryptionKey()).toThrow(/TOTP_ENC_KEY/);
    } finally {
      process.env.TOTP_ENC_KEY = savedEnvKey;
    }
    expect(deriveEncryptionKey(validKeyHex)).toHaveLength(32);

    const encrypted = encryptTotpSecret("JBSWY3DPEHPK3PXP");
    expect(() => {
      const saved = process.env.TOTP_ENC_KEY;
      try {
        process.env.TOTP_ENC_KEY = otherKeyHex;
        return decryptTotpSecret(encrypted);
      } finally {
        process.env.TOTP_ENC_KEY = saved;
      }
    }).toThrow();

    // validateEnv requires dedicated 32-byte TOTP_ENC_KEY in all environments even with valid JWT_SECRET
    const { validateEnv } = await import("../config/env.js");
    const savedKey = process.env.TOTP_ENC_KEY;
    const savedMongo = process.env.MONGODB_URI;
    try {
      process.env.MONGODB_URI = TEST_MONGODB_URI;
      delete process.env.TOTP_ENC_KEY;
      expect(() => validateEnv()).toThrow(/TOTP_ENC_KEY/);

      process.env.TOTP_ENC_KEY = "abcd";
      expect(() => validateEnv()).toThrow(/TOTP_ENC_KEY/);

      process.env.TOTP_ENC_KEY = validKeyHex;
      const cfg = validateEnv();
      expect(cfg.TOTP_ENC_KEY).toBe(validKeyHex);
    } finally {
      if (savedKey === undefined) {
        delete process.env.TOTP_ENC_KEY;
      } else {
        process.env.TOTP_ENC_KEY = savedKey;
      }
      if (savedMongo === undefined) {
        delete process.env.MONGODB_URI;
      } else {
        process.env.MONGODB_URI = savedMongo;
      }
    }
  });
});
