import mongoose from "mongoose";
import { now } from "../config/clock.js";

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
      enum: ["store_admin", "platform_reviewer"],
      default: "store_admin",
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
        delete ret.passwordHash;
        return ret;
      },
    },
  }
);

userSchema.index({ email: 1 }, { unique: true });

const User = mongoose.model("User", userSchema);
export default User;
