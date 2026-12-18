import { Router } from "express";
import User from "../models/User.js";
import { validateBody } from "../middleware/validate.js";
import {
  hashPassword,
  verifyPassword,
  signToken,
} from "../services/authService.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

function formatAuthUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

export function createAuthRouter({ loginLimiter, signupLimiter }) {
  const router = Router();

  router.post(
    "/signup",
    signupLimiter,
    validateBody(signupSchema),
    async (req, res, next) => {
      try {
        const { name, email, password } = req.body;
        const passwordHash = await hashPassword(password);

        const user = await User.create({
          name,
          email,
          passwordHash,
          role: "store_admin",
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
  );

  router.post(
    "/login",
    loginLimiter,
    validateBody(loginSchema),
    async (req, res, next) => {
      try {
        const { email, password } = req.body;
        if (Buffer.byteLength(password, "utf8") > 72) {
          return res.status(401).json({
            error: {
              code: "UNAUTHORIZED",
              message: "Invalid email or password",
            },
          });
        }

        const user = await User.findOne({ email }).select("+passwordHash");

        if (!user) {
          return res.status(401).json({
            error: {
              code: "UNAUTHORIZED",
              message: "Invalid email or password",
            },
          });
        }

        const isMatch = await verifyPassword(password, user.passwordHash);
        if (!isMatch) {
          return res.status(401).json({
            error: {
              code: "UNAUTHORIZED",
              message: "Invalid email or password",
            },
          });
        }

        const token = signToken(user);
        return res.status(200).json({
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
  );

  return router;
}
