import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { connectDB } from "../config/db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, "../../../.env");
if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath, quiet: true });
}

export const TEST_CONNECT_OPTIONS = Object.freeze({
  serverSelectionTimeoutMS: 5000,
});

export function getValidatedTestMongoUri() {
  const uri =
    typeof process.env.TEST_MONGODB_URI === "string"
      ? process.env.TEST_MONGODB_URI.trim()
      : "";
  if (!uri) {
    console.error("TEST_MONGODB_URI is required to run tests. Set it in .env.");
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

export async function connectTestDB(uri = getValidatedTestMongoUri()) {
  return connectDB(uri, TEST_CONNECT_OPTIONS);
}

export function assertTestJwtSecret() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.trim().length < 32) {
    console.error("JWT_SECRET must be set to at least 32 characters for tests.");
    process.exit(1);
  }
}
