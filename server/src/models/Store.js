import mongoose from "mongoose";
import { now } from "../config/clock.js";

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

const Store = mongoose.model("Store", storeSchema);
export default Store;
