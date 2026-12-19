import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../app.js";
import { connectTestDB } from "./testEnv.js";

describe("Health, global security headers, CORS, and error mapping", () => {
  const app = createApp({
    corsOrigins: "http://localhost:5173",
    setupExtraRoutes(instance) {
      instance.get("/api/test-unexpected-failure", () => {
        throw new Error("internal database connection string leak test");
      });
    },
  });

  beforeAll(async () => {
    await connectTestDB();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });

  it("returns 200 ok with replicaSet status and global security headers", async () => {
    const res = await request(app).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: "ok",
      db: "connected",
      replicaSet: true,
    });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("sets CORS headers only for configured origins and ignores unconfigured origins", async () => {
    const allowed = await request(app)
      .options("/api/health")
      .set("Origin", "http://localhost:5173");

    expect(allowed.status).toBe(204);
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:5173");

    const blocked = await request(app)
      .get("/api/health")
      .set("Origin", "https://evil.example.com");

    expect(blocked.status).toBe(200);
    expect(blocked.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("returns 503 DATABASE_UNAVAILABLE with sanitized message when database connection or replica-set readiness is lost", async () => {
    await mongoose.disconnect();
    try {
      const disconnectedRes = await request(app).get("/api/health");

      expect(disconnectedRes.status).toBe(503);
      expect(disconnectedRes.body).toEqual({
        error: {
          code: "DATABASE_UNAVAILABLE",
          message: "Database connection is not ready. Please try again shortly.",
        },
      });
    } finally {
      await connectTestDB();
    }

    const adminSpy = vi.spyOn(mongoose.connection.db, "admin").mockReturnValueOnce({
      command: async () => ({ ok: 1 }),
    });
    const noReplicaRes = await request(app).get("/api/health");
    expect(adminSpy).toHaveBeenCalledTimes(1);
    expect(noReplicaRes.status).toBe(503);
    expect(noReplicaRes.body).toEqual({
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Database replica set is not ready. Please try again shortly.",
      },
    });

    const networkErr = new Error("topology closed mongodb://user:secret@host/db");
    networkErr.name = "MongoNetworkError";
    vi.spyOn(mongoose.connection.db, "admin").mockReturnValueOnce({
      command: async () => {
        throw networkErr;
      },
    });
    const networkLostRes = await request(app).get("/api/health");
    expect(networkLostRes.status).toBe(503);
    expect(networkLostRes.body).toEqual({
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection is not ready. Please try again shortly.",
      },
    });
    expect(JSON.stringify(networkLostRes.body)).not.toContain("secret");
  });

  it("returns 500 INTERNAL_ERROR without leaking details for genuine unexpected application failures", async () => {
    const unexpectedErr = new Error("Unexpected internal bug: secret=topsecret");
    vi.spyOn(mongoose.connection.db, "admin").mockReturnValueOnce({
      command: async () => {
        throw unexpectedErr;
      },
    });

    const healthBugRes = await request(app).get("/api/health");
    expect(healthBugRes.status).toBe(500);
    expect(healthBugRes.body).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "Something went wrong",
      },
    });
    expect(JSON.stringify(healthBugRes.body)).not.toContain("DATABASE_UNAVAILABLE");
    expect(JSON.stringify(healthBugRes.body)).not.toContain("topsecret");

    const routeBugRes = await request(app).get("/api/test-unexpected-failure");
    expect(routeBugRes.status).toBe(500);
    expect(routeBugRes.body).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "Something went wrong",
      },
    });
    expect(JSON.stringify(routeBugRes.body)).not.toContain("connection string");
  });

  it("returns 413 PAYLOAD_TOO_LARGE on oversized request bodies and 400 on malformed JSON", async () => {
    const smallLimitApp = createApp({ bodyLimit: "100b" });

    const oversized = await request(smallLimitApp)
      .post("/api/health")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ padding: "x".repeat(200) }));

    expect(oversized.status).toBe(413);
    expect(oversized.body).toEqual({
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body exceeds size limit",
      },
    });

    const malformed = await request(smallLimitApp)
      .post("/api/health")
      .set("Content-Type", "application/json")
      .send("{bad json");

    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({
      error: {
        code: "VALIDATION_ERROR",
        message: "Malformed JSON",
      },
    });
  });

  it("returns 404 NOT_FOUND for unknown routes", async () => {
    const res = await request(app).get("/api/does-not-exist");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Route not found",
      },
    });
  });
});
