import mongoose from "mongoose";
import { now } from "../config/clock.js";

const storeLocationSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["Point"],
      required: true,
    },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator(coords) {
          if (!Array.isArray(coords) || coords.length !== 2) return false;
          const [lng, lat] = coords;
          return (
            Number.isFinite(lng) &&
            Number.isFinite(lat) &&
            lng >= -180 &&
            lng <= 180 &&
            lat >= -90 &&
            lat <= 90
          );
        },
        message: "location coordinates must be [longitude, latitude] within valid ranges",
      },
    },
  },
  { _id: false }
);

const storeSchema = new mongoose.Schema(
  {
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: "User",
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    city: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      minlength: 2,
      maxlength: 60,
    },
    pinCode: {
      type: String,
      required: true,
      trim: true,
      match: [/^\d{6}$/, "pinCode must be a 6-digit number"],
    },
    mallName: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator(value) {
          if (value === null || value === undefined) return true;
          return typeof value === "string" && value.length >= 1 && value.length <= 100;
        },
        message: "mallName must be between 1 and 100 characters when provided",
      },
    },
    address: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 200,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      match: [/^\d{10}$/, "phone must be a 10-digit number"],
    },
    location: {
      type: storeLocationSchema,
      required: false,
      default: undefined,
    },
    gstin: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
      validate: {
        validator(value) {
          if (value === null || value === undefined) return true;
          return typeof value === "string" && /^[0-9A-Z]{15}$/.test(value);
        },
        message: "gstin must be a 15-character uppercase alphanumeric string",
      },
    },
    verificationStatus: {
      type: String,
      required: true,
      enum: ["unverified", "pending", "verified", "rejected"],
      default: "unverified",
    },
    verificationRequestedAt: {
      type: Date,
      default: null,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator(value) {
          if (value === null || value === undefined) return true;
          return typeof value === "string" && value.length >= 1 && value.length <= 300;
        },
        message: "rejectionReason must be between 1 and 300 characters when provided",
      },
    },
  },
  {
    timestamps: {
      currentTime: () => new Date(now()),
    },
    toJSON: {
      transform(_doc, ret) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

storeSchema.index({ createdBy: 1 });
storeSchema.index({ city: 1, pinCode: 1 });
storeSchema.index({ pinCode: 1 });
storeSchema.index({ location: "2dsphere" }, { sparse: true });
storeSchema.index({ verificationStatus: 1, createdAt: -1 });

const Store = mongoose.model("Store", storeSchema);
export default Store;
