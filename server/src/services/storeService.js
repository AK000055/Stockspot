import mongoose from "mongoose";
import Store from "../models/Store.js";
import {
  saveVerifiedDocuments,
  resolvePrivateDocumentPath,
} from "../utils/verificationStorage.js";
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
  delete json.verifiedAt;
  delete json.verificationRequestedAt;
  delete json.rejectionReason;
  delete json.suspendedAt;
  delete json.suspendedReason;
  delete json.verificationDocuments;
  delete json.verificationHistory;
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
  if (!store || store.verificationStatus === "suspended") {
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

export async function requestStoreVerification({ storeId, actorId, gstin, files = [] }) {
  const currentNow = new Date(now());
  const existing = await Store.findById(storeId).select("verificationStatus");
  if (!existing) {
    throw new AppError(404, "NOT_FOUND", "Store not found");
  }
  if (!["unverified", "rejected"].includes(existing.verificationStatus)) {
    throw new AppError(
      409,
      "CONFLICT",
      existing.verificationStatus === "suspended"
        ? "Suspended stores cannot submit verification requests"
        : "Store verification is already pending or verified"
    );
  }

  const savedDocuments = await saveVerifiedDocuments(storeId, files);

  const updateSet = {
    verificationStatus: "pending",
    verificationRequestedAt: currentNow,
    rejectionReason: null,
  };
  if (gstin !== undefined) {
    updateSet.gstin = gstin;
  }

  const updateQuery = {
    $set: updateSet,
    $push: {
      verificationHistory: {
        action: "submitted",
        status: "pending",
        actorId: actorId || null,
        reason: null,
        documentCount: savedDocuments.length,
        createdAt: currentNow,
      },
    },
  };

  if (savedDocuments.length > 0) {
    updateQuery.$push.verificationDocuments = { $each: savedDocuments };
  }

  const updated = await Store.findOneAndUpdate(
    {
      _id: storeId,
      verificationStatus: { $in: ["unverified", "rejected"] },
    },
    updateQuery,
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

export async function getStoreVerificationDocument({ storeId, docId }) {
  const store = await Store.findById(storeId).select("+verificationDocuments.storageKey");
  if (!store) {
    throw new AppError(404, "NOT_FOUND", "Store not found");
  }
  const doc = (store.verificationDocuments || []).find((entry) => entry.id === docId);
  if (!doc || !doc.storageKey) {
    throw new AppError(404, "NOT_FOUND", "Verification document not found");
  }

  return {
    filePath: resolvePrivateDocumentPath(doc.storageKey),
    originalName: doc.originalName,
    mimeType: doc.mimeType,
  };
}
