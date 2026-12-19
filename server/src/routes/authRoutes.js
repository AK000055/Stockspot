import { Router } from "express";
import mongoose from "mongoose";
import User from "../models/User.js";
import { now } from "../config/clock.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validateBody, validateEmptyBody } from "../middleware/validate.js";
import {
  hashPassword,
  verifyPassword,
  signToken,
  signMfaToken,
  verifyMfaToken,
} from "../services/authService.js";
import {
  encryptTotpSecret,
  decryptTotpSecret,
  generateTotpSetup,
  verifyTotpCode,
  generateRecoveryCodes,
  matchRecoveryCode,
} from "../services/totpService.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOTP_CODE_REGEX = /^\d{6}$/;
const MAX_TOTP_FAILURES = 5;
const TOTP_LOCK_MS = 15 * 60 * 1000;

const signupSchema = {
  name: {
    type: "string",
    required: true,
    minLength: 2,
    maxLength: 80,
  },
  email: {
    type: "string",
    required: true,
    lowercase: true,
    maxLength: 254,
    pattern: EMAIL_REGEX,
    patternMessage: "email must be a valid email address",
  },
  password: {
    type: "string",
    required: true,
    trim: false,
    minLength: 8,
    maxBytes: 72,
  },
};

const loginSchema = {
  email: {
    type: "string",
    required: true,
    lowercase: true,
    maxLength: 254,
    pattern: EMAIL_REGEX,
    patternMessage: "email must be a valid email address",
  },
  password: {
    type: "string",
    required: true,
    trim: false,
    minLength: 1,
  },
};

const updateMeSchema = {
  name: {
    type: "string",
    required: true,
    minLength: 2,
    maxLength: 80,
  },
};

const totpCodeSchema = {
  code: {
    type: "string",
    required: true,
    pattern: TOTP_CODE_REGEX,
    patternMessage: "code must be a 6-digit authenticator code",
  },
};

const totpVerifySchema = {
  mfaToken: {
    type: "string",
    required: true,
    minLength: 10,
  },
  code: {
    type: "string",
    required: false,
    pattern: TOTP_CODE_REGEX,
    patternMessage: "code must be a 6-digit authenticator code",
  },
  recoveryCode: {
    type: "string",
    required: false,
    minLength: 6,
    maxLength: 24,
  },
};

const totpDisableSchema = {
  password: {
    type: "string",
    required: true,
    trim: false,
    minLength: 1,
  },
  code: {
    type: "string",
    required: false,
    pattern: TOTP_CODE_REGEX,
    patternMessage: "code must be a 6-digit authenticator code",
  },
  recoveryCode: {
    type: "string",
    required: false,
    minLength: 6,
    maxLength: 24,
  },
};

function formatAuthUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

function formatProfileUser(user) {
  return {
    ...formatAuthUser(user),
    totpEnabled: Boolean(user.totpEnabled),
  };
}

function sendInvalidCredentials(res) {
  return res.status(401).json({
    error: {
      code: "UNAUTHORIZED",
      message: "Invalid email or password",
    },
  });
}

async function handleSignupWithRole(req, res, next, role) {
  try {
    const { name, email, password } = req.body;
    const passwordHash = await hashPassword(password);

    const user = await User.create({
      name,
      email,
      passwordHash,
      role,
    });

    const token = signToken(user);
    return res.status(201).json({
      token,
      user: formatAuthUser(user),
    });
  } catch (err) {
    if (err?.name === "PasswordTooLongError") {
      return res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed",
          details: [{ field: "password", message: "password must be at most 72 bytes" }],
        },
      });
    }
    return next(err);
  }
}

async function recordFailedTotpAttempt(user) {
  const attempts = (user.totpFailedAttempts || 0) + 1;
  user.totpFailedAttempts = attempts;
  if (attempts >= MAX_TOTP_FAILURES) {
    user.totpLockedUntil = new Date(now() + TOTP_LOCK_MS);
  }
  await user.save();
}

export function createAuthRouter({ loginLimiter, signupLimiter, mfaLimiter }) {
  const router = Router();
  const effectiveMfaLimiter = mfaLimiter || loginLimiter;

  // Store admin signup (existing route) & Customer signup (isolated customer role)
  router.post("/signup", signupLimiter, validateBody(signupSchema), (req, res, next) =>
    handleSignupWithRole(req, res, next, "store_admin")
  );

  router.post(
    "/customer/signup",
    signupLimiter,
    validateBody(signupSchema),
    (req, res, next) => handleSignupWithRole(req, res, next, "customer")
  );

  router.post(
    "/customer/login",
    loginLimiter,
    validateBody(loginSchema),
    async (req, res, next) => {
      try {
        const { email, password } = req.body;
        if (Buffer.byteLength(password, "utf8") > 72) {
          return sendInvalidCredentials(res);
        }

        const user = await User.findOne({ email }).select("+passwordHash");
        if (!user || user.role !== "customer") {
          return sendInvalidCredentials(res);
        }

        const isMatch = await verifyPassword(password, user.passwordHash);
        if (!isMatch) {
          return sendInvalidCredentials(res);
        }

        const token = signToken(user);
        return res.status(200).json({
          token,
          user: formatAuthUser(user),
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post("/login", loginLimiter, validateBody(loginSchema), async (req, res, next) => {
    try {
      const { email, password } = req.body;
      if (Buffer.byteLength(password, "utf8") > 72) {
        return sendInvalidCredentials(res);
      }

      const user = await User.findOne({ email }).select("+passwordHash");
      if (!user || user.role === "customer") {
        return sendInvalidCredentials(res);
      }

      const isMatch = await verifyPassword(password, user.passwordHash);
      if (!isMatch) {
        return sendInvalidCredentials(res);
      }

      if (user.totpEnabled) {
        const mfaToken = signMfaToken(user);
        return res.status(200).json({
          mfaRequired: true,
          mfaToken,
        });
      }

      const token = signToken(user);
      return res.status(200).json({
        token,
        user: formatAuthUser(user),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post(
    "/totp/verify",
    effectiveMfaLimiter,
    validateBody(totpVerifySchema),
    async (req, res, next) => {
      try {
        const { mfaToken, code, recoveryCode } = req.body;
        if (!code && !recoveryCode) {
          return res.status(400).json({
            error: {
              code: "VALIDATION_ERROR",
              message: "Validation failed",
              details: [
                {
                  field: "code",
                  message: "Provide either a 6-digit authenticator code or a recoveryCode",
                },
              ],
            },
          });
        }
        if (code && recoveryCode) {
          return res.status(400).json({
            error: {
              code: "VALIDATION_ERROR",
              message: "Validation failed",
              details: [
                {
                  field: "recoveryCode",
                  message: "Send either code or recoveryCode, not both",
                },
              ],
            },
          });
        }

        let payload;
        try {
          payload = verifyMfaToken(mfaToken);
        } catch {
          return res.status(401).json({
            error: {
              code: "UNAUTHORIZED",
              message: "Invalid or expired verification session",
            },
          });
        }

        if (!mongoose.Types.ObjectId.isValid(payload.sub)) {
          return res.status(401).json({
            error: {
              code: "UNAUTHORIZED",
              message: "Invalid or expired verification session",
            },
          });
        }

        const user = await User.findById(payload.sub).select(
          "+totpSecretEncrypted +totpRecoveryCodeHashes +totpFailedAttempts +totpLockedUntil +totpLastUsedStep"
        );
        if (!user || !user.totpEnabled || !user.totpSecretEncrypted || user.role === "customer") {
          return res.status(401).json({
            error: {
              code: "UNAUTHORIZED",
              message: "Two-factor authentication is not active for this account",
            },
          });
        }

        const currentNow = now();
        if (user.totpLockedUntil && user.totpLockedUntil.getTime() > currentNow) {
          return res.status(429).json({
            error: {
              code: "RATE_LIMITED",
              message: "Too many failed verification attempts. Try again later.",
            },
          });
        }

        if (code) {
          const secretBase32 = decryptTotpSecret(user.totpSecretEncrypted);
          const check = verifyTotpCode({
            secretBase32,
            code,
            lastUsedStep: user.totpLastUsedStep,
          });
          if (!check.valid) {
            await recordFailedTotpAttempt(user);
            return res.status(401).json({
              error: {
                code: "UNAUTHORIZED",
                message:
                  check.reason === "replayed"
                    ? "Verification code has already been used"
                    : "Invalid verification code",
              },
            });
          }

          user.totpLastUsedStep = check.step;
        } else {
          const matchedIdx = matchRecoveryCode(recoveryCode, user.totpRecoveryCodeHashes);
          if (matchedIdx < 0) {
            await recordFailedTotpAttempt(user);
            return res.status(401).json({
              error: {
                code: "UNAUTHORIZED",
                message: "Invalid or already used recovery code",
              },
            });
          }

          user.totpRecoveryCodeHashes[matchedIdx].usedAt = new Date(currentNow);
        }

        user.totpFailedAttempts = 0;
        user.totpLockedUntil = null;
        await user.save();

        const token = signToken(user);
        return res.status(200).json({
          token,
          user: formatAuthUser(user),
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    "/totp/setup",
    requireAuth,
    requireRole("store_admin", "platform_reviewer"),
    validateEmptyBody,
    async (req, res, next) => {
      try {
        const user = await User.findById(req.user.id).select("+totpPendingSecretEncrypted");
        if (!user) {
          return res.status(401).json({
            error: { code: "UNAUTHORIZED", message: "Authentication required" },
          });
        }
        if (user.totpEnabled) {
          return res.status(409).json({
            error: { code: "CONFLICT", message: "Two-factor authentication is already enabled" },
          });
        }

        const { secretBase32, otpauthUri } = generateTotpSetup(user.email);
        user.totpPendingSecretEncrypted = encryptTotpSecret(secretBase32);
        await user.save();

        return res.status(200).json({
          otpauthUri,
          manualKey: secretBase32,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    "/totp/enable",
    requireAuth,
    requireRole("store_admin", "platform_reviewer"),
    validateBody(totpCodeSchema),
    async (req, res, next) => {
      try {
        const user = await User.findById(req.user.id).select(
          "+totpPendingSecretEncrypted +totpSecretEncrypted +totpRecoveryCodeHashes"
        );
        if (!user) {
          return res.status(401).json({
            error: { code: "UNAUTHORIZED", message: "Authentication required" },
          });
        }
        if (user.totpEnabled) {
          return res.status(409).json({
            error: { code: "CONFLICT", message: "Two-factor authentication is already enabled" },
          });
        }
        if (!user.totpPendingSecretEncrypted) {
          return res.status(400).json({
            error: {
              code: "VALIDATION_ERROR",
              message: "Start two-factor setup before enabling",
            },
          });
        }

        const pendingSecret = decryptTotpSecret(user.totpPendingSecretEncrypted);
        const check = verifyTotpCode({ secretBase32: pendingSecret, code: req.body.code });
        if (!check.valid) {
          return res.status(401).json({
            error: {
              code: "UNAUTHORIZED",
              message: "Invalid authenticator code",
            },
          });
        }

        const { codes, hashes } = generateRecoveryCodes();
        user.totpEnabled = true;
        user.totpSecretEncrypted = user.totpPendingSecretEncrypted;
        user.totpPendingSecretEncrypted = null;
        user.totpRecoveryCodeHashes = hashes;
        user.totpLastUsedStep = check.step;
        user.totpFailedAttempts = 0;
        user.totpLockedUntil = null;
        await user.save();

        return res.status(200).json({
          totpEnabled: true,
          recoveryCodes: codes,
          user: formatProfileUser(user),
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    "/totp/disable",
    requireAuth,
    requireRole("store_admin", "platform_reviewer"),
    effectiveMfaLimiter,
    validateBody(totpDisableSchema),
    async (req, res, next) => {
      try {
        const { password, code, recoveryCode } = req.body;
        if (!code && !recoveryCode) {
          return res.status(400).json({
            error: {
              code: "VALIDATION_ERROR",
              message: "Validation failed",
              details: [
                {
                  field: "code",
                  message: "Current authenticator code or recoveryCode is required",
                },
              ],
            },
          });
        }

        const user = await User.findById(req.user.id).select(
          "+passwordHash +totpSecretEncrypted +totpRecoveryCodeHashes +totpLastUsedStep"
        );
        if (!user || !user.totpEnabled || !user.totpSecretEncrypted) {
          return res.status(409).json({
            error: { code: "CONFLICT", message: "Two-factor authentication is not enabled" },
          });
        }

        if (Buffer.byteLength(password, "utf8") > 72) {
          return sendInvalidCredentials(res);
        }
        const passwordOk = await verifyPassword(password, user.passwordHash);
        if (!passwordOk) {
          return sendInvalidCredentials(res);
        }

        if (code) {
          const secretBase32 = decryptTotpSecret(user.totpSecretEncrypted);
          const check = verifyTotpCode({
            secretBase32,
            code,
            lastUsedStep: user.totpLastUsedStep,
          });
          if (!check.valid) {
            return res.status(401).json({
              error: {
                code: "UNAUTHORIZED",
                message:
                  check.reason === "replayed"
                    ? "Verification code has already been used"
                    : "Invalid authenticator code",
              },
            });
          }
        } else {
          const matchedIdx = matchRecoveryCode(recoveryCode, user.totpRecoveryCodeHashes);
          if (matchedIdx < 0) {
            return res.status(401).json({
              error: { code: "UNAUTHORIZED", message: "Invalid recovery code" },
            });
          }
        }

        user.totpEnabled = false;
        user.totpSecretEncrypted = null;
        user.totpPendingSecretEncrypted = null;
        user.totpRecoveryCodeHashes = [];
        user.totpFailedAttempts = 0;
        user.totpLockedUntil = null;
        user.totpLastUsedStep = null;
        await user.save();

        return res.status(200).json({
          totpEnabled: false,
          user: formatProfileUser(user),
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    "/totp/recovery-codes/regenerate",
    requireAuth,
    requireRole("store_admin", "platform_reviewer"),
    effectiveMfaLimiter,
    validateBody(totpCodeSchema),
    async (req, res, next) => {
      try {
        const user = await User.findById(req.user.id).select(
          "+totpSecretEncrypted +totpRecoveryCodeHashes +totpLastUsedStep"
        );
        if (!user || !user.totpEnabled || !user.totpSecretEncrypted) {
          return res.status(409).json({
            error: { code: "CONFLICT", message: "Two-factor authentication is not enabled" },
          });
        }

        const secretBase32 = decryptTotpSecret(user.totpSecretEncrypted);
        const check = verifyTotpCode({
          secretBase32,
          code: req.body.code,
          lastUsedStep: user.totpLastUsedStep,
        });
        if (!check.valid) {
          return res.status(401).json({
            error: {
              code: "UNAUTHORIZED",
              message:
                check.reason === "replayed"
                  ? "Verification code has already been used"
                  : "Invalid authenticator code",
            },
          });
        }

        const { codes, hashes } = generateRecoveryCodes();
        user.totpRecoveryCodeHashes = hashes;
        user.totpLastUsedStep = check.step;
        await user.save();

        return res.status(200).json({ recoveryCodes: codes });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get("/me", requireAuth, async (req, res, next) => {
    try {
      const user = await User.findById(req.user.id);
      if (!user) {
        return res.status(401).json({
          error: { code: "UNAUTHORIZED", message: "Authentication required" },
        });
      }
      return res.status(200).json({ user: formatProfileUser(user) });
    } catch (err) {
      return next(err);
    }
  });

  router.patch("/me", requireAuth, validateBody(updateMeSchema), async (req, res, next) => {
    try {
      const user = await User.findByIdAndUpdate(
        req.user.id,
        { $set: { name: req.body.name } },
        { returnDocument: "after", runValidators: true }
      );
      if (!user) {
        return res.status(401).json({
          error: { code: "UNAUTHORIZED", message: "Authentication required" },
        });
      }
      return res.status(200).json({ user: formatProfileUser(user) });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
