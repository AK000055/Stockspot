import express from "express";
import mongoose from "mongoose";

export function createApp({ bodyLimit = process.env.BODY_LIMIT || "100kb" } = {}) {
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

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Route not found",
      },
    });
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
      return res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Malformed JSON",
        },
      });
    }

    if (err?.type === "entity.too.large" || err?.status === 413) {
      return res.status(413).json({
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: "Request body exceeds size limit",
        },
      });
    }

    console.error("Unhandled server error:", err);
    return res.status(500).json({
      error: {
        code: "INTERNAL_ERROR",
        message: "Something went wrong",
      },
    });
  });

  return app;
}

const app = createApp();
export default app;
