import Store from "../models/Store.js";
import { now } from "../config/clock.js";
import { AppError } from "../middleware/errorHandler.js";

function formatVerificationQueueItem(store) {
  return {
    id: String(store._id),
    name: store.name,
    city: store.city,
    pinCode: store.pinCode,
    address: store.address,
    phone: store.phone,
    gstin: store.gstin ?? null,
    verificationStatus: store.verificationStatus,
    verificationRequestedAt: store.verificationRequestedAt ?? null,
    verifiedAt: store.verifiedAt ?? null,
    rejectionReason: store.rejectionReason ?? null,
    suspendedAt: store.suspendedAt ?? null,
    suspendedReason: store.suspendedReason ?? null,
    verificationDocuments: Array.isArray(store.verificationDocuments)
      ? store.verificationDocuments.map((doc) => ({
          id: doc.id,
          originalName: doc.originalName,
          mimeType: doc.mimeType,
          sizeBytes: doc.sizeBytes,
          uploadedAt: doc.uploadedAt,
        }))
      : [],
    verificationHistory: Array.isArray(store.verificationHistory) ? store.verificationHistory : [],
    createdAt: store.createdAt,
  };
}

export async function listVerificationRequests({
  status = "pending",
  page = 1,
  limit = 20,
}) {
  const filter = { verificationStatus: status };
  const skip = (page - 1) * limit;

  const [stores, totalItems] = await Promise.all([
    Store.find(filter)
      .select(
        "name city pinCode address phone gstin verificationStatus verificationRequestedAt verifiedAt rejectionReason suspendedAt suspendedReason verificationDocuments verificationHistory createdAt"
      )
      .sort({ createdAt: -1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Store.countDocuments(filter),
  ]);

  return {
    items: stores.map(formatVerificationQueueItem),
    page,
    limit,
    totalItems,
    totalPages: Math.ceil(totalItems / limit),
  };
}

export async function reviewStoreVerification({
  storeId,
  reviewerUserId,
  decision,
  reason,
}) {
  const currentNow = new Date(now());
  const existing = await Store.findById(storeId).select("verificationStatus verifiedAt");
  if (!existing) {
    throw new AppError(404, "NOT_FOUND", "Store not found");
  }

  let requiredStatuses;
  let updateFields;
  let historyAction;

  if (decision === "approve") {
    requiredStatuses = ["pending"];
    historyAction = "approved";
    updateFields = {
      verificationStatus: "verified",
      verifiedAt: currentNow,
      verifiedBy: reviewerUserId,
      rejectionReason: null,
      suspendedAt: null,
      suspendedReason: null,
    };
  } else if (decision === "reject") {
    requiredStatuses = ["pending"];
    historyAction = "rejected";
    updateFields = {
      verificationStatus: "rejected",
      rejectionReason: reason,
      verifiedBy: reviewerUserId,
      verifiedAt: null,
    };
  } else if (decision === "suspend") {
    requiredStatuses = ["verified", "pending"];
    historyAction = "suspended";
    updateFields = {
      verificationStatus: "suspended",
      suspendedAt: currentNow,
      suspendedReason: reason,
      verifiedBy: reviewerUserId,
    };
  } else if (decision === "reinstate") {
    requiredStatuses = ["suspended"];
    historyAction = "reinstated";
    const nextStatus = existing.verifiedAt ? "verified" : "unverified";
    updateFields = {
      verificationStatus: nextStatus,
      suspendedAt: null,
      suspendedReason: null,
      verifiedBy: reviewerUserId,
    };
  }

  const updated = await Store.findOneAndUpdate(
    { _id: storeId, verificationStatus: { $in: requiredStatuses } },
    {
      $set: updateFields,
      $push: {
        verificationHistory: {
          action: historyAction,
          status: updateFields.verificationStatus,
          actorId: reviewerUserId,
          reason: reason || null,
          documentCount: 0,
          createdAt: currentNow,
        },
      },
    },
    { returnDocument: "after", runValidators: true }
  );

  if (!updated) {
    throw new AppError(
      409,
      "CONFLICT",
      decision === "suspend"
        ? "Only pending or verified stores can be suspended"
        : decision === "reinstate"
          ? "Only suspended stores can be reinstated"
          : "Only pending stores can be reviewed"
    );
  }

  return updated.toJSON();
}
