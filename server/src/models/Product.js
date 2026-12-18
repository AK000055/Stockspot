import mongoose from "mongoose";
import { now } from "../config/clock.js";

const ATTRIBUTE_KEY_REGEX = /^[a-z0-9_]{1,30}$/;

export function validateAttributesMap(value) {
  if (!value || !(value instanceof Map)) {
    return false;
  }
  if (value.size > 20) {
    return false;
  }
  for (const [key, rawVal] of value.entries()) {
    if (typeof key !== "string" || !ATTRIBUTE_KEY_REGEX.test(key)) {
      return false;
    }
    if (typeof rawVal !== "string") {
      return false;
    }
    const trimmed = rawVal.trim();
    if (trimmed.length < 1 || trimmed.length > 60) {
      return false;
    }
  }
  return true;
}

export function createAttributesField() {
  return {
    type: Map,
    of: {
      type: String,
      trim: true,
    },
    required: true,
    default: () => new Map(),
    validate: {
      validator: validateAttributesMap,
      message:
        "attributes must have at most 20 entries with [a-z0-9_]{1,30} keys and string values of length 1 to 60",
    },
  };
}

const productSchema = new mongoose.Schema(
  {
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: "Store",
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    brand: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 80,
    },
    category: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      minlength: 2,
      maxlength: 50,
    },
    sku: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator(value) {
          if (value === null || value === undefined) return true;
          return typeof value === "string" && value.length >= 1 && value.length <= 64;
        },
        message: "sku must be between 1 and 64 characters when provided",
      },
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
    stock: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      max: 1000000,
      validate: {
        validator: Number.isInteger,
        message: "stock must be an integer",
      },
    },
    attributes: createAttributesField(),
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
        return ret;
      },
    },
  }
);

productSchema.index({ storeId: 1, category: 1 });
productSchema.index(
  { storeId: 1, sku: 1 },
  { unique: true, partialFilterExpression: { sku: { $type: "string" } } }
);
productSchema.index({ category: 1, stock: 1, price: 1 });
productSchema.index({ brand: 1, stock: 1 });
productSchema.index({ storeId: 1, stock: 1, price: 1 });

const Product = mongoose.model("Product", productSchema);
export default Product;
