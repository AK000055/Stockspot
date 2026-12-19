import { rateLimit, MemoryStore } from "express-rate-limit";

function parsePositiveInt(raw, fallback) {
  if (raw === undefined || raw === "") {
    return fallback;
  }
  const parsed = Number.parseInt(String(raw).trim(), 10);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback;
}

function createAuthLimiter({ windowMs, limit, store }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    store,
    handler(_req, res) {
      return res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many attempts. Try again later.",
        },
      });
    },
  });
}

export function createAuthRateLimiters({
  loginLimit = parsePositiveInt(process.env.AUTH_LOGIN_LIMIT, 10),
  signupLimit = parsePositiveInt(process.env.AUTH_SIGNUP_LIMIT, 5),
  mfaLimit = parsePositiveInt(process.env.AUTH_MFA_LIMIT, 10),
  windowMinutes = parsePositiveInt(process.env.AUTH_WINDOW_MINUTES, 15),
} = {}) {
  const windowMs = windowMinutes * 60 * 1000;
  const loginStore = new MemoryStore();
  const signupStore = new MemoryStore();
  const mfaStore = new MemoryStore();

  const loginLimiter = createAuthLimiter({
    windowMs,
    limit: loginLimit,
    store: loginStore,
  });

  const signupLimiter = createAuthLimiter({
    windowMs,
    limit: signupLimit,
    store: signupStore,
  });

  const mfaLimiter = createAuthLimiter({
    windowMs,
    limit: mfaLimit,
    store: mfaStore,
  });

  async function resetAll() {
    await Promise.all([loginStore.resetAll(), signupStore.resetAll(), mfaStore.resetAll()]);
  }

  function shutdown() {
    loginStore.shutdown();
    signupStore.shutdown();
    mfaStore.shutdown();
  }

  return {
    loginLimiter,
    signupLimiter,
    mfaLimiter,
    resetAll,
    shutdown,
  };
}
