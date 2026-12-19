import mongoose from "mongoose";
import env from "./config/env.js";
import { connectDB } from "./config/db.js";
import { createApp } from "./app.js";
import { startExpirySweep } from "./jobs/expirySweep.js";

const app = createApp({ bodyLimit: env.BODY_LIMIT });
let server;
let stopSweep;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}. Shutting down gracefully...`);

  try {
    if (stopSweep) {
      stopSweep();
      stopSweep = null;
    }
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      console.log("HTTP server closed.");
    }
    await mongoose.connection.close();
    console.log("Database connection closed.");
    process.exit(0);
  } catch (err) {
    console.error("Error during shutdown:", err);
    process.exit(1);
  }
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

async function start() {
  try {
    await connectDB(env.MONGODB_URI);
    stopSweep = startExpirySweep({
      intervalMs: env.EXPIRY_SWEEP_INTERVAL_MS,
      batchSize: env.EXPIRY_BATCH_SIZE,
    });
    server = app.listen(env.PORT, () => {
      console.log(`StockSpot server listening on port ${env.PORT}`);
    });
    server.on("error", (err) => {
      console.error(`Failed to bind HTTP server on port ${env.PORT}: ${err.message}`);
      process.exit(1);
    });
  } catch (err) {
    console.error("Failed to start StockSpot server:", err.message);
    process.exit(1);
  }
}

start();
