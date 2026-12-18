import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validateBody, validateObjectId } from "../middleware/validate.js";
import { requireProductStoreOwner } from "../middleware/requireStoreOwner.js";
import {
  updateProductMetadata,
  deleteProduct,
  adjustProductStock,
  getPublicProductById,
} from "../services/productService.js";
import { searchProducts } from "../services/searchService.js";

const productUpdateSchema = {
  name: { type: "string", required: false, minLength: 2, maxLength: 120 },
  brand: { type: "string", required: false, minLength: 1, maxLength: 80 },
  category: { type: "string", required: false, lowercase: true, minLength: 2, maxLength: 50 },
  sku: { type: "string", required: false, nullable: true, minLength: 1, maxLength: 64 },
  price: { type: "number", required: false, min: 0 },
  attributes: { type: "attributes", required: false },
};

const adjustStockSchema = {
  delta: {
    type: "number",
    required: true,
    integer: true,
    nonZero: true,
    min: -1000000,
    max: 1000000,
  },
};

export function createProductRouter() {
  const router = Router();

  // Route order per SPEC.md section 6:
  // GET /search MUST be registered before GET /:productId so "search" is not parsed as :productId.
  router.get("/search", async (req, res, next) => {
    try {
      const result = await searchProducts(req.query);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  });

  router.get("/:productId", validateObjectId("productId"), async (req, res, next) => {
    try {
      const product = await getPublicProductById({ productId: req.params.productId });
      return res.status(200).json(product);
    } catch (err) {
      return next(err);
    }
  });

  router.patch(
    "/:productId",
    requireAuth,
    validateObjectId("productId"),
    validateBody(productUpdateSchema, {
      minFields: 1,
      forbiddenMessages: {
        stock: "stock cannot be updated via product metadata; use PATCH /api/products/:productId/stock",
      },
    }),
    requireProductStoreOwner("productId"),
    async (req, res, next) => {
      try {
        const updated = await updateProductMetadata({
          product: req.product,
          updates: req.body,
        });
        return res.status(200).json(updated);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.delete(
    "/:productId",
    requireAuth,
    validateObjectId("productId"),
    requireProductStoreOwner("productId"),
    async (req, res, next) => {
      try {
        const result = await deleteProduct({
          productId: req.params.productId,
          userId: req.user.id,
        });
        return res.status(200).json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.patch(
    "/:productId/stock",
    requireAuth,
    validateObjectId("productId"),
    validateBody(adjustStockSchema),
    async (req, res, next) => {
      try {
        const updated = await adjustProductStock({
          productId: req.params.productId,
          userId: req.user.id,
          delta: req.body.delta,
        });
        return res.status(200).json(updated);
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
