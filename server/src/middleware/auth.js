import mongoose from "mongoose";
import User from "../models/User.js";
import { verifyToken } from "../services/authService.js";

function sendUnauthorized(res) {
  return res.status(401).json({
    error: {
      code: "UNAUTHORIZED",
      message: "Authentication required",
    },
  });
}

async function resolveBearerUser(authHeader) {
  const parts = authHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0] !== "Bearer" || !parts[1]) {
    return null;
  }

  let payload;
  try {
    payload = verifyToken(parts[1]);
  } catch {
    return null;
  }

  if (
    !payload ||
    typeof payload !== "object" ||
    (payload.scope && payload.scope !== "access") ||
    typeof payload.sub !== "string" ||
    !mongoose.Types.ObjectId.isValid(payload.sub)
  ) {
    return null;
  }

  // A database outage is not an invalid credential, so it must not be reported as 401.
  const user = await User.findById(payload.sub);
  if (!user) {
    return null;
  }

  return {
    id: user.id,
    role: user.role,
  };
}

export async function requireAuth(req, res, next) {
  const authHeader = req.get("authorization");
  if (!authHeader || typeof authHeader !== "string") {
    return sendUnauthorized(res);
  }

  try {
    const resolved = await resolveBearerUser(authHeader);
    if (!resolved) {
      return sendUnauthorized(res);
    }

    req.user = resolved;
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function optionalAuth(req, res, next) {
  const authHeader = req.get("authorization");
  if (!authHeader || typeof authHeader !== "string") {
    req.user = null;
    return next();
  }

  try {
    const resolved = await resolveBearerUser(authHeader);
    if (!resolved) {
      return sendUnauthorized(res);
    }

    req.user = resolved;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: {
          code: "FORBIDDEN",
          message: "Insufficient permissions",
        },
      });
    }
    return next();
  };
}
