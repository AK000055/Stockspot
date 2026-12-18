export function validateBody(schema) {
  const allowedFields = Object.keys(schema);

  return (req, res, next) => {
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed",
          details: [{ field: "body", message: "Request body must be a JSON object" }],
        },
      });
    }

    const details = [];
    const sanitized = {};

    for (const key of Object.keys(body)) {
      if (!allowedFields.includes(key)) {
        details.push({ field: key, message: `Unknown field '${key}' is not allowed` });
      }
    }

    for (const [field, rules] of Object.entries(schema)) {
      const rawValue = body[field];

      if (rawValue === undefined || rawValue === null) {
        if (rules.required) {
          details.push({ field, message: `${field} is required` });
        }
        continue;
      }

      if (rules.type === "string") {
        if (typeof rawValue !== "string") {
          details.push({ field, message: `${field} must be a string` });
          continue;
        }

        let value = rules.trim === false ? rawValue : rawValue.trim();
        if (rules.lowercase) {
          value = value.toLowerCase();
        }

        if (rules.minLength !== undefined && value.length < rules.minLength) {
          details.push({
            field,
            message: `${field} must be at least ${rules.minLength} characters`,
          });
          continue;
        }

        if (rules.maxLength !== undefined && value.length > rules.maxLength) {
          details.push({
            field,
            message: `${field} must be at most ${rules.maxLength} characters`,
          });
          continue;
        }

        if (rules.maxBytes !== undefined && Buffer.byteLength(value, "utf8") > rules.maxBytes) {
          details.push({
            field,
            message: `${field} must be at most ${rules.maxBytes} bytes`,
          });
          continue;
        }

        if (rules.pattern && !rules.pattern.test(value)) {
          details.push({
            field,
            message: rules.patternMessage || `${field} has an invalid format`,
          });
          continue;
        }

        sanitized[field] = value;
      }
    }

    if (details.length > 0) {
      return res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed",
          details,
        },
      });
    }

    req.body = sanitized;
    return next();
  };
}
