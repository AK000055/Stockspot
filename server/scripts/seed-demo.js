import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { hashPassword } from "../src/services/authService.js";
import User from "../src/models/User.js";
import Store from "../src/models/Store.js";
import Product from "../src/models/Product.js";
import Reservation from "../src/models/Reservation.js";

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

async function run() {
  if (process.env.STOCKSPOT_SEED_CONFIRM !== "yes") {
    console.error("Refusing to seed: set STOCKSPOT_SEED_CONFIRM=yes to confirm seeding.");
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

    const demoEmail = "demo.admin@stockspot.local";
    const demoPassword = process.env.DEMO_ADMIN_PASSWORD || "DemoPass#2026";
    const passwordHash = await hashPassword(demoPassword);

    const existingUser = await User.findOne({ email: demoEmail });
    if (existingUser) {
      const existingStores = await Store.find({ createdBy: existingUser._id }, { _id: 1 });
      const storeIds = existingStores.map((s) => s._id);
      if (storeIds.length > 0) {
        await Reservation.deleteMany({ storeId: { $in: storeIds } });
        await Product.deleteMany({ storeId: { $in: storeIds } });
        await Store.deleteMany({ _id: { $in: storeIds } });
      }
      await User.deleteOne({ _id: existingUser._id });
    }

    const admin = await User.create({
      name: "Demo Store Admin",
      email: demoEmail,
      passwordHash,
      role: "store_admin",
    });

    const [indiranagarStore, mallStore, mumbaiStore] = await Store.create([
      {
        createdBy: admin._id,
        name: "Metro Kicks Indiranagar",
        city: "Bengaluru",
        pinCode: "560038",
        mallName: null,
        address: "100 Feet Road, HAL 2nd Stage",
        phone: "9880011223",
      },
      {
        createdBy: admin._id,
        name: "Horology Corner",
        city: "Bengaluru",
        pinCode: "560055",
        mallName: "Orion Mall",
        address: "Brigade Gateway, Rajajinagar",
        phone: "9880044556",
      },
      {
        createdBy: admin._id,
        name: "Colaba Travel & Style",
        city: "Mumbai",
        pinCode: "400001",
        mallName: null,
        address: "Shahid Bhagat Singh Road, Colaba",
        phone: "9820077889",
      },
    ]);

    const products = await Product.create([
      {
        storeId: indiranagarStore._id,
        name: "Air Runner",
        brand: "Nike",
        category: "shoes",
        sku: "NK-AR-08",
        price: 5499,
        stock: 2,
        attributes: { size: "UK 8", color: "obsidian" },
      },
      {
        storeId: indiranagarStore._id,
        name: "Air Runner",
        brand: "Nike",
        category: "shoes",
        sku: "NK-AR-09",
        price: 5499,
        stock: 12,
        attributes: { size: "UK 9", color: "chalk" },
      },
      {
        storeId: indiranagarStore._id,
        name: "Trail Stride 4",
        brand: "Asics",
        category: "shoes",
        sku: "AS-TS-10",
        price: 7999,
        stock: 0,
        attributes: { size: "UK 10", surface: "trail" },
      },
      {
        storeId: mallStore._id,
        name: "G-Shock GA-2100",
        brand: "Casio",
        category: "watches",
        sku: "CS-2100-BK",
        price: 9295,
        stock: 1,
        attributes: { strap: "resin", color: "stealth black", water_resistance: "200m" },
      },
      {
        storeId: mallStore._id,
        name: "Chrono Steel 40",
        brand: "Titan",
        category: "watches",
        sku: "TT-CS-40",
        price: 11499,
        stock: 8,
        attributes: { strap: "stainless steel", dial: "emerald" },
      },
      {
        storeId: mallStore._id,
        name: "Linen Resort Shirt",
        brand: "Fabindia",
        category: "clothing",
        sku: "FB-LRS-M",
        price: 2499,
        stock: 15,
        attributes: { size: "M", fabric: "linen", color: "sand" },
      },
      {
        storeId: mumbaiStore._id,
        name: "Merino Crew Sweater",
        brand: "Uniqlo",
        category: "clothing",
        sku: "UQ-MCS-L",
        price: 3990,
        stock: 2,
        attributes: { size: "L", material: "merino wool", color: "navy" },
      },
      {
        storeId: mumbaiStore._id,
        name: "Proxis Spinner 69cm",
        brand: "Samsonite",
        category: "luggage",
        sku: "SM-PX-69",
        price: 24500,
        stock: 1,
        attributes: { capacity: "75L", shell: "polypropylene", color: "petrol" },
      },
      {
        storeId: mumbaiStore._id,
        name: "Transit Cabin Tote",
        brand: "American Tourister",
        category: "luggage",
        sku: "AT-TCT-38",
        price: 6899,
        stock: 18,
        attributes: { capacity: "38L", cabin_ok: "yes" },
      },
    ]);

    console.log(
      `Seeded demo data into ${connectedDbName}: 1 admin (${admin.email}), 3 stores, ${products.length} products.`
    );
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error("Failed to seed demo data:", err.message);
  process.exit(1);
});
