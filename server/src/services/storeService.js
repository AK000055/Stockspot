import mongoose from "mongoose";
import Store from "../models/Store.js";
import Product from "../models/Product.js";
import { now } from "../config/clock.js";
import { AppError } from "../middleware/errorHandler.js";
import { assertStoreOwner } from "../middleware/requireStoreOwner.js";

function mapStoreCoordinates(payload) {
  const mapped = { ...payload };
  if (mapped.latitude !== undefined && mapped.longitude !== undefined) {
    mapped.location = {
      type: "Point",
      coordinates: [mapped.longitude, mapped.latitude],
    };
  }
  delete mapped.latitude;
  delete mapped.longitude;
  return mapped;
}

export function formatPublicStore(store) {
  const json = store.toJSON();
  delete json.createdBy;
  delete json.gstin;
  delete json.verifiedBy;
  delete json.rejectionReason;
  return json;
}

export async function createStore({ userId, data }) {
  const store = await Store.create({
    ...mapStoreCoordinates(data),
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
  Object.assign(store, mapStoreCoordinates(updates));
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

export async function requestStoreVerification({ storeId, gstin }) {
  const updateSet = {
    verificationStatus: "pending",
    verificationRequestedAt: new Date(now()),
    rejectionReason: null,
  };
  if (gstin !== undefined) {
    updateSet.gstin = gstin;
  }

  const updated = await Store.findOneAndUpdate(
    {
      _id: storeId,
      verificationStatus: { $in: ["unverified", "rejected"] },
    },
    { $set: updateSet },
    { returnDocument: "after", runValidators: true }
  );

  if (!updated) {
    throw new AppError(
      409,
      "CONFLICT",
      "Store verification is already pending or verified"
    );
  }

  return updated.toJSON();
}
