import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { connectDB } from "../config/db.js";
import { ROOT_ENV_PATH, getEnvSourceDescription, validateEnv } from "../config/env.js";
import { runPreflight } from "../../scripts/preflight.js";
import { isPortInUse, startDevEnvironment } from "../../../scripts/dev.mjs";
import { connectTestDB } from "./testEnv.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const SYNTHETIC_HEX_KEY = "0123456789abcdef".repeat(4);
const SYNTHETIC_JWT_SECRET = "synthetic_test_jwt_secret_minimum_32_characters_long";

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function makeTempDevFixture({ crashAfterReadyMs = null, crashAfterClientRequests = false } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stockspot-dev-test-"));
  const serverDir = path.join(tmpDir, "server");
  const serverScriptsDir = path.join(serverDir, "scripts");
  const serverSrcDir = path.join(serverDir, "src");
  const viteBinDir = path.join(tmpDir, "client", "node_modules", "vite", "bin");

  fs.mkdirSync(serverScriptsDir, { recursive: true });
  fs.mkdirSync(serverSrcDir, { recursive: true });
  fs.mkdirSync(viteBinDir, { recursive: true });
  fs.writeFileSync(path.join(tmpDir, "package.json"), JSON.stringify({ type: "module" }));

  fs.writeFileSync(
    path.join(serverScriptsDir, "preflight.js"),
    `const port = Number(process.env.PORT) || 4000;
console.log(JSON.stringify({ port, envSource: "synthetic-fixture" }));
`
  );

  fs.writeFileSync(
    path.join(serverSrcDir, "index.js"),
    `import http from "node:http";
const port = Number(process.env.PORT) || 4000;
const crashAfterReadyMs = ${crashAfterReadyMs === null ? "null" : Number(crashAfterReadyMs)};
const server = http.createServer((req, res) => {
  if (req.url === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", db: "connected", replicaSet: true }));
    return;
  }
  if (req.url === "/trigger-crash") {
    res.writeHead(200);
    res.end("crashing");
    setTimeout(() => process.exit(1), 20);
    return;
  }
  res.writeHead(404);
  res.end();
});
server.listen(port, "127.0.0.1", () => {
  if (crashAfterReadyMs !== null) {
    setTimeout(() => {
      process.exit(1);
    }, crashAfterReadyMs);
  }
});
`
  );

  fs.writeFileSync(
    path.join(viteBinDir, "vite.js"),
    `import http from "node:http";
const portIdx = process.argv.indexOf("--port");
const port = portIdx >= 0 ? Number(process.argv[portIdx + 1]) : 5173;
const backendUrl = process.env.STOCKSPOT_API_PROXY_TARGET || "http://127.0.0.1:4000";
const crashAfterClientRequests = ${Boolean(crashAfterClientRequests)};
const server = http.createServer((_req, res) => {
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end("<html><title>StockSpot</title></html>");
});
server.listen(port, "127.0.0.1", () => {
  if (crashAfterClientRequests) {
    setTimeout(() => {
      fetch(backendUrl + "/trigger-crash").catch(() => {});
    }, 350);
  }
});
setInterval(() => {}, 10000);
`
  );

  return tmpDir;
}

describe("Startup Configuration, DB Readiness, and Orchestration Reliability", () => {
  const tempDirs = [];
  const serversToClose = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    while (serversToClose.length > 0) {
      const srv = serversToClose.pop();
      await new Promise((resolve) => srv.close(() => resolve()));
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  it("validates TOTP_ENC_KEY strictly for missing, invalid, and valid 64-hex keys", async () => {
    expect(getEnvSourceDescription()).toBe(ROOT_ENV_PATH);

    const baseEnv = {
      NODE_ENV: "development",
      MONGODB_URI: "mongodb://127.0.0.1:27017/synthetic_db?replicaSet=rs0",
      JWT_SECRET: SYNTHETIC_JWT_SECRET,
    };

    expect(() => validateEnv({ ...baseEnv, TOTP_ENC_KEY: "" })).toThrow(
      /Missing required environment variable: TOTP_ENC_KEY/
    );

    expect(() => validateEnv({ ...baseEnv, TOTP_ENC_KEY: "not-a-valid-hex-key" })).toThrow(
      /must be a 64-character hex string \(32 bytes\)/
    );

    await expect(
      runPreflight({ checkDb: false, rawEnv: { ...baseEnv, TOTP_ENC_KEY: "" } })
    ).rejects.toThrow(/Missing required environment variable: TOTP_ENC_KEY/);

    const validConfig = await runPreflight({
      checkDb: false,
      rawEnv: { ...baseEnv, TOTP_ENC_KEY: SYNTHETIC_HEX_KEY },
    });
    expect(validConfig.TOTP_ENC_KEY).toBe(SYNTHETIC_HEX_KEY);
    expect(validConfig.PORT).toBe(4000);
  });

  it("outputs only variable configured booleans and never secret values on preflight --print-config", async () => {
    const child = spawn(
      process.execPath,
      [path.join(REPO_ROOT, "server", "scripts", "preflight.js"), "--env-only", "--print-config"],
      {
        cwd: path.join(REPO_ROOT, "server"),
        env: {
          ...process.env,
          NODE_ENV: "development",
          PORT: "4123",
          MONGODB_URI: "mongodb://127.0.0.1:27017/synthetic_db?replicaSet=rs0",
          JWT_SECRET: SYNTHETIC_JWT_SECRET,
          TOTP_ENC_KEY: SYNTHETIC_HEX_KEY,
        },
        stdio: ["ignore", "pipe", "pipe"],
      }
    );

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });

    const code = await new Promise((resolve) => child.on("close", resolve));
    expect(code).toBe(0);
    expect(stderr).toBe("");
    expect(stdout).not.toContain(SYNTHETIC_HEX_KEY);
    expect(stdout).not.toContain(SYNTHETIC_JWT_SECRET);
    expect(stdout).not.toContain("mongodb://");

    const parsed = JSON.parse(stdout.trim());
    expect(parsed).toEqual({
      port: 4123,
      envSource: ROOT_ENV_PATH,
      configured: {
        MONGODB_URI: true,
        JWT_SECRET: true,
        TOTP_ENC_KEY: true,
      },
    });
  });

  it("fails backend entry startup cleanly without printing secrets when TOTP_ENC_KEY is missing", async () => {
    const child = spawn(process.execPath, [path.join(REPO_ROOT, "server", "src", "index.js")], {
      cwd: path.join(REPO_ROOT, "server"),
      env: {
        ...process.env,
        NODE_ENV: "development",
        TOTP_ENC_KEY: "",
        JWT_SECRET: SYNTHETIC_JWT_SECRET,
        MONGODB_URI: "mongodb://127.0.0.1:27017/synthetic_db?replicaSet=rs0",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });

    const code = await new Promise((resolve) => child.on("close", resolve));
    expect(code).toBe(1);
    expect(stderr).toContain("TOTP_ENC_KEY");
    expect(stderr).toContain(ROOT_ENV_PATH);
    expect(stdout + stderr).not.toContain(SYNTHETIC_JWT_SECRET);
  });

  it("prevents Vite dev server from starting when backend preflight fails on TOTP_ENC_KEY", async () => {
    const freeBackendPort = await getFreePort();
    const freeClientPort = await getFreePort();

    const child = spawn(process.execPath, [path.join(REPO_ROOT, "scripts", "dev.mjs")], {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        NODE_ENV: "development",
        PORT: String(freeBackendPort),
        STOCKSPOT_CLIENT_PORT: String(freeClientPort),
        TOTP_ENC_KEY: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });

    const code = await new Promise((resolve) => child.on("close", resolve));
    expect(code).toBe(1);
    expect(stderr).toContain("TOTP_ENC_KEY");
    expect(await isPortInUse(freeClientPort)).toBe(false);
    expect(await isPortInUse(freeBackendPort)).toBe(false);
  });

  it("terminates frontend dev server immediately if backend exits unexpectedly mid-run", async () => {
    const fixtureRoot = makeTempDevFixture({ crashAfterReadyMs: 350 });
    tempDirs.push(fixtureRoot);

    const backendPort = await getFreePort();
    const clientPort = await getFreePort();

    const result = await startDevEnvironment({
      rootDir: fixtureRoot,
      env: {
        ...process.env,
        NODE_ENV: "development",
        PORT: String(backendPort),
        STOCKSPOT_CLIENT_PORT: String(clientPort),
      },
    });

    expect(result.exitCode).toBe(1);
    expect(await isPortInUse(clientPort)).toBe(false);
    expect(await isPortInUse(backendPort)).toBe(false);
  }, 15000);

  it("terminates active frontend server after full startup if backend crashes later", async () => {
    const fixtureRoot = makeTempDevFixture({ crashAfterClientRequests: true });
    tempDirs.push(fixtureRoot);

    const backendPort = await getFreePort();
    const clientPort = await getFreePort();

    const result = await startDevEnvironment({
      rootDir: fixtureRoot,
      env: {
        ...process.env,
        NODE_ENV: "development",
        PORT: String(backendPort),
        STOCKSPOT_CLIENT_PORT: String(clientPort),
      },
    });

    expect(result.exitCode).toBe(1);
    expect(await isPortInUse(clientPort)).toBe(false);
    expect(await isPortInUse(backendPort)).toBe(false);
  }, 15000);

  it("rejects duplicate dev startup when target ports are already bound", async () => {
    const fixtureRoot = makeTempDevFixture();
    tempDirs.push(fixtureRoot);

    const occupiedServer = http.createServer((_req, res) => {
      res.writeHead(200);
      res.end();
    });
    serversToClose.push(occupiedServer);

    await new Promise((resolve) => occupiedServer.listen(0, "127.0.0.1", resolve));
    const occupiedPort = occupiedServer.address().port;
    const freeClientPort = await getFreePort();

    const result = await startDevEnvironment({
      rootDir: fixtureRoot,
      env: {
        ...process.env,
        NODE_ENV: "development",
        PORT: String(occupiedPort),
        STOCKSPOT_CLIENT_PORT: String(freeClientPort),
      },
    });

    expect(result.exitCode).toBe(1);
    expect(await isPortInUse(freeClientPort)).toBe(false);
  });

  it("fails fast with DATABASE_UNAVAILABLE and redacted URI when MongoDB is unreachable", async () => {
    const unusedPort = await getFreePort();
    const secretUser = "audit_user";
    const secretPassword = "audit_password_never_logged";
    const uri = `mongodb://${secretUser}:${secretPassword}@127.0.0.1:${unusedPort}/unreachable_test?replicaSet=rs0`;

    let caught = null;
    try {
      await connectDB(uri, { serverSelectionTimeoutMS: 200 });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeTruthy();
    expect(caught.code).toBe("DATABASE_UNAVAILABLE");
    expect(caught.message).toContain(`127.0.0.1:${unusedPort}/unreachable_test`);
    expect(caught.message).not.toContain(secretUser);
    expect(caught.message).not.toContain(secretPassword);
  });

  it("rejects standalone MongoDB without a replica set cleanly with REPLICA_SET_REQUIRED", async () => {
    vi.spyOn(mongoose, "connect").mockResolvedValueOnce(mongoose);
    const disconnectSpy = vi.spyOn(mongoose, "disconnect").mockResolvedValueOnce();

    const fakeConnection = {
      db: {
        admin: () => ({
          command: async () => ({ ok: 1 }),
        }),
      },
    };
    const originalDbDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, "db");
    Object.defineProperty(mongoose.connection, "db", {
      configurable: true,
      get: () => fakeConnection.db,
    });

    let caught = null;
    try {
      await connectDB("mongodb://127.0.0.1:27017/standalone_check_test");
    } catch (err) {
      caught = err;
    } finally {
      if (originalDbDescriptor) {
        Object.defineProperty(mongoose.connection, "db", originalDbDescriptor);
      } else {
        delete mongoose.connection.db;
      }
    }

    expect(caught).toBeTruthy();
    expect(caught.code).toBe("REPLICA_SET_REQUIRED");
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });

  it("returns 503 DATABASE_UNAVAILABLE for /api/health and non-health API routes when DB is disconnected and 200 when connected", async () => {
    await connectTestDB();
    const app = createApp();

    const healthyHealthRes = await request(app).get("/api/health");
    expect(healthyHealthRes.status).toBe(200);
    expect(healthyHealthRes.body).toEqual({
      status: "ok",
      db: "connected",
      replicaSet: true,
    });

    const healthySearchRes = await request(app).get("/api/products/search?inStockOnly=false");
    expect(healthySearchRes.status).toBe(200);

    await mongoose.disconnect();

    const disconnectedHealthRes = await request(app).get("/api/health");
    expect(disconnectedHealthRes.status).toBe(503);
    expect(disconnectedHealthRes.body).toEqual({
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection is not ready. Please try again shortly.",
      },
    });

    const disconnectedApiRes = await request(app).get("/api/products/search?inStockOnly=false");
    expect(disconnectedApiRes.status).toBe(503);
    expect(disconnectedApiRes.body).toEqual({
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection is not ready. Please try again shortly.",
      },
    });

    await connectTestDB();
  });
});
