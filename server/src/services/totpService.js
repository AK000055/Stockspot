import crypto from "node:crypto";
import * as OTPAuth from "otpauth";
import { now } from "../config/clock.js";

const TOTP_ISSUER = "StockSpot";
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_WINDOW = 1;
const RECOVERY_CODE_COUNT = 8;
const RECOVERY_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

const HEX_32_BYTE_KEY_REGEX = /^[0-9a-fA-F]{64}$/;

// Changing TOTP_ENC_KEY invalidates previously encrypted admin MFA secrets unless re-encrypted.
export function deriveEncryptionKey(rawKey = process.env.TOTP_ENC_KEY) {
  const trimmed = typeof rawKey === "string" ? rawKey.trim() : "";
  if (!trimmed) {
    throw new Error("Missing required environment variable: TOTP_ENC_KEY");
  }
  if (!HEX_32_BYTE_KEY_REGEX.test(trimmed)) {
    throw new Error(
      "Invalid environment variable TOTP_ENC_KEY: must be a 64-character hexadecimal string (32 bytes)"
    );
  }

  const keyBuffer = Buffer.from(trimmed, "hex");
  if (keyBuffer.length !== 32) {
    throw new Error("TOTP_ENC_KEY must decode to exactly 32 bytes");
  }
  return keyBuffer;
}

export function encryptTotpSecret(secretBase32) {
  const key = deriveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(secretBase32, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptTotpSecret(payload) {
  if (typeof payload !== "string") {
    throw new Error("Missing encrypted TOTP secret");
  }
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Malformed encrypted TOTP secret");
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = deriveEncryptionKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function generateTotpSetup(email) {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: String(email || "admin"),
    algorithm: "SHA1",
    digits: TOTP_DIGITS,
    period: TOTP_STEP_SECONDS,
    secret,
  });

  return {
    secretBase32: secret.base32,
    otpauthUri: totp.toString(),
  };
}

export function verifyTotpCode({ secretBase32, code, lastUsedStep = null }) {
  const normalized = String(code ?? "").trim();
  if (!/^\d{6}$/.test(normalized)) {
    return { valid: false, reason: "invalid" };
  }

  const timestamp = now();
  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    algorithm: "SHA1",
    digits: TOTP_DIGITS,
    period: TOTP_STEP_SECONDS,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });

  const delta = totp.validate({
    token: normalized,
    window: TOTP_WINDOW,
    timestamp,
  });

  if (delta === null) {
    return { valid: false, reason: "invalid" };
  }

  const currentStep = Math.floor(timestamp / 1000 / TOTP_STEP_SECONDS);
  const matchedStep = currentStep + delta;

  if (typeof lastUsedStep === "number" && matchedStep <= lastUsedStep) {
    return { valid: false, reason: "replayed" };
  }

  return { valid: true, step: matchedStep };
}

export function normalizeRecoveryCode(raw) {
  return String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]/g, "");
}

export function hashRecoveryCode(raw) {
  const normalized = normalizeRecoveryCode(raw);
  return crypto.createHash("sha256").update(normalized, "utf8").digest("hex");
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT) {
  const codes = [];
  const hashes = [];

  for (let i = 0; i < count; i += 1) {
    const bytes = crypto.randomBytes(8);
    let chars = "";
    for (let j = 0; j < 8; j += 1) {
      chars += RECOVERY_ALPHABET[bytes[j] % RECOVERY_ALPHABET.length];
    }
    const formatted = `${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
    codes.push(formatted);
    hashes.push({
      codeHash: hashRecoveryCode(formatted),
      usedAt: null,
    });
  }

  return { codes, hashes };
}

export function matchRecoveryCode(rawCode, recoveryEntries) {
  const candidateHex = hashRecoveryCode(rawCode);
  if (!/^[0-9a-f]{64}$/.test(candidateHex) || !Array.isArray(recoveryEntries)) {
    return -1;
  }
  const candidateBuf = Buffer.from(candidateHex, "hex");

  for (let i = 0; i < recoveryEntries.length; i += 1) {
    const entry = recoveryEntries[i];
    if (!entry || entry.usedAt || typeof entry.codeHash !== "string") {
      continue;
    }
    const storedBuf = Buffer.from(entry.codeHash, "hex");
    if (
      storedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(candidateBuf, storedBuf)
    ) {
      return i;
    }
  }
  return -1;
}
