import mongoose from "mongoose";
import Product from "../models/Product.js";
import Reservation from "../models/Reservation.js";
import { now } from "../config/clock.js";
import { AppError } from "../middleware/errorHandler.js";

export async function expireReservation(reservationId) {
  const session = await mongoose.startSession();
  let released = false;

  try {
    await session.withTransaction(async () => {
      released = false;
      const currentNow = new Date(now());

      const doc = await Reservation.findOneAndUpdate(
        {
          _id: reservationId,
          status: "active",
          expiresAt: { $lte: currentNow },
        },
        {
          $set: {
            status: "expired",
            expiredAt: currentNow,
          },
        },
        { session, returnDocument: "after" }
      );

      if (!doc) {
        return;
      }

      const productUpdate = await Product.updateOne(
        { _id: doc.productId },
        { $inc: { stock: doc.quantity } },
        { session }
      );

      if (productUpdate.matchedCount === 0) {
        throw new AppError(
          409,
          "CONFLICT",
          "Product not found while releasing expired reservation"
        );
      }

      released = true;
    });

    return released;
  } finally {
    await session.endSession();
  }
}

export async function releaseExpiredReservations({ filter = {}, limit = 100 } = {}) {
  const currentNow = new Date(now());
  const candidates = await Reservation.find({
    status: "active",
    expiresAt: { $lte: currentNow },
    ...filter,
  })
    .sort({ expiresAt: 1, _id: 1 })
    .limit(limit)
    .select("_id")
    .lean();

  let releasedCount = 0;
  for (const candidate of candidates) {
    const didRelease = await expireReservation(candidate._id);
    if (didRelease) {
      releasedCount += 1;
    }
  }

  return releasedCount;
}

export async function runExpirySweepOnce(batchSize = 100) {
  return releaseExpiredReservations({ limit: batchSize });
}
