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
      required: true,
      trim: true,
      match: [/^[0-9a-f]{64}$/, "tokenHash must be a 64-character lowercase hex SHA-256 digest"],
    },
    productSnapshot: {
      type: productSnapshotSchema,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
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
    timestamps: true,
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

reservationSchema.pre("validate", function setExpiresAtFromClock() {
  if (this.isNew && !this.expiresAt) {
    this.expiresAt = new Date(now() + RESERVATION_HOLD_MS);
  }
});

reservationSchema.index({ status: 1, expiresAt: 1 });
reservationSchema.index({ storeId: 1, status: 1, createdAt: -1 });
reservationSchema.index({ productId: 1, status: 1 });

const Reservation = mongoose.model("Reservation", reservationSchema);
export default Reservation;
