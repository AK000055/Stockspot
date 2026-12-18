import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const candidateEnvPaths = [
  path.resolve(process.cwd(), ".env"),
  path.resolve(__dirname, "../../.env"),
  path.resolve(__dirname, "../../../.env"),
];

for (const envPath of new Set(candidateEnvPaths)) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, quiet: true });
  }
}

function parseIntegerEnv(rawEnv, key, defaultValue, { min, max } = {}) {
  const raw = rawEnv[key];
  if (raw === undefined || raw === "") {
    return defaultValue;
  }

  const trimmed = String(raw).trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new Error(`Invalid numeric environment variable ${key}: expected an integer`);
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (
    !Number.isSafeInteger(parsed) ||
    (min !== undefined && parsed < min) ||
    (max !== undefined && parsed > max)
  ) {
    const bounds =
      min !== undefined && max !== undefined
        ? `between ${min} and ${max}`
        : min !== undefined
          ? `>= ${min}`
          : `<= ${max}`;
    throw new Error(`Invalid numeric environment variable ${key}: must be ${bounds}`);
  }

  return parsed;
}

function parseStringEnv(rawEnv, key, defaultValue) {
  const raw = rawEnv[key];
  if (raw === undefined || raw === "") {
    return defaultValue;
  }

  const trimmed = String(raw).trim();
  if (!trimmed) {
    throw new Error(`Invalid environment variable ${key}: must be a non-empty string`);
  }

  return trimmed;
}

export function validateEnv(rawEnv = process.env) {
  const nodeEnv = parseStringEnv(rawEnv, "NODE_ENV", "development");

  const mongoUri =
    typeof rawEnv.MONGODB_URI === "string" ? rawEnv.MONGODB_URI.trim() : "";
  if (!mongoUri) {
    throw new Error("Missing required environment variable: MONGODB_URI");
  }

  const jwtSecret =
    typeof rawEnv.JWT_SECRET === "string" ? rawEnv.JWT_SECRET.trim() : "";
  if (!jwtSecret) {
    throw new Error("Missing required environment variable: JWT_SECRET");
  }
  if (nodeEnv !== "test" && jwtSecret.length < 32) {
    throw new Error(
      "Invalid environment variable JWT_SECRET: must be at least 32 characters"
    );
  }

  const bodyLimit = parseStringEnv(rawEnv, "BODY_LIMIT", "100kb");
  if (!/^\d+(b|kb|mb)$/i.test(bodyLimit)) {
    throw new Error(
      "Invalid environment variable BODY_LIMIT: expected size such as 100kb or 1mb"
    );
  }

  return {
    NODE_ENV: nodeEnv,
    PORT: parseIntegerEnv(rawEnv, "PORT", 4000, { min: 1, max: 65535 }),
    MONGODB_URI: mongoUri,
    JWT_SECRET: jwtSecret,
    JWT_EXPIRES_IN: parseStringEnv(rawEnv, "JWT_EXPIRES_IN", "24h"),
    BCRYPT_ROUNDS: parseIntegerEnv(rawEnv, "BCRYPT_ROUNDS", 12, { min: 10, max: 31 }),
    EXPIRY_SWEEP_INTERVAL_MS: parseIntegerEnv(
      rawEnv,
      "EXPIRY_SWEEP_INTERVAL_MS",
      60000,
      { min: 1000 }
    ),
    EXPIRY_BATCH_SIZE: parseIntegerEnv(rawEnv, "EXPIRY_BATCH_SIZE", 100, {
      min: 1,
      max: 1000,
    }),
    AUTH_LOGIN_LIMIT: parseIntegerEnv(rawEnv, "AUTH_LOGIN_LIMIT", 10, { min: 1 }),
    AUTH_SIGNUP_LIMIT: parseIntegerEnv(rawEnv, "AUTH_SIGNUP_LIMIT", 5, { min: 1 }),
    AUTH_WINDOW_MINUTES: parseIntegerEnv(rawEnv, "AUTH_WINDOW_MINUTES", 15, { min: 1 }),
    BODY_LIMIT: bodyLimit,
  };
}

export function loadEnv(rawEnv = process.env) {
  try {
    return validateEnv(rawEnv);
  } catch (err) {
    console.error(`Environment configuration error: ${err.message}`);
    process.exit(1);
  }
}

const env = loadEnv();
export default env;
