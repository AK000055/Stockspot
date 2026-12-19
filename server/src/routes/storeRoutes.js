import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import {
  validateBody,
  validateObjectId,
  validateQuery,
} from "../middleware/validate.js";
import { requireStoreOwner } from "../middleware/requireStoreOwner.js";
import {
  createStore,
  listStoresByOwner,
  getPublicStoreById,
  updateStore,
  deleteStore,
  requestStoreVerification,
  getStoreVerificationDocument,
} from "../services/storeService.js";
import { parseOptionalVerificationMultipart } from "../utils/verificationStorage.js";
import { createProduct, listStoreProducts } from "../services/productService.js";
import { listStoreReservations } from "../services/reservationService.js";
import { releaseExpiredReservations } from "../services/expiryService.js";

const PIN_CODE_REGEX = /^\d{6}$/;
const PHONE_REGEX = /^\d{10}$/;
const GSTIN_REGEX = /^[0-9A-Z]{15}$/;

const STORE_FORBIDDEN_FIELDS = {
  verificationStatus: "verificationStatus is managed by the server",
  verifiedBy: "verifiedBy is managed by the server",
  verifiedAt: "verifiedAt is managed by the server",
  verificationRequestedAt: "verificationRequestedAt is managed by the server",
  rejectionReason: "rejectionReason is managed by the server",
  suspendedAt: "suspendedAt is managed by the server",
  suspendedReason: "suspendedReason is managed by the server",
  verificationDocuments: "verificationDocuments is managed by the server",
  verificationHistory: "verificationHistory is managed by the server",
  location: "Send latitude and longitude instead of raw location",
};

const storeCreateSchema = {
  name: { type: "string", required: true, minLength: 2, maxLength: 100 },
  city: { type: "string", required: true, lowercase: true, minLength: 2, maxLength: 60 },
  pinCode: {
    type: "string",
    required: true,
    pattern: PIN_CODE_REGEX,
    patternMessage: "pinCode must be a 6-digit number",
  },
  mallName: {
    type: "string",
    required: false,
    nullable: true,
    minLength: 1,
    maxLength: 100,
  },
  address: { type: "string", required: true, minLength: 5, maxLength: 200 },
  phone: {
    type: "string",
    required: true,
    pattern: PHONE_REGEX,
    patternMessage: "phone must be a 10-digit number",
  },
  latitude: { type: "number", required: false, min: -90, max: 90 },
  longitude: { type: "number", required: false, min: -180, max: 180 },
};

const storeUpdateSchema = {
  name: { type: "string", required: false, minLength: 2, maxLength: 100 },
  city: { type: "string", required: false, lowercase: true, minLength: 2, maxLength: 60 },
  pinCode: {
    type: "string",
    required: false,
    pattern: PIN_CODE_REGEX,
    patternMessage: "pinCode must be a 6-digit number",
  },
  mallName: {
    type: "string",
    required: false,
    nullable: true,
    minLength: 1,
    maxLength: 100,
  },
  address: { type: "string", required: false, minLength: 5, maxLength: 200 },
  phone: {
    type: "string",
    required: false,
    pattern: PHONE_REGEX,
    patternMessage: "phone must be a 10-digit number",
  },
  latitude: { type: "number", required: false, min: -90, max: 90 },
  longitude: { type: "number", required: false, min: -180, max: 180 },
};

const verificationRequestSchema = {
  gstin: {
    type: "string",
    required: false,
    nullable: true,
    uppercase: true,
    pattern: GSTIN_REGEX,
    patternMessage: "gstin must be a 15-character alphanumeric string",
  },
  declaration: {
    type: "boolean",
    required: true,
    literalTrue: true,
  },
};

const productCreateSchema = {
  name: { type: "string", required: true, minLength: 2, maxLength: 120 },
  brand: { type: "string", required: true, minLength: 1, maxLength: 80 },
  category: { type: "string", required: true, lowercase: true, minLength: 2, maxLength: 50 },
  sku: { type: "string", required: false, nullable: true, minLength: 1, maxLength: 64 },
  price: { type: "number", required: true, min: 0 },
  stock: { type: "number", required: false, integer: true, min: 0, max: 1000000 },
  attributes: { type: "attributes", required: false },
};

const listStoreProductsQuerySchema = {
  category: { type: "string", lowercase: true, minLength: 1, maxLength: 50 },
  page: { type: "integer", min: 1, default: 1 },
  limit: { type: "integer", min: 1, max: 100, default: 20 },
};

const listStoreReservationsQuerySchema = {
  status: {
    type: "string",
    enum: ["active", "picked_up", "expired", "cancelled"],
  },
  page: { type: "integer", min: 1, default: 1 },
  limit: { type: "integer", min: 1, max: 100, default: 20 },
};

function normalizeVerificationMultipartBody(req, _res, next) {
  if (!req.is("multipart/form-data")) {
    return next();
  }
  const normalized = { ...(req.body || {}) };
  if (typeof normalized.declaration === "string") {
    if (normalized.declaration.trim().toLowerCase() === "true") {
      normalized.declaration = true;
    } else if (normalized.declaration.trim().toLowerCase() === "false") {
      normalized.declaration = false;
    }
  }
  if (normalized.gstin === "") {
    delete normalized.gstin;
  }
  req.body = normalized;
  return next();
}

export function createStoreRouter() {
  const router = Router();

  router.post(
    "/",
    requireAuth,
    requireRole("store_admin"),
    validateBody(storeCreateSchema, {
      forbiddenMessages: {
        createdBy: "createdBy cannot be set by client",
        ...STORE_FORBIDDEN_FIELDS,
      },
      pairedFields: [["latitude", "longitude"]],
    }),
    async (req, res, next) => {
      try {
        const store = await createStore({ userId: req.user.id, data: req.body });
        return res.status(201).json(store);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get("/", requireAuth, requireRole("store_admin"), async (req, res, next) => {
    try {
      const stores = await listStoresByOwner({ userId: req.user.id });
      return res.status(200).json(stores);
    } catch (err) {
      return next(err);
    }
  });

  // Register nested :storeId/... routes before :storeId-only routes.
  router.post(
    "/:storeId/verification-request",
    requireAuth,
    validateObjectId("storeId"),
    parseOptionalVerificationMultipart,
    normalizeVerificationMultipartBody,
    validateBody(verificationRequestSchema),
    requireStoreOwner("storeId"),
    async (req, res, next) => {
      try {
        const updated = await requestStoreVerification({
          storeId: req.params.storeId,
          actorId: req.user.id,
          gstin: req.body.gstin,
          files: Array.isArray(req.files) ? req.files : [],
        });
        return res.status(200).json(updated);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get(
    "/:storeId/verification-documents/:docId",
    requireAuth,
    validateObjectId("storeId"),
    requireStoreOwner("storeId"),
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

  router.get(
    "/:storeId/reservations",
    requireAuth,
    requireRole("store_admin"),
    validateObjectId("storeId"),
    validateQuery(listStoreReservationsQuerySchema),
    async (req, res, next) => {
      try {
        const { status, page, limit } = req.validatedQuery;
        const result = await listStoreReservations(
          req.params.storeId,
          req.user.id,
          { status, page, limit }
        );
        return res.status(200).json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    "/:storeId/products",
    requireAuth,
    validateObjectId("storeId"),
    validateBody(productCreateSchema),
    requireStoreOwner("storeId"),
    async (req, res, next) => {
      try {
        const product = await createProduct({
          storeId: req.params.storeId,
          data: req.body,
        });
        return res.status(201).json(product);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get(
    "/:storeId/products",
    requireAuth,
    validateObjectId("storeId"),
    validateQuery(listStoreProductsQuerySchema),
    requireStoreOwner("storeId"),
    async (req, res, next) => {
      try {
        await releaseExpiredReservations({
          filter: { storeId: req.params.storeId },
          limit: 100,
        });
        const { category, page, limit } = req.validatedQuery;
        const result = await listStoreProducts({
          storeId: req.params.storeId,
          category,
          page,
          limit,
        });
        return res.status(200).json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get("/:storeId", validateObjectId("storeId"), async (req, res, next) => {
    try {
      const store = await getPublicStoreById({ storeId: req.params.storeId });
      return res.status(200).json(store);
    } catch (err) {
      return next(err);
    }
  });

  router.patch(
    "/:storeId",
    requireAuth,
    validateObjectId("storeId"),
    validateBody(storeUpdateSchema, {
      minFields: 1,
      forbiddenMessages: {
        createdBy: "createdBy cannot be modified",
        ...STORE_FORBIDDEN_FIELDS,
      },
      pairedFields: [["latitude", "longitude"]],
    }),
    requireStoreOwner("storeId"),
    async (req, res, next) => {
      try {
        const updated = await updateStore({ store: req.store, updates: req.body });
        return res.status(200).json(updated);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.delete(
    "/:storeId",
    requireAuth,
    validateObjectId("storeId"),
    requireStoreOwner("storeId"),
    async (req, res, next) => {
      try {
        const result = await deleteStore({
          storeId: req.params.storeId,
          userId: req.user.id,
        });
        return res.status(200).json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
