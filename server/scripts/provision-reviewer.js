import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { hashPassword } from "../src/services/authService.js";
import User from "../src/models/User.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const candidateEnvPaths = [
  path.resolve(process.cwd(), ".env"),
  path.resolve(__dirname, "../.env"),
  path.resolve(__dirname, "../../.env"),
];

for (const envPath of new Set(candidateEnvPaths)) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, quiet: true });
  }
}

function getDbNameFromUri(uri) {
  try {
    return new URL(uri).pathname.replace(/^\//, "");
  } catch {
    return "";
  }
}

async function run() {
  if (process.env.STOCKSPOT_PROVISION_CONFIRM !== "yes") {
    console.error(
      "Refusing to provision reviewer: set STOCKSPOT_PROVISION_CONFIRM=yes to confirm."
    );
    process.exit(1);
  }

  const uri = typeof process.env.MONGODB_URI === "string" ? process.env.MONGODB_URI.trim() : "";
  if (!uri) {
    console.error("Refusing to provision reviewer: MONGODB_URI is not configured.");
    process.exit(1);
  }

  const dbName = getDbNameFromUri(uri);
  if (!dbName || dbName.endsWith("_test")) {
    console.error(
      `Refusing to provision reviewer in database "${dbName || "(missing)"}": cannot target a _test database.`
    );
    process.exit(1);
  }

  const email =
    typeof process.env.REVIEWER_EMAIL === "string"
      ? process.env.REVIEWER_EMAIL.trim().toLowerCase()
      : "";
  if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
    console.error("Refusing to provision reviewer: REVIEWER_EMAIL must be a valid email address.");
    process.exit(1);
  }

  const password = process.env.REVIEWER_PASSWORD;
  if (
    typeof password !== "string" ||
    password.length < 12 ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    console.error(
      "Refusing to provision reviewer: REVIEWER_PASSWORD must be 12 to 72 UTF-8 bytes."
    );
    process.exit(1);
  }

  const nameRaw =
    typeof process.env.REVIEWER_NAME === "string" ? process.env.REVIEWER_NAME.trim() : "";
  const name = nameRaw || "Platform Reviewer";
  if (name.length < 2 || name.length > 80) {
    console.error("Refusing to provision reviewer: REVIEWER_NAME must be 2 to 80 characters.");
    process.exit(1);
  }

  await mongoose.connect(uri);

  try {
    const existing = await User.findOne({ email });
    if (existing) {
      if (existing.role === "platform_reviewer") {
        console.log(`Platform reviewer already provisioned: ${existing.email}`);
        return;
      }
      console.error(
        `Refusing to overwrite existing non-reviewer user (${existing.role}) with email ${existing.email}.`
      );
      process.exitCode = 1;
      return;
    }

    const passwordHash = await hashPassword(password);
    const created = await User.create({
      name,
      email,
      passwordHash,
      role: "platform_reviewer",
    });

    console.log(`Provisioned platform_reviewer account: ${created.email} (${created.id})`);
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error("Reviewer provisioning failed:", err.message);
  process.exit(1);
});
