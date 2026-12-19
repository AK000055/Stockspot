import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

const DEFAULT_BCRYPT_ROUNDS = 12;
const MIN_BCRYPT_ROUNDS = 10;
const MAX_PASSWORD_BYTES = 72;
const DEFAULT_JWT_EXPIRES_IN = "24h";

export class PasswordTooLongError extends Error {
  constructor() {
    super("Password must be at most 72 UTF-8 bytes");
    this.name = "PasswordTooLongError";
  }
}

export function getBcryptRounds() {
  const raw = process.env.BCRYPT_ROUNDS;
  if (raw === undefined || raw === "") {
    return DEFAULT_BCRYPT_ROUNDS;
  }
  const rounds = Number.parseInt(String(raw).trim(), 10);
  if (!Number.isInteger(rounds) || rounds < MIN_BCRYPT_ROUNDS || rounds > 31) {
    throw new Error(`Invalid BCRYPT_ROUNDS: must be an integer between ${MIN_BCRYPT_ROUNDS} and 31`);
  }
  return rounds;
}

function getJwtSecret() {
  const secret = typeof process.env.JWT_SECRET === "string" ? process.env.JWT_SECRET.trim() : "";
  if (!secret) {
    throw new Error("Missing JWT_SECRET");
  }
  if (process.env.NODE_ENV !== "test" && secret.length < 32) {
    throw new Error("JWT_SECRET must be at least 32 characters");
  }
  return secret;
}

function getJwtExpiresIn() {
  const raw = process.env.JWT_EXPIRES_IN;
  if (typeof raw === "string" && raw.trim().length > 0) {
    return raw.trim();
  }
  return DEFAULT_JWT_EXPIRES_IN;
}

export async function hashPassword(plain) {
  if (typeof plain !== "string" || Buffer.byteLength(plain, "utf8") > MAX_PASSWORD_BYTES) {
    throw new PasswordTooLongError();
  }
  return bcrypt.hash(plain, getBcryptRounds());
}

export async function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

export function signToken(user, { expiresIn } = {}) {
  const subject = String(user._id ?? user.id);
  const payload = {
    sub: subject,
    role: user.role,
    scope: "access",
  };

  return jwt.sign(payload, getJwtSecret(), {
    algorithm: "HS256",
    expiresIn: expiresIn ?? getJwtExpiresIn(),
  });
}

export function signMfaToken(user, { expiresIn = "5m" } = {}) {
  const subject = String(user._id ?? user.id);
  return jwt.sign(
    {
      sub: subject,
      role: user.role,
      scope: "mfa_pending",
    },
    getJwtSecret(),
    {
      algorithm: "HS256",
      expiresIn,
    }
  );
}

export function verifyToken(token) {
  return jwt.verify(token, getJwtSecret(), {
    algorithms: ["HS256"],
  });
}

export function verifyMfaToken(token) {
  const payload = jwt.verify(token, getJwtSecret(), {
    algorithms: ["HS256"],
  });
  if (!payload || typeof payload !== "object" || payload.scope !== "mfa_pending") {
    throw new Error("Invalid MFA token scope");
  }
  return payload;
}
