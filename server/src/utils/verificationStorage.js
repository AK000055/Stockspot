import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import { now } from "../config/clock.js";
import { AppError } from "../middleware/errorHandler.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_UPLOAD_ROOT = path.resolve(__dirname, "../../uploads/verifications");

export const MAX_VERIFICATION_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_VERIFICATION_FILES = 3;

const MIME_TO_EXT = {
  "application/pdf": ".pdf",
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
};

export function getVerificationUploadRoot() {
  const raw =
    typeof process.env.VERIFICATION_UPLOAD_DIR === "string"
      ? process.env.VERIFICATION_UPLOAD_DIR.trim()
      : "";
  return raw ? path.resolve(raw) : DEFAULT_UPLOAD_ROOT;
}

function detectMagicMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // %PDF-
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return "application/pdf";
  }

  // PNG signature
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG SOI
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

function sanitizeDisplayFilename(rawName) {
  const base = path.basename(String(rawName || "document")).replace(/[^\w.\- ()]/g, "_");
  return base.slice(0, 120) || "document";
}

const uploadInstance = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_VERIFICATION_FILE_BYTES,
    files: MAX_VERIFICATION_FILES,
    fields: 10,
  },
  fileFilter(_req, file, cb) {
    if (!Object.hasOwn(MIME_TO_EXT, file.mimetype)) {
      cb(
        new AppError(400, "VALIDATION_ERROR", "Validation failed", [
          {
            field: "documents",
            message: "Verification documents must be PDF, PNG, JPEG, or WEBP files",
          },
        ])
      );
      return;
    }
    cb(null, true);
  },
});

export function parseOptionalVerificationMultipart(req, res, next) {
  if (!req.is("multipart/form-data")) {
    return next();
  }

  uploadInstance.array("documents", MAX_VERIFICATION_FILES)(req, res, (err) => {
    if (!err) {
      return next();
    }
    if (err instanceof AppError) {
      return next(err);
    }
    if (err instanceof multer.MulterError) {
      const msg =
        err.code === "LIMIT_FILE_SIZE"
          ? "Each verification file must be at most 2 MB"
          : err.code === "LIMIT_FILE_COUNT"
            ? `At most ${MAX_VERIFICATION_FILES} verification files may be uploaded`
            : "Invalid file upload field; use 'documents'";
      return next(
        new AppError(400, "VALIDATION_ERROR", "Validation failed", [
          { field: "documents", message: msg },
        ])
      );
    }
    return next(err);
  });
}

export async function saveVerifiedDocuments(storeId, files = []) {
  if (!Array.isArray(files) || files.length === 0) {
    return [];
  }

  const rootDir = getVerificationUploadRoot();
  const storeDir = path.join(rootDir, String(storeId));
  await fs.mkdir(storeDir, { recursive: true });

  const uploadedAt = new Date(now());
  const saved = [];

  for (const file of files) {
    const detectedMime = detectMagicMime(file.buffer);
    if (!detectedMime || detectedMime !== file.mimetype) {
      throw new AppError(400, "VALIDATION_ERROR", "Validation failed", [
        {
          field: "documents",
          message: "File content does not match an allowed PDF, PNG, JPEG, or WEBP signature",
        },
      ]);
    }

    const id = crypto.randomUUID();
    const ext = MIME_TO_EXT[detectedMime];
    const safeFile = `${id}${ext}`;
    const storageKey = path.posix.join(String(storeId), safeFile);
    const fullPath = path.join(rootDir, String(storeId), safeFile);

    await fs.writeFile(fullPath, file.buffer);
    saved.push({
      id,
      originalName: sanitizeDisplayFilename(file.originalname),
      mimeType: detectedMime,
      sizeBytes: file.size,
      storageKey,
      uploadedAt,
    });
  }

  return saved;
}

export function resolvePrivateDocumentPath(storageKey) {
  const rootDir = getVerificationUploadRoot();
  const resolved = path.resolve(rootDir, String(storageKey || ""));
  if (!resolved.startsWith(`${rootDir}${path.sep}`)) {
    throw new AppError(400, "VALIDATION_ERROR", "Invalid document path");
  }
  return resolved;
}
