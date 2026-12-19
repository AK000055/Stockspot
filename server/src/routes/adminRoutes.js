import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import {
  validateBody,
  validateObjectId,
  validateQuery,
} from "../middleware/validate.js";
import {
  listVerificationRequests,
  reviewStoreVerification,
} from "../services/adminService.js";
import { getStoreVerificationDocument } from "../services/storeService.js";

const listVerificationsQuerySchema = {
  status: {
    type: "string",
    enum: ["pending", "verified", "rejected", "suspended"],
    default: "pending",
  },
  page: { type: "integer", min: 1, default: 1 },
  limit: { type: "integer", min: 1, max: 100, default: 20 },
};

const verificationDecisionSchema = {
  decision: {
    type: "string",
    required: true,
    enum: ["approve", "reject", "suspend", "reinstate"],
  },
  reason: {
    type: "string",
    required: false,
    minLength: 1,
    maxLength: 300,
  },
};

function validateVerificationDecisionRules(req, res, next) {
  const { decision, reason } = req.body;
  if ((decision === "reject" || decision === "suspend") && reason === undefined) {
    return res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        details: [{ field: "reason", message: `reason is required when decision is ${decision}` }],
      },
    });
  }
  if (decision === "approve" && reason !== undefined) {
    return res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        details: [{ field: "reason", message: "reason is not allowed when approving" }],
      },
    });
  }
  return next();
}

export function createAdminRouter() {
  const router = Router();

  router.use(requireAuth, requireRole("platform_reviewer"));

  router.get(
    "/verifications",
    validateQuery(listVerificationsQuerySchema),
    async (req, res, next) => {
      try {
        const { status, page, limit } = req.validatedQuery;
        const result = await listVerificationRequests({ status, page, limit });
        return res.status(200).json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.patch(
    "/stores/:storeId/verification",
    validateObjectId("storeId"),
    validateBody(verificationDecisionSchema),
    validateVerificationDecisionRules,
    async (req, res, next) => {
      try {
        const updated = await reviewStoreVerification({
          storeId: req.params.storeId,
          reviewerUserId: req.user.id,
          decision: req.body.decision,
          reason: req.body.reason,
        });
        return res.status(200).json(updated);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get(
    "/stores/:storeId/verification-documents/:docId",
    validateObjectId("storeId"),
    async (req, res, next) => {
      try {
        const doc = await getStoreVerificationDocument({
          storeId: req.params.storeId,
          docId: req.params.docId,
        });
        res.setHeader("Content-Type", doc.mimeType);
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${doc.originalName.replace(/"/g, "")}"`
        );
        return res.sendFile(doc.filePath);
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
