import Store from "../models/Store.js";
import Product from "../models/Product.js";
import { AppError } from "./errorHandler.js";
import { isValidObjectId } from "./validate.js";

/**
 * Shared ownership helper enforcing check order:
 * (1) invalid ID -> 400 VALIDATION_ERROR
 * (2) missing resource -> 404 NOT_FOUND
 * (3) non-owner -> 403 FORBIDDEN
 * Caller then evaluates business rules (409 CONFLICT).
 */
export async function assertStoreOwner({ storeId, userId, session }) {
  if (!isValidObjectId(storeId)) {
    throw new AppError(400, "VALIDATION_ERROR", "Validation failed", [
      { field: "storeId", message: "storeId must be a valid ObjectId" },
    ]);
  }

  const query = Store.findById(storeId);
  if (session) query.session(session);
  const store = await query;

  if (!store) {
    throw new AppError(404, "NOT_FOUND", "Store not found");
  }

  if (String(store.createdBy) !== String(userId)) {
    throw new AppError(403, "FORBIDDEN", "You do not own this store");
  }

  return store;
}

export async function assertProductStoreOwner({ productId, userId, session }) {
  if (!isValidObjectId(productId)) {
    throw new AppError(400, "VALIDATION_ERROR", "Validation failed", [
      { field: "productId", message: "productId must be a valid ObjectId" },
    ]);
  }

  const productQuery = Product.findById(productId);
  if (session) productQuery.session(session);
  const product = await productQuery;

  if (!product) {
    throw new AppError(404, "NOT_FOUND", "Product not found");
  }

  const store = await assertStoreOwner({
    storeId: String(product.storeId),
    userId,
    session,
  });

  return { product, store };
}

export function requireStoreOwner(paramName = "storeId") {
  return async (req, _res, next) => {
    try {
      req.store = await assertStoreOwner({
        storeId: req.params[paramName],
        userId: req.user.id,
      });
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function requireProductStoreOwner(paramName = "productId") {
  return async (req, _res, next) => {
    try {
      const { product, store } = await assertProductStoreOwner({
        productId: req.params[paramName],
        userId: req.user.id,
      });
      req.product = product;
      req.store = store;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
