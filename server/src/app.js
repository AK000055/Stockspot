import express from "express";
import mongoose from "mongoose";
import { createAuthRateLimiters } from "./middleware/rateLimit.js";
import { createAuthRouter } from "./routes/authRoutes.js";
import { createAdminRouter } from "./routes/adminRoutes.js";
import { createStoreRouter } from "./routes/storeRoutes.js";
import { createProductRouter } from "./routes/productRoutes.js";
import { createReservationRouter } from "./routes/reservationRoutes.js";
import { notFoundHandler, errorHandler } from "./middleware/errorHandler.js";

export function createApp({
  bodyLimit = process.env.BODY_LIMIT || "100kb",
  rateLimiters = createAuthRateLimiters(),
  setupExtraRoutes,
} = {}) {
  const app = express();

  app.disable("x-powered-by");

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  app.use(express.json({ limit: bodyLimit }));

  app.get("/api/health", async (_req, res, next) => {
    try {
      if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
        return res.status(500).json({
          error: {
            code: "INTERNAL_ERROR",
            message: "Something went wrong",
          },
        });
      }

      let timer;
      const hello = await Promise.race([
        mongoose.connection.db.admin().command({ hello: 1 }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Health check DB timeout")), 2000);
        }),
      ]).finally(() => clearTimeout(timer));
      const replicaSet = Boolean(hello.setName) || hello.msg === "isdbgrid";

      if (!replicaSet) {
        return res.status(500).json({
          error: {
            code: "INTERNAL_ERROR",
            message: "Something went wrong",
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

  app.use("/api/auth", createAuthRouter(rateLimiters));
  app.use("/api/admin", createAdminRouter());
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
