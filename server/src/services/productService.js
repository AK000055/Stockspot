import mongoose from "mongoose";
import Store from "../models/Store.js";
import Product from "../models/Product.js";
import Reservation from "../models/Reservation.js";
import { now } from "../config/clock.js";
import { AppError } from "../middleware/errorHandler.js";
import { assertProductStoreOwner } from "../middleware/requireStoreOwner.js";
import { formatPublicProduct } from "./searchService.js";
import { releaseExpiredReservations } from "./expiryService.js";

const MAX_STOCK = 1000000;

export async function createProduct({ storeId, data }) {
  const product = await Product.create({
    ...data,
    storeId,
  });
  return product.toJSON();
}

export async function listStoreProducts({ storeId, category, page, limit }) {
  const filter = { storeId };
  if (category) {
    filter.category = category.toLowerCase();
  }

  const skip = (page - 1) * limit;
  const [items, totalItems] = await Promise.all([
    Product.find(filter).sort({ createdAt: -1, _id: 1 }).skip(skip).limit(limit),
    Product.countDocuments(filter),
  ]);

  return {
    items: items.map((item) => item.toJSON()),
    page,
    limit,
    totalItems,
    totalPages: Math.ceil(totalItems / limit),
  };
}

export async function updateProductMetadata({ product, updates }) {
  Object.assign(product, updates);
  await product.save();
  return product.toJSON();
}

export async function deleteProduct({ productId, userId }) {
  await assertProductStoreOwner({ productId, userId });
  await releaseExpiredReservations({ filter: { productId }, limit: 100 });

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await assertProductStoreOwner({ productId, userId, session });
      const activeHold = await Reservation.exists({
        productId,
        status: "active",
        expiresAt: { $gt: new Date(now()) },
      }).session(session);

      if (activeHold) {
        throw new AppError(
          409,
          "CONFLICT",
          "Cannot delete product with active reservations"
        );
      }

      const deleted = await Product.findOneAndDelete({ _id: productId }, { session });
      if (!deleted) {
        throw new AppError(404, "NOT_FOUND", "Product not found");
      }
    });
    return { deleted: true, id: productId };
  } finally {
    await session.endSession();
  }
}

export async function adjustProductStock({ productId, userId, delta }) {
  const ownedStoreIds = await Store.find({ createdBy: userId }).distinct("_id");
  const stockCondition =
    delta < 0
      ? { stock: { $gte: -delta } }
      : { stock: { $lte: MAX_STOCK - delta } };

  const updated = await Product.findOneAndUpdate(
    {
      _id: productId,
      storeId: { $in: ownedStoreIds },
      ...stockCondition,
    },
    { $inc: { stock: delta } },
    { returnDocument: "after" }
  );

  if (!updated) {
    // Shared helper enforces check order: 400 -> 404 -> 403; remaining failure is 409 stock bounds.
    await assertProductStoreOwner({ productId, userId });
    throw new AppError(
      409,
      "CONFLICT",
      delta < 0
        ? "Insufficient stock; stock cannot go below 0"
        : `Stock adjustment would exceed maximum ceiling of ${MAX_STOCK}`
    );
  }

  return updated.toJSON();
}

export async function getPublicProductById({ productId }) {
  await releaseExpiredReservations({ filter: { productId }, limit: 100 });

  const product = await Product.findById(productId)
    .select("storeId name brand category sku price stock attributes createdAt updatedAt")
    .lean();

  if (!product) {
    throw new AppError(404, "NOT_FOUND", "Product not found");
  }

  const store = await Store.findById(product.storeId)
    .select("name city pinCode mallName address phone verificationStatus")
    .lean();

  if (!store || store.verificationStatus === "suspended") {
    throw new AppError(404, "NOT_FOUND", "Product not found");
  }

  return formatPublicProduct(product, store);
}
