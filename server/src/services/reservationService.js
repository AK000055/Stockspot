import mongoose from "mongoose";
import User from "../models/User.js";
import Store from "../models/Store.js";
import Product from "../models/Product.js";
import Reservation from "../models/Reservation.js";
import { now } from "../config/clock.js";
import { AppError } from "../middleware/errorHandler.js";
import { assertStoreOwner } from "../middleware/requireStoreOwner.js";
import { verifyToken } from "./authService.js";
import { generateReservationToken, hashToken, tokensMatch } from "../utils/token.js";
import { expireReservation, releaseExpiredReservations } from "./expiryService.js";

const RESERVATION_TOKEN_REGEX = /^[A-Za-z0-9_-]{32,128}$/;

async function evaluateOptionalJwtOwner(req, storeId) {
  const authHeader = req.get("authorization");
  if (!authHeader || typeof authHeader !== "string") {
    return { state: "absent" };
  }

  const parts = authHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0] !== "Bearer" || !parts[1]) {
    return { state: "invalid" };
  }

  let payload;
  try {
    payload = verifyToken(parts[1]);
  } catch {
    return { state: "invalid" };
  }

  if (
    !payload ||
    typeof payload !== "object" ||
    typeof payload.sub !== "string" ||
    !mongoose.Types.ObjectId.isValid(payload.sub)
  ) {
    return { state: "invalid" };
  }

  // Database errors propagate as 500 rather than being reported as invalid credentials.
  const user = await User.findById(payload.sub).select("_id").lean();
  if (!user) {
    return { state: "invalid" };
  }

  const store = await Store.findById(storeId).select("createdBy").lean();
  if (store && String(store.createdBy) === String(user._id)) {
    return { state: "owner", userId: String(user._id) };
  }

  return { state: "non_owner", userId: String(user._id) };
}

async function authorizeReservationAccess(req, reservation) {
  const jwtResult = await evaluateOptionalJwtOwner(req, reservation.storeId);
  if (jwtResult.state === "owner") {
    return;
  }

  const rawTokenHeader = req.get("x-reservation-token");
  if (rawTokenHeader === undefined) {
    if (jwtResult.state === "non_owner") {
      throw new AppError(403, "FORBIDDEN", "You do not own this store");
    }
    throw new AppError(401, "UNAUTHORIZED", "Authentication or reservation token required");
  }

  if (!RESERVATION_TOKEN_REGEX.test(rawTokenHeader)) {
    throw new AppError(400, "VALIDATION_ERROR", "Validation failed", [
      { field: "X-Reservation-Token", message: "Malformed reservation token" },
    ]);
  }

  if (!tokensMatch(rawTokenHeader, reservation.tokenHash)) {
    throw new AppError(403, "FORBIDDEN", "Invalid reservation token");
  }
}

export async function createReservation({
  productId,
  shopperName,
  shopperPhone,
  quantity,
}) {
  await releaseExpiredReservations({ filter: { productId }, limit: 100 });

  const session = await mongoose.startSession();
  let createdReservation = null;
  let issuedToken = null;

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

      const token = generateReservationToken();
      const tokenHash = hashToken(token);
      const snapshotAttributes =
        updatedProduct.attributes instanceof Map
          ? Object.fromEntries(updatedProduct.attributes)
          : { ...(updatedProduct.attributes || {}) };

      const [doc] = await Reservation.create(
        [
          {
            productId: updatedProduct._id,
            storeId: updatedProduct.storeId,
            shopperName,
            shopperPhone,
            quantity,
            status: "active",
            tokenHash,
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

      issuedToken = token;
      createdReservation = doc;
    });

    return {
      ...createdReservation.toJSON(),
      reservationToken: issuedToken,
    };
  } finally {
    await session.endSession();
  }
}

export async function getReservationForRequest(reservationId, req) {
  let reservation = await Reservation.findById(reservationId);
  if (!reservation) {
    throw new AppError(404, "NOT_FOUND", "Reservation not found");
  }

  if (reservation.status === "active" && reservation.expiresAt.getTime() <= now()) {
    await expireReservation(reservation._id);
    reservation = await Reservation.findById(reservationId);
    if (!reservation) {
      throw new AppError(404, "NOT_FOUND", "Reservation not found");
    }
  }

  await authorizeReservationAccess(req, reservation);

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

export async function cancelReservation(reservationId, req) {
  const existing = await Reservation.findById(reservationId);
  if (!existing) {
    throw new AppError(404, "NOT_FOUND", "Reservation not found");
  }

  await authorizeReservationAccess(req, existing);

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
