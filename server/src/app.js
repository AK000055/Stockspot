import express from "express";
import mongoose from "mongoose";
import { createAuthRateLimiters } from "./middleware/rateLimit.js";
import { createAuthRouter } from "./routes/authRoutes.js";
import { createAdminRouter } from "./routes/adminRoutes.js";
import { createStoreRouter } from "./routes/storeRoutes.js";
import { createProductRouter } from "./routes/productRoutes.js";
import { createReservationRouter } from "./routes/reservationRoutes.js";
import { createCustomerRouter } from "./routes/customerRoutes.js";
import { notFoundHandler, errorHandler } from "./middleware/errorHandler.js";

function isDatabaseReadinessError(err) {
  if (!err) {
    return false;
  }
  if (err.code === "DATABASE_UNAVAILABLE" || err.code === "HEALTH_DB_TIMEOUT") {
    return true;
  }
  if (typeof err.name === "string" && err.name.startsWith("Mongo")) {
    return true;
  }
  return ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EPIPE"].includes(err.code);
}

const DB_UNAVAILABLE_PAYLOAD = {
  error: {
    code: "DATABASE_UNAVAILABLE",
    message: "Database connection is not ready. Please try again shortly.",
  },
};

export function createApp({
  bodyLimit = process.env.BODY_LIMIT || "100kb",
  corsOrigins = process.env.CORS_ORIGIN || "",
  rateLimiters = createAuthRateLimiters(),
  setupExtraRoutes,
} = {}) {
  const app = express();
  const allowedOrigins = new Set(
    String(corsOrigins)
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean)
  );

  app.disable("x-powered-by");

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");

    const origin = req.get("origin");
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      if (req.method === "OPTIONS") {
        return res.status(204).end();
      }
    }

    return next();
  });

  app.use(express.json({ limit: bodyLimit }));

  app.get("/api/health", async (_req, res, next) => {
    try {
      if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
        return res.status(503).json(DB_UNAVAILABLE_PAYLOAD);
      }

      let timer;
      let hello;
      try {
        hello = await Promise.race([
          mongoose.connection.db.admin().command({ hello: 1 }),
          new Promise((_, reject) => {
            const timeoutErr = new Error("Health check DB timeout");
            timeoutErr.code = "HEALTH_DB_TIMEOUT";
            timer = setTimeout(() => reject(timeoutErr), 2000);
          }),
        ]).finally(() => clearTimeout(timer));
      } catch (err) {
        if (isDatabaseReadinessError(err)) {
          return res.status(503).json(DB_UNAVAILABLE_PAYLOAD);
        }
        return next(err);
      }

      const replicaSet = Boolean(hello?.setName) || hello?.msg === "isdbgrid";

      if (!replicaSet) {
        return res.status(503).json({
          error: {
            code: "DATABASE_UNAVAILABLE",
            message: "Database replica set is not ready. Please try again shortly.",
          },
        });
      }

      return res.status(200).json({
        status: "ok",
        db: "connected",
        replicaSet: true,
      });
    } catch (err) {
      return next(err);
    }
  });

  app.use("/api", (_req, res, next) => {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
      return res.status(503).json(DB_UNAVAILABLE_PAYLOAD);
    }
    return next();
  });

  app.use("/api/auth", createAuthRouter(rateLimiters));
  app.use("/api/admin", createAdminRouter());
  app.use("/api/customers", createCustomerRouter());
  app.use("/api/stores", createStoreRouter());
  app.use("/api/products", createProductRouter());
  app.use("/api/reservations", createReservationRouter());

  if (typeof setupExtraRoutes === "function") {
    setupExtraRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();
export default app;
