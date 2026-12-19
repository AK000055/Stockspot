export class AppError extends Error {
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

export function notFoundHandler(_req, res) {
  return res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: "Route not found",
    },
  });
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Malformed JSON",
      },
    });
  }

  if (err?.type === "entity.too.large" || err?.status === 413) {
    return res.status(413).json({
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body exceeds size limit",
      },
    });
  }

  if (err?.code === 11000) {
    let message = "Duplicate resource conflict";
    if (err.keyPattern?.email) {
      message = "An account with this email already exists";
    } else if (err.keyPattern?.sku) {
      message = "A product with this SKU already exists in this store";
    }
    return res.status(409).json({
      error: {
        code: "CONFLICT",
        message,
      },
    });
  }

  if (err instanceof AppError) {
    const payload = {
      code: err.code,
      message: err.message,
    };
    if (err.details) {
      payload.details = err.details;
    }
    return res.status(err.statusCode).json({ error: payload });
  }

  if (err?.name === "CastError") {
    return res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        details: err.path ? [{ field: String(err.path), message: "Invalid value" }] : [],
      },
    });
  }

  if (err?.name === "ValidationError") {
    const details = Object.entries(err.errors || {}).map(([field, fieldErr]) => ({
      field,
      message: fieldErr.message || "Invalid value",
    }));
    return res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        details,
      },
    });
  }

  console.error("Unhandled server error:", err);
  return res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "Something went wrong",
    },
  });
}
