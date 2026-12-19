import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { hashPassword } from "../src/services/authService.js";
import User from "../src/models/User.js";
import Store from "../src/models/Store.js";
import Product from "../src/models/Product.js";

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
    const parsed = new URL(uri);
    return parsed.pathname.replace(/^\//, "");
  } catch {
    return "";
  }
}

function isAllowedDemoDb(dbName) {
  return Boolean(dbName) && dbName.endsWith("stockspot") && !dbName.endsWith("_test");
}

function isValidPasswordBytes(password) {
  if (typeof password !== "string") return false;
  const bytes = Buffer.byteLength(password, "utf8");
  return password.length >= 8 && bytes >= 8 && bytes <= 72;
}

async function ensureUser({ name, email, password, role, counts }) {
  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    counts.skipped.users += 1;
    return existing;
  }

  const passwordHash = await hashPassword(password);
  const created = await User.create({
    name,
    email,
    passwordHash,
    role,
  });
  counts.created.users += 1;
  return created;
}

async function ensureStore({ spec, counts }) {
  const normalizedCity = spec.city.trim().toLowerCase();
  const existing = await Store.findOne({ name: spec.name, city: normalizedCity });
  if (existing) {
    if (!existing.location?.coordinates?.length && spec.location) {
      await Store.updateOne(
        { _id: existing._id },
        { $set: { location: spec.location } }
      );
    }
    counts.skipped.stores += 1;
    return existing;
  }

  const created = await Store.create(spec);
  counts.created.stores += 1;
  return created;
}

async function ensureProduct({ spec, counts }) {
  const existing = await Product.findOne({ storeId: spec.storeId, sku: spec.sku });
  if (existing) {
    counts.skipped.products += 1;
    return existing;
  }

  const created = await Product.create(spec);
  counts.created.products += 1;
  return created;
}

async function run() {
  if (process.env.STOCKSPOT_SEED_CONFIRM !== "yes") {
    console.error("Refusing to seed: set STOCKSPOT_SEED_CONFIRM=yes to confirm seeding.");
    process.exit(1);
  }

  const reviewerPassword = process.env.REVIEWER_PASSWORD;
  if (!isValidPasswordBytes(reviewerPassword)) {
    console.error("Refusing to seed: REVIEWER_PASSWORD is required (8 to 72 UTF-8 bytes).");
    process.exit(1);
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("Refusing to seed: MONGODB_URI is not configured.");
    process.exit(1);
  }

  const uriDbName = getDbNameFromUri(uri);
  if (!isAllowedDemoDb(uriDbName)) {
    console.error(
      `Refusing to seed database "${uriDbName || "(missing)"}": name must end with "stockspot" and must not end with "_test".`
    );
    process.exit(1);
  }

  await mongoose.connect(uri);

  try {
    const connectedDbName = mongoose.connection.name;
    if (!isAllowedDemoDb(connectedDbName)) {
      console.error(
        `Refusing to seed connected database "${connectedDbName}": name must end with "stockspot" and must not end with "_test".`
      );
      process.exitCode = 1;
      return;
    }

    const counts = {
      created: { users: 0, stores: 0, products: 0 },
      skipped: { users: 0, stores: 0, products: 0 },
    };

    const admin = await ensureUser({
      name: "Demo Store Admin",
      email: "demo.admin@stockspot.local",
      password: process.env.DEMO_ADMIN_PASSWORD || "DemoPass#2026",
      role: "store_admin",
      counts,
    });

    const reviewer = await ensureUser({
      name: "Platform Reviewer",
      email: "demo.reviewer@stockspot.local",
      password: reviewerPassword,
      role: "platform_reviewer",
      counts,
    });

    const seedNow = new Date();

    const vizagVerifiedStore = await ensureStore({
      counts,
      spec: {
        createdBy: admin._id,
        name: "Coastal Walk Footwear",
        city: "Visakhapatnam",
        pinCode: "530002",
        mallName: "CMR Central",
        address: "Maddilapalem Main Road, Visakhapatnam",
        phone: "9848011223",
        // Demo values: approximate coordinates in Visakhapatnam
        location: { type: "Point", coordinates: [83.3185, 17.7385] },
        gstin: "37DEMO00001A1Z5",
        verificationStatus: "verified",
        verificationRequestedAt: seedNow,
        verifiedAt: seedNow,
        verifiedBy: reviewer._id,
      },
    });

    const vizagPendingStore = await ensureStore({
      counts,
      spec: {
        createdBy: admin._id,
        name: "Waltair Time & Luggage",
        city: "Visakhapatnam",
        pinCode: "530003",
        mallName: null,
        address: "Waltair Uplands Road, Visakhapatnam",
        phone: "9848044556",
        // Demo values: approximate coordinates in Visakhapatnam
        location: { type: "Point", coordinates: [83.3145, 17.7212] },
        gstin: "37DEMO00002B1Z5",
        verificationStatus: "pending",
        verificationRequestedAt: seedNow,
      },
    });

    const bengaluruVerifiedStore = await ensureStore({
      counts,
      spec: {
        createdBy: admin._id,
        name: "Metro Kicks Indiranagar",
        city: "Bengaluru",
        pinCode: "560038",
        mallName: null,
        address: "100 Feet Road, HAL 2nd Stage",
        phone: "9880011223",
        // Demo values: approximate coordinates in Bengaluru
        location: { type: "Point", coordinates: [77.6408, 12.9784] },
        gstin: "29DEMO00003C1Z5",
        verificationStatus: "verified",
        verificationRequestedAt: seedNow,
        verifiedAt: seedNow,
        verifiedBy: reviewer._id,
      },
    });

    const productSpecs = [
      {
        storeId: vizagVerifiedStore._id,
        name: "Air Runner",
        brand: "Nike",
        category: "shoes",
        sku: "VZ-AR-08",
        price: 5499,
        stock: 6,
        attributes: { size: "UK 8", color: "cobalt" },
      },
      {
        storeId: vizagPendingStore._id,
        name: "G-Shock DW-5600",
        brand: "Casio",
        category: "watches",
        sku: "VZ-DW-5600",
        price: 7495,
        stock: 3,
        attributes: { strap: "resin", color: "black" },
      },
      {
        storeId: bengaluruVerifiedStore._id,
        name: "Air Runner",
        brand: "Nike",
        category: "shoes",
        sku: "NK-AR-08",
        price: 5499,
        stock: 2,
        attributes: { size: "UK 8", color: "obsidian" },
      },
    ];

    for (const spec of productSpecs) {
      await ensureProduct({ spec, counts });
    }

    console.log(
      `Seeded ${connectedDbName}: created users=${counts.created.users}, stores=${counts.created.stores}, products=${counts.created.products}; skipped users=${counts.skipped.users}, stores=${counts.skipped.stores}, products=${counts.skipped.products}.`
    );
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error("Failed to seed demo data:", err.message);
  process.exit(1);
});
