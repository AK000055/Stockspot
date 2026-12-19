import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, "..");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function checkTcpHostPort(host, port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (open) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(open);
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

export async function isPortInUse(port) {
  const [v4, v6] = await Promise.all([
    checkTcpHostPort("127.0.0.1", port),
    checkTcpHostPort("::1", port),
  ]);
  return v4 || v6;
}

export function stopProcessTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null || !child.pid) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      resolve();
    };

    const forceTimer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Ignore already exited child errors.
      }
      done();
    }, 3000);

    child.once("exit", () => {
      clearTimeout(forceTimer);
      done();
    });

    if (process.platform === "win32") {
      execFile("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true }, () => {
        // Wait for child exit event or forceTimer.
      });
    } else {
      try {
        child.kill("SIGTERM");
      } catch {
        clearTimeout(forceTimer);
        done();
      }
    }
  });
}

export async function runBackendPreflight({ rootDir = ROOT_DIR, env = process.env } = {}) {
  const preflightScript = path.join(rootDir, "server", "scripts", "preflight.js");

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [preflightScript, "--print-config"], {
      cwd: path.join(rootDir, "server"),
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      stderr += text;
      process.stderr.write(text);
    });

    child.on("close", (code) => {
      let config = null;
      const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
      const lastLine = lines.at(-1);
      if (lastLine) {
        try {
          config = JSON.parse(lastLine);
        } catch {
          config = null;
        }
      }
      resolve({ ok: code === 0 && Boolean(config), code: code ?? 1, config, stderr });
    });
  });
}

async function waitForBackendHealth({
  port,
  backendChild,
  timeoutMs = 20000,
  pollIntervalMs = 250,
}) {
  const deadline = Date.now() + timeoutMs;
  const healthUrl = `http://127.0.0.1:${port}/api/health`;

  while (Date.now() < deadline) {
    if (backendChild.exitCode !== null || backendChild.signalCode !== null) {
      return {
        ok: false,
        reason: `Backend process exited before becoming healthy (code=${backendChild.exitCode ?? backendChild.signalCode}).`,
      };
    }

    try {
      const response = await fetch(healthUrl, { signal: AbortSignal.timeout(1500) });
      if (response.ok) {
        const data = await response.json().catch(() => null);
        if (data?.status === "ok" && data?.db === "connected" && data?.replicaSet === true) {
          return { ok: true, data };
        }
      }
    } catch {
      // Backend still binding or connecting.
    }

    await sleep(pollIntervalMs);
  }

  return {
    ok: false,
    reason: `Backend health check timed out after ${timeoutMs}ms at ${healthUrl}.`,
  };
}

async function waitForPortListening({
  port,
  child,
  timeoutMs = 20000,
  pollIntervalMs = 250,
}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      return {
        ok: false,
        reason: `Frontend process exited before listening on port ${port} (code=${child.exitCode ?? child.signalCode}).`,
      };
    }
    if (await isPortInUse(port)) {
      return { ok: true };
    }
    await sleep(pollIntervalMs);
  }
  return {
    ok: false,
    reason: `Frontend did not start listening on port ${port} within ${timeoutMs}ms.`,
  };
}

function getBackendLaunchSpec(rootDir) {
  const nodemonBin = path.join(
    rootDir,
    "server",
    "node_modules",
    "nodemon",
    "bin",
    "nodemon.js"
  );
  if (fs.existsSync(nodemonBin)) {
    return {
      command: process.execPath,
      args: [nodemonBin, "--exitcrash", "src/index.js"],
      cwd: path.join(rootDir, "server"),
    };
  }
  return {
    command: process.execPath,
    args: ["src/index.js"],
    cwd: path.join(rootDir, "server"),
  };
}

function getFrontendLaunchSpec(rootDir, clientPort) {
  const viteBin = path.join(rootDir, "client", "node_modules", "vite", "bin", "vite.js");
  return {
    command: process.execPath,
    args: [viteBin, "--port", String(clientPort), "--strictPort", "--clearScreen", "false"],
    cwd: path.join(rootDir, "client"),
  };
}

export async function startDevEnvironment({ rootDir = ROOT_DIR, env = process.env } = {}) {
  console.log("[dev] Validating StockSpot backend environment and MongoDB replica set...");
  const preflight = await runBackendPreflight({ rootDir, env });
  if (!preflight.ok) {
    console.error(
      "[dev] Preflight check failed. Fix the configuration or MongoDB issue above before starting the frontend."
    );
    return { exitCode: 1 };
  }

  const backendPort = Number(preflight.config.port) || 4000;
  const clientPort = Number(env.STOCKSPOT_CLIENT_PORT) || 5173;

  if (await isPortInUse(backendPort)) {
    console.error(
      `[dev] Port ${backendPort} is already in use. Stop the existing StockSpot backend process to avoid duplicate instances.`
    );
    return { exitCode: 1 };
  }

  if (await isPortInUse(clientPort)) {
    console.error(
      `[dev] Port ${clientPort} is already in use. Stop the existing frontend dev server to avoid duplicate instances.`
    );
    return { exitCode: 1 };
  }

  const childEnv = {
    ...env,
    PORT: String(backendPort),
    STOCKSPOT_API_PROXY_TARGET: env.STOCKSPOT_API_PROXY_TARGET || `http://localhost:${backendPort}`,
  };

  const backendSpec = getBackendLaunchSpec(rootDir);
  let backendExited = null;
  const backendChild = spawn(backendSpec.command, backendSpec.args, {
    cwd: backendSpec.cwd,
    env: childEnv,
    stdio: ["ignore", "inherit", "inherit"],
  });
  backendChild.once("exit", (code, signal) => {
    backendExited = { code, signal };
  });

  const health = await waitForBackendHealth({
    port: backendPort,
    backendChild,
    timeoutMs: Number(env.STOCKSPOT_DEV_HEALTH_TIMEOUT_MS) || 30000,
    pollIntervalMs: 150,
  });

  if (!health.ok) {
    console.error(`[dev] ${health.reason} Frontend will not be started.`);
    await stopProcessTree(backendChild);
    return { exitCode: 1 };
  }

  const frontendSpec = getFrontendLaunchSpec(rootDir, clientPort);
  let frontendExited = null;
  const frontendChild = spawn(frontendSpec.command, frontendSpec.args, {
    cwd: frontendSpec.cwd,
    env: childEnv,
    stdio: ["ignore", "inherit", "inherit"],
  });
  frontendChild.once("exit", (code, signal) => {
    frontendExited = { code, signal };
  });

  const frontendReady = await waitForPortListening({
    port: clientPort,
    child: frontendChild,
    timeoutMs: Number(env.STOCKSPOT_DEV_FRONTEND_TIMEOUT_MS) || 30000,
    pollIntervalMs: 150,
  });

  if (!frontendReady.ok) {
    console.error(`[dev] ${frontendReady.reason}`);
    await Promise.all([stopProcessTree(frontendChild), stopProcessTree(backendChild)]);
    return { exitCode: 1 };
  }

  if (backendExited || backendChild.exitCode !== null || backendChild.signalCode !== null) {
    const info = backendExited || { code: backendChild.exitCode, signal: backendChild.signalCode };
    console.error(
      `[dev] Backend process exited unexpectedly (${info.code ?? info.signal}) while starting frontend. Stopping frontend dev server...`
    );
    await Promise.all([stopProcessTree(frontendChild), stopProcessTree(backendChild)]);
    return { exitCode: 1 };
  }

  console.log(
    `[dev] StockSpot running cleanly: API http://localhost:${backendPort} | UI http://localhost:${clientPort}`
  );

  return new Promise((resolve) => {
    let shuttingDown = false;

    const cleanupAndExit = async (exitCode, reason) => {
      if (shuttingDown) return;
      shuttingDown = true;

      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);

      if (reason) {
        console.error(reason);
      }

      if (exitCode === 0) {
        // Give child processes a brief window to finish graceful SIGINT/SIGTERM handling on Ctrl+C.
        await Promise.race([
          Promise.all([
            backendChild.exitCode !== null
              ? Promise.resolve()
              : new Promise((r) => backendChild.once("exit", r)),
            frontendChild.exitCode !== null
              ? Promise.resolve()
              : new Promise((r) => frontendChild.once("exit", r)),
          ]),
          sleep(1200),
        ]);
      }

      await Promise.all([stopProcessTree(frontendChild), stopProcessTree(backendChild)]);
      resolve({ exitCode });
    };

    const onSignal = (signal) => {
      console.log(`[dev] Received ${signal}. Shutting down backend and frontend...`);
      void cleanupAndExit(0);
    };

    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);

    if (backendExited || backendChild.exitCode !== null || backendChild.signalCode !== null) {
      const info = backendExited || { code: backendChild.exitCode, signal: backendChild.signalCode };
      void cleanupAndExit(
        1,
        `[dev] Backend process exited unexpectedly (${info.code ?? info.signal}). Stopping frontend dev server...`
      );
      return;
    }

    if (frontendExited || frontendChild.exitCode !== null || frontendChild.signalCode !== null) {
      const info = frontendExited || {
        code: frontendChild.exitCode,
        signal: frontendChild.signalCode,
      };
      void cleanupAndExit(
        1,
        `[dev] Frontend process exited unexpectedly (${info.code ?? info.signal}). Stopping backend server...`
      );
      return;
    }

    backendChild.once("exit", (code, signal) => {
      if (shuttingDown) return;
      void cleanupAndExit(
        1,
        `[dev] Backend process exited unexpectedly (${code ?? signal}). Stopping frontend dev server...`
      );
    });

    frontendChild.once("exit", (code, signal) => {
      if (shuttingDown) return;
      void cleanupAndExit(
        1,
        `[dev] Frontend process exited unexpectedly (${code ?? signal}). Stopping backend server...`
      );
    });
  });
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const result = await startDevEnvironment();
  process.exit(result.exitCode);
}
