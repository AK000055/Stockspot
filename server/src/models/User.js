import mongoose from "mongoose";
import { now } from "../config/clock.js";

const recoveryCodeHashSchema = new mongoose.Schema(
  {
    codeHash: {
      type: String,
      required: true,
      match: [/^[0-9a-f]{64}$/, "codeHash must be a SHA-256 hex digest"],
    },
    usedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Invalid email format"],
    },
    passwordHash: {
      type: String,
      required: true,
      trim: true,
      select: false,
    },
    role: {
      type: String,
      required: true,
      trim: true,
      enum: ["customer", "store_admin", "platform_reviewer"],
      default: "store_admin",
    },
    totpEnabled: {
      type: Boolean,
      default: false,
    },
    totpSecretEncrypted: {
      type: String,
      default: null,
      select: false,
    },
    totpPendingSecretEncrypted: {
      type: String,
      default: null,
      select: false,
    },
    totpRecoveryCodeHashes: {
      type: [recoveryCodeHashSchema],
      default: [],
      select: false,
    },
    totpFailedAttempts: {
      type: Number,
      default: 0,
      select: false,
    },
    totpLockedUntil: {
      type: Date,
      default: null,
      select: false,
    },
    totpLastUsedStep: {
      type: Number,
      default: null,
      select: false,
    },
  },
  {
    timestamps: {
      currentTime: () => new Date(now()),
    },
    toJSON: {
      transform(_doc, ret) {
        ret.id = String(ret._id);
        ret.totpEnabled = Boolean(ret.totpEnabled);
        delete ret._id;
        delete ret.__v;
        delete ret.passwordHash;
        delete ret.totpSecretEncrypted;
        delete ret.totpPendingSecretEncrypted;
        delete ret.totpRecoveryCodeHashes;
        delete ret.totpFailedAttempts;
        delete ret.totpLockedUntil;
        delete ret.totpLastUsedStep;
        return ret;
      },
    },
  }
);

userSchema.index({ email: 1 }, { unique: true });

const User = mongoose.model("User", userSchema);
export default User;
