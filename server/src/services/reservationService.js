import mongoose from "mongoose";
import Store from "../models/Store.js";
import Product from "../models/Product.js";
import Reservation from "../models/Reservation.js";
import { now } from "../config/clock.js";
import { AppError } from "../middleware/errorHandler.js";
import { assertStoreOwner } from "../middleware/requireStoreOwner.js";
import { expireReservation, releaseExpiredReservations } from "./expiryService.js";

async function authorizeReservationAccess(user, reservation) {
  if (!user || !user.id) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }

  if (user.role === "customer") {
    if (reservation.customerId && String(reservation.customerId) === String(user.id)) {
      return;
    }
    throw new AppError(403, "FORBIDDEN", "You can only access your own reservations");
  }

  if (user.role === "store_admin") {
    const store = await Store.findById(reservation.storeId).select("createdBy").lean();
    if (store && String(store.createdBy) === String(user.id)) {
      return;
    }
    throw new AppError(403, "FORBIDDEN", "You do not own this store");
  }

  throw new AppError(403, "FORBIDDEN", "Insufficient permissions");
}

export async function createReservation({
  productId,
  shopperName,
  shopperPhone,
  quantity,
  customerId,
}) {
  if (!customerId) {
    throw new AppError(401, "UNAUTHORIZED", "Customer authentication required");
  }

  await releaseExpiredReservations({ filter: { productId }, limit: 100 });

  const session = await mongoose.startSession();
  let createdReservation = null;

  try {
    await session.withTransaction(async () => {
      const updatedProduct = await Product.findOneAndUpdate(
        { _id: productId, stock: { $gte: quantity } },
        { $inc: { stock: -quantity } },
        { session, returnDocument: "after" }
      );

      if (!updatedProduct) {
        const existingProduct = await Product.findById(productId)
          .session(session)
          .select("_id")
          .lean();
        if (!existingProduct) {
          throw new AppError(404, "NOT_FOUND", "Product not found");
        }
        throw new AppError(409, "CONFLICT", "Insufficient stock for reservation");
      }

      const store = await Store.findById(updatedProduct.storeId)
        .session(session)
        .select("verificationStatus")
        .lean();
      if (!store) {
        throw new AppError(404, "NOT_FOUND", "Store not found");
      }
      if (store.verificationStatus === "suspended") {
        throw new AppError(
          403,
          "FORBIDDEN",
          "This store is currently suspended and cannot accept new reservations"
        );
      }

      const snapshotAttributes =
        updatedProduct.attributes instanceof Map
          ? Object.fromEntries(updatedProduct.attributes)
          : { ...(updatedProduct.attributes || {}) };

      const [doc] = await Reservation.create(
        [
          {
            productId: updatedProduct._id,
            storeId: updatedProduct.storeId,
            customerId,
            shopperName,
            shopperPhone,
            quantity,
            status: "active",
            productSnapshot: {
              name: updatedProduct.name,
              brand: updatedProduct.brand,
              price: updatedProduct.price,
              attributes: snapshotAttributes,
            },
          },
        ],
        { session }
      );

      createdReservation = doc;
    });

    return createdReservation.toJSON();
  } finally {
    await session.endSession();
  }
}

export async function getReservationForRequest(reservationId, user) {
  let reservation = await Reservation.findById(reservationId);
  if (!reservation) {
    throw new AppError(404, "NOT_FOUND", "Reservation not found");
  }

  // Authorize caller before running any read-time expiry state/stock mutation.
  await authorizeReservationAccess(user, reservation);

  if (reservation.status === "active" && reservation.expiresAt.getTime() <= now()) {
    await expireReservation(reservation._id);
    reservation = await Reservation.findById(reservationId);
    if (!reservation) {
      throw new AppError(404, "NOT_FOUND", "Reservation not found");
    }
  }

  const store = await Store.findById(reservation.storeId)
    .select("name address phone city pinCode mallName verificationStatus")
    .lean();

  return {
    ...reservation.toJSON(),
    store: store
      ? {
          id: String(store._id),
          name: store.name,
          address: store.address,
          phone: store.phone,
          city: store.city,
          pinCode: store.pinCode,
          mallName: store.mallName ?? null,
          verificationStatus: store.verificationStatus || "unverified",
        }
      : null,
  };
}

export async function cancelReservation(reservationId, user) {
  const existing = await Reservation.findById(reservationId);
  if (!existing) {
    throw new AppError(404, "NOT_FOUND", "Reservation not found");
  }

  await authorizeReservationAccess(user, existing);

  if (existing.status === "active" && existing.expiresAt.getTime() <= now()) {
    await expireReservation(existing._id);
    throw new AppError(409, "CONFLICT", "Reservation has expired");
  }

  const session = await mongoose.startSession();
  let updatedReservation = null;

  try {
    await session.withTransaction(async () => {
      const currentNow = new Date(now());
      const cancelled = await Reservation.findOneAndUpdate(
        {
          _id: reservationId,
          status: "active",
          expiresAt: { $gt: currentNow },
        },
        {
          $set: {
            status: "cancelled",
            cancelledAt: currentNow,
          },
        },
        { session, returnDocument: "after" }
      );

      if (!cancelled) {
        throw new AppError(409, "CONFLICT", "Reservation cannot be cancelled");
      }

      const productUpdate = await Product.updateOne(
        { _id: cancelled.productId },
        { $inc: { stock: cancelled.quantity } },
        { session }
      );

      if (productUpdate.matchedCount === 0) {
        throw new AppError(409, "CONFLICT", "Product not found for reservation");
      }

      updatedReservation = cancelled;
    });

    return updatedReservation.toJSON();
  } finally {
    await session.endSession();
  }
}

export async function pickupReservation(reservationId, ownerUserId) {
  const reservation = await Reservation.findById(reservationId);
  if (!reservation) {
    throw new AppError(404, "NOT_FOUND", "Reservation not found");
  }

  const store = await Store.findById(reservation.storeId).select("createdBy").lean();
  if (!store || String(store.createdBy) !== String(ownerUserId)) {
    throw new AppError(403, "FORBIDDEN", "You do not own this store");
  }

  if (reservation.status === "active" && reservation.expiresAt.getTime() <= now()) {
    await expireReservation(reservation._id);
    throw new AppError(409, "CONFLICT", "Reservation has expired");
  }

  const currentNow = new Date(now());
  const pickedUp = await Reservation.findOneAndUpdate(
    {
      _id: reservationId,
      status: "active",
      expiresAt: { $gt: currentNow },
    },
    {
      $set: {
        status: "picked_up",
        pickedUpAt: currentNow,
      },
    },
    { returnDocument: "after" }
  );

  if (!pickedUp) {
    throw new AppError(409, "CONFLICT", "Reservation cannot be marked picked up");
  }

  return pickedUp.toJSON();
}

export async function listStoreReservations(
  storeId,
  ownerUserId,
  { status, page, limit }
) {
  await assertStoreOwner({ storeId, userId: ownerUserId });
  await releaseExpiredReservations({ filter: { storeId }, limit: 100 });

  const filter = { storeId };
  if (status) {
    filter.status = status;
  }

  const skip = (page - 1) * limit;
  const [items, totalItems] = await Promise.all([
    Reservation.find(filter).sort({ createdAt: -1, _id: 1 }).skip(skip).limit(limit),
    Reservation.countDocuments(filter),
  ]);

  return {
    items: items.map((item) => item.toJSON()),
    page,
    limit,
    totalItems,
    totalPages: Math.ceil(totalItems / limit),
  };
}

export async function listCustomerReservations(
  customerUserId,
  { status, page, limit }
) {
  await releaseExpiredReservations({ filter: { customerId: customerUserId }, limit: 100 });

  const filter = { customerId: customerUserId };
  if (status) {
    filter.status = status;
  }

  const skip = (page - 1) * limit;
  const [items, totalItems] = await Promise.all([
    Reservation.find(filter).sort({ createdAt: -1, _id: 1 }).skip(skip).limit(limit),
    Reservation.countDocuments(filter),
  ]);

  const storeIds = [...new Set(items.map((item) => String(item.storeId)))];
  const stores =
    storeIds.length > 0
      ? await Store.find({ _id: { $in: storeIds } })
          .select("name address phone city pinCode mallName verificationStatus")
          .lean()
      : [];
  const storeMap = new Map(stores.map((s) => [String(s._id), s]));

  return {
    items: items.map((item) => {
      const store = storeMap.get(String(item.storeId));
      return {
        ...item.toJSON(),
        store: store
          ? {
              id: String(store._id),
              name: store.name,
              address: store.address,
              phone: store.phone,
              city: store.city,
              pinCode: store.pinCode,
              mallName: store.mallName ?? null,
              verificationStatus: store.verificationStatus || "unverified",
            }
          : null,
      };
    }),
    page,
    limit,
    totalItems,
    totalPages: Math.ceil(totalItems / limit),
  };
}
