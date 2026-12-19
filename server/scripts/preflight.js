import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB } from "../src/config/db.js";
import { getEnvSourceDescription, validateEnv } from "../src/config/env.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CANDIDATE_ENV_PATHS = [
  path.resolve(process.cwd(), ".env"),
  path.resolve(__dirname, "../.env"),
  path.resolve(__dirname, "../../.env"),
];

export function loadCandidateEnvFiles() {
  for (const envPath of new Set(CANDIDATE_ENV_PATHS)) {
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, quiet: true });
    }
  }
}

export async function runPreflight({
  checkDb = true,
  rawEnv,
  connectFn = connectDB,
  disconnectFn = () => mongoose.disconnect(),
} = {}) {
  if (rawEnv === undefined) {
    loadCandidateEnvFiles();
  }

  const config = validateEnv(rawEnv ?? process.env);

  if (checkDb) {
    await connectFn(config.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await disconnectFn().catch(() => {});
  }

  return config;
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const skipDb = process.argv.includes("--env-only");
  const printSafeInfo = process.argv.includes("--print-config");

  try {
    const config = await runPreflight({ checkDb: !skipDb });
    if (printSafeInfo) {
      console.log(
        JSON.stringify({
          port: config.PORT,
          envSource: getEnvSourceDescription(),
          configured: {
            MONGODB_URI: Boolean(config.MONGODB_URI),
            JWT_SECRET: Boolean(config.JWT_SECRET),
            TOTP_ENC_KEY: Boolean(config.TOTP_ENC_KEY),
          },
        })
      );
    } else {
      console.log(
        `StockSpot preflight OK (env: ${getEnvSourceDescription()}, port: ${config.PORT}${skipDb ? ", db: skipped" : ", db: replica-set ready"}).`
      );
    }
    process.exit(0);
  } catch (err) {
    console.error(`StockSpot startup preflight failed: ${err.message}`);
    process.exit(1);
  }
}
