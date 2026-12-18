import mongoose from "mongoose";
import Store from "../models/Store.js";
import Product from "../models/Product.js";
import { AppError } from "../middleware/errorHandler.js";
import { assertStoreOwner } from "../middleware/requireStoreOwner.js";

export function formatPublicStore(store) {
  const json = store.toJSON();
  delete json.createdBy;
  return json;
}

export async function createStore({ userId, data }) {
  const store = await Store.create({
    ...data,
    createdBy: userId,
  });
  return store.toJSON();
}

export async function listStoresByOwner({ userId }) {
  const stores = await Store.find({ createdBy: userId }).sort({ createdAt: -1, _id: 1 });
  return stores.map((store) => store.toJSON());
}

export async function getPublicStoreById({ storeId }) {
  const store = await Store.findById(storeId);
  if (!store) {
    throw new AppError(404, "NOT_FOUND", "Store not found");
  }
  return formatPublicStore(store);
}

export async function updateStore({ store, updates }) {
  Object.assign(store, updates);
  await store.save();
  return store.toJSON();
}

export async function deleteStore({ storeId, userId }) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await assertStoreOwner({ storeId, userId, session });
      const hasProduct = await Product.exists({ storeId }).session(session);
      if (hasProduct) {
        throw new AppError(
          409,
          "CONFLICT",
          "Cannot delete store while products exist"
        );
      }
      await Store.deleteOne({ _id: storeId }).session(session);
    });
    return { deleted: true, id: storeId };
  } finally {
    await session.endSession();
  }
}
