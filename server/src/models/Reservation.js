import mongoose from "mongoose";
import { now } from "../config/clock.js";
import { createAttributesField } from "./Product.js";

const RESERVATION_HOLD_MS = 30 * 60 * 1000;

const productSnapshotSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    brand: {
      type: String,
      required: true,
      trim: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isFinite,
        message: "price must be a finite number",
      },
    },
    attributes: createAttributesField(),
  },
  { _id: false }
);

const reservationSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: "Product",
    },
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: "Store",
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    shopperName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    shopperPhone: {
      type: String,
      required: true,
      trim: true,
      match: [/^\d{10}$/, "shopperPhone must be a 10-digit number"],
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      max: 10,
      validate: {
        validator: Number.isInteger,
        message: "quantity must be an integer",
      },
    },
    status: {
      type: String,
      required: true,
      trim: true,
      enum: ["active", "picked_up", "expired", "cancelled"],
      default: "active",
    },
    tokenHash: {
      type: String,
      required: false,
      default: null,
      select: false,
      trim: true,
      validate: {
        validator(value) {
          if (value === null || value === undefined) return true;
          return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
        },
        message: "tokenHash must be a 64-character lowercase hex SHA-256 digest when present",
      },
    },
    productSnapshot: {
      type: productSnapshotSchema,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      validate: {
        validator(value) {
          if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
            return false;
          }
          if (!(this.createdAt instanceof Date) || Number.isNaN(this.createdAt.getTime())) {
            return false;
          }
          const expected = this.createdAt.getTime() + RESERVATION_HOLD_MS;
          return value.getTime() >= this.createdAt.getTime() && value.getTime() === expected;
        },
        message: "expiresAt must equal createdAt + 30 minutes",
      },
    },
    pickedUpAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    expiredAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: {
      currentTime: () => new Date(now()),
    },
    toJSON: {
      flattenMaps: true,
      transform(_doc, ret) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        delete ret.tokenHash;
        return ret;
      },
    },
  }
);

// NOTE: The API layer must never accept `expiresAt` from clients.
// This pre-validate hook always sets `createdAt` from `clock.now()` and
// derives `expiresAt` as `createdAt + 30 minutes` on new documents.
reservationSchema.pre("validate", function setReservationTimestamps() {
  if (this.isNew) {
    this.createdAt = new Date(now());
    this.expiresAt = new Date(this.createdAt.getTime() + RESERVATION_HOLD_MS);
  }
});

reservationSchema.index({ status: 1, expiresAt: 1 });
reservationSchema.index({ storeId: 1, status: 1, createdAt: -1 });
reservationSchema.index({ productId: 1, status: 1 });
reservationSchema.index({ customerId: 1, createdAt: -1 });

const Reservation = mongoose.model("Reservation", reservationSchema);
export default Reservation;
