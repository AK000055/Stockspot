const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;
const ATTRIBUTE_KEY_REGEX = /^[a-z0-9_]{1,30}$/;

function sendValidationError(res, details) {
  return res.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Validation failed",
      details,
    },
  });
}

export function isValidObjectId(value) {
  return typeof value === "string" && OBJECT_ID_REGEX.test(value);
}

export function validateObjectId(paramName) {
  return (req, res, next) => {
    const id = req.params?.[paramName];
    if (!isValidObjectId(id)) {
      return sendValidationError(res, [
        { field: paramName, message: `${paramName} must be a valid ObjectId` },
      ]);
    }
    return next();
  };
}

function validateStringField(field, rawValue, rules, details) {
  if (typeof rawValue !== "string") {
    details.push({ field, message: `${field} must be a string` });
    return undefined;
  }

  let value = rules.trim === false ? rawValue : rawValue.trim();
  if (rules.lowercase) {
    value = value.toLowerCase();
  } else if (rules.uppercase) {
    value = value.toUpperCase();
  }

  if (rules.minLength !== undefined && value.length < rules.minLength) {
    details.push({
      field,
      message: `${field} must be at least ${rules.minLength} characters`,
    });
    return undefined;
  }

  if (rules.maxLength !== undefined && value.length > rules.maxLength) {
    details.push({
      field,
      message: `${field} must be at most ${rules.maxLength} characters`,
    });
    return undefined;
  }

  if (rules.maxBytes !== undefined && Buffer.byteLength(value, "utf8") > rules.maxBytes) {
    details.push({
      field,
      message: `${field} must be at most ${rules.maxBytes} bytes`,
    });
    return undefined;
  }

  if (rules.pattern && !rules.pattern.test(value)) {
    details.push({
      field,
      message: rules.patternMessage || `${field} has an invalid format`,
    });
    return undefined;
  }

  if (rules.enum && !rules.enum.includes(value)) {
    details.push({
      field,
      message: `${field} must be one of: ${rules.enum.join(", ")}`,
    });
    return undefined;
  }

  return value;
}

function validateNumberField(field, rawValue, rules, details) {
  if (typeof rawValue !== "number" || !Number.isFinite(rawValue)) {
    details.push({ field, message: `${field} must be a finite number` });
    return undefined;
  }

  if (rules.integer && !Number.isInteger(rawValue)) {
    details.push({ field, message: `${field} must be an integer` });
    return undefined;
  }

  if (rules.nonZero && rawValue === 0) {
    details.push({ field, message: `${field} must be non-zero` });
    return undefined;
  }

  if (rules.min !== undefined && rawValue < rules.min) {
    details.push({ field, message: `${field} must be at least ${rules.min}` });
    return undefined;
  }

  if (rules.max !== undefined && rawValue > rules.max) {
    details.push({ field, message: `${field} must be at most ${rules.max}` });
    return undefined;
  }

  return rawValue;
}

function validateBooleanField(field, rawValue, rules, details) {
  if (typeof rawValue !== "boolean") {
    details.push({ field, message: `${field} must be a boolean` });
    return undefined;
  }

  if (rules.literalTrue && rawValue !== true) {
    details.push({ field, message: `${field} must be true` });
    return undefined;
  }

  return rawValue;
}

function validateAttributesField(field, rawValue, details) {
  if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) {
    details.push({ field, message: `${field} must be a plain key-value object` });
    return undefined;
  }

  const entries = Object.entries(rawValue);
  if (entries.length > 20) {
    details.push({ field, message: `${field} may have at most 20 entries` });
    return undefined;
  }

  const normalized = {};
  for (const [rawKey, rawVal] of entries) {
    const key = rawKey.trim().toLowerCase();
    if (!ATTRIBUTE_KEY_REGEX.test(key)) {
      details.push({
        field: `${field}.${rawKey}`,
        message: "Attribute keys must match /^[a-z0-9_]{1,30}$/",
      });
      continue;
    }

    if (typeof rawVal !== "string") {
      details.push({
        field: `${field}.${key}`,
        message: "Attribute value must be a string",
      });
      continue;
    }

    const trimmedVal = rawVal.trim();
    if (trimmedVal.length < 1 || trimmedVal.length > 60) {
      details.push({
        field: `${field}.${key}`,
        message: "Attribute value must be 1 to 60 characters",
      });
      continue;
    }

    normalized[key] = trimmedVal;
  }

  return normalized;
}

export function validateBody(
  schema,
  { minFields = 0, forbiddenMessages = {}, pairedFields = [] } = {}
) {
  const allowedFields = Object.keys(schema);

  return (req, res, next) => {
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return sendValidationError(res, [
        { field: "body", message: "Request body must be a JSON object" },
      ]);
    }

    const details = [];
    const sanitized = {};

    for (const key of Object.keys(body)) {
      if (!allowedFields.includes(key)) {
        details.push({
          field: key,
          message: forbiddenMessages[key] || `Unknown field '${key}' is not allowed`,
        });
      }
    }

    if (minFields > 0 && Object.keys(body).length === 0) {
      details.push({
        field: "body",
        message: "At least one updatable field must be provided",
      });
    }

    for (const [field, rules] of Object.entries(schema)) {
      const hasField = Object.hasOwn(body, field);
      const rawValue = body[field];

      if (!hasField || rawValue === undefined) {
        if (rules.required) {
          details.push({ field, message: `${field} is required` });
        }
        continue;
      }

      if (rawValue === null) {
        if (rules.nullable) {
          sanitized[field] = null;
        } else {
          details.push({
            field,
            message: rules.required ? `${field} is required` : `${field} cannot be null`,
          });
        }
        continue;
      }

      if (rules.type === "string") {
        const val = validateStringField(field, rawValue, rules, details);
        if (val !== undefined) sanitized[field] = val;
      } else if (rules.type === "number") {
        const val = validateNumberField(field, rawValue, rules, details);
        if (val !== undefined) sanitized[field] = val;
      } else if (rules.type === "boolean") {
        const val = validateBooleanField(field, rawValue, rules, details);
        if (val !== undefined) sanitized[field] = val;
      } else if (rules.type === "attributes") {
        const val = validateAttributesField(field, rawValue, details);
        if (val !== undefined) sanitized[field] = val;
      }
    }

    for (const [firstField, secondField] of pairedFields) {
      const hasFirst = Object.hasOwn(body, firstField) && body[firstField] !== undefined;
      const hasSecond = Object.hasOwn(body, secondField) && body[secondField] !== undefined;
      if (hasFirst !== hasSecond) {
        const missingField = hasFirst ? secondField : firstField;
        details.push({
          field: missingField,
          message: `${firstField} and ${secondField} must be provided together`,
        });
      }
    }

    if (details.length > 0) {
      return sendValidationError(res, details);
    }

    req.body = sanitized;
    return next();
  };
}

export function validateQuery(schema) {
  const allowedFields = Object.keys(schema);

  return (req, res, next) => {
    const query = req.query || {};
    const details = [];
    const sanitized = {};

    for (const key of Object.keys(query)) {
      if (!allowedFields.includes(key)) {
        details.push({ field: key, message: `Unknown query parameter '${key}'` });
      }
    }

    for (const [field, rules] of Object.entries(schema)) {
      const rawValue = query[field];
      if (rawValue === undefined) {
        if (rules.default !== undefined) {
          sanitized[field] = rules.default;
        }
        continue;
      }

      if (Array.isArray(rawValue)) {
        details.push({ field, message: `${field} must appear at most once` });
        continue;
      }

      if (rules.type === "string") {
        const val = validateStringField(field, rawValue, rules, details);
        if (val !== undefined) sanitized[field] = val;
      } else if (rules.type === "integer") {
        const trimmed = String(rawValue).trim();
        if (!/^-?\d+$/.test(trimmed)) {
          details.push({ field, message: `${field} must be an integer` });
          continue;
        }
        const parsed = Number.parseInt(trimmed, 10);
        const val = validateNumberField(
          field,
          parsed,
          { ...rules, integer: true },
          details
        );
        if (val !== undefined) sanitized[field] = val;
      }
    }

    if (details.length > 0) {
      return sendValidationError(res, details);
    }

    req.validatedQuery = sanitized;
    return next();
  };
}

export function validateEmptyBody(req, res, next) {
  const body = req.body;
  const contentLength = Number(req.get("content-length") || 0);
  const hasTransferEncoding = Boolean(req.get("transfer-encoding"));

  if (body === undefined) {
    if (hasTransferEncoding || contentLength > 0) {
      return sendValidationError(res, [
        { field: "body", message: "Request body is not allowed on this endpoint" },
      ]);
    }
    return next();
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return sendValidationError(res, [
      { field: "body", message: "Request body is not allowed on this endpoint" },
    ]);
  }
  const keys = Object.keys(body);
  if (keys.length > 0) {
    return sendValidationError(
      res,
      keys.map((field) => ({
        field,
        message: `Unknown field '${field}' is not allowed`,
      }))
    );
  }
  return next();
}
