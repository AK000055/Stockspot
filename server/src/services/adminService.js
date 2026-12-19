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
        "name city pinCode address phone gstin verificationStatus verificationRequestedAt createdAt"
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
  const updateFields =
    decision === "approve"
      ? {
          verificationStatus: "verified",
          verifiedAt: currentNow,
          verifiedBy: reviewerUserId,
          rejectionReason: null,
        }
      : {
          verificationStatus: "rejected",
          rejectionReason: reason,
          verifiedBy: reviewerUserId,
          verifiedAt: null,
        };

  const updated = await Store.findOneAndUpdate(
    { _id: storeId, verificationStatus: "pending" },
    { $set: updateFields },
    { returnDocument: "after", runValidators: true }
  );

  if (!updated) {
    const exists = await Store.exists({ _id: storeId });
    if (!exists) {
      throw new AppError(404, "NOT_FOUND", "Store not found");
    }
    throw new AppError(409, "CONFLICT", "Only pending stores can be reviewed");
  }

  return updated.toJSON();
}
