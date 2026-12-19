import { getStoredAuth } from "../lib/storage.js";

export class ApiError extends Error {
  constructor(status, code, message, details = [], retryAfter = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = Array.isArray(details) ? details : [];
    this.retryAfter = retryAfter;
  }
}

let unauthorizedHandler = null;

export function registerUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) {
      unauthorizedHandler = null;
    }
  };
}

function parseRetryAfter(headerValue) {
  if (!headerValue) {
    return null;
  }
  const asSeconds = Number(headerValue);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.ceil(asSeconds);
  }
  const targetMs = Date.parse(headerValue);
  if (!Number.isNaN(targetMs)) {
    return Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
  }
  return null;
}

function formatWaitDuration(seconds) {
  if (seconds === null || seconds <= 0) {
    return "a short time";
  }
  if (seconds < 60) {
    return `${seconds} second${seconds === 1 ? "" : "s"}`;
  }
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

const API_BASE_URL = String(import.meta.env?.VITE_API_BASE_URL || "").replace(/\/+$/, "");

function resolveApiUrl(path) {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  return API_BASE_URL ? `${API_BASE_URL}${path}` : path;
}

function buildUnavailableError() {
  return new ApiError(
    503,
    "SERVICE_UNAVAILABLE",
    "Backend service is unavailable. Make sure the StockSpot API server is running and try again."
  );
}

async function performApiFetch(path, fetchOptions) {
  try {
    return await fetch(resolveApiUrl(path), fetchOptions);
  } catch {
    throw buildUnavailableError();
  }
}

async function parseErrorResponse(
  response,
  { attachedBearer = false, defaultMessage = "Request failed" } = {}
) {
  let data = null;
  const contentType = response.headers?.get?.("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (response.status >= 500) {
    const serverCode = data?.error?.code;
    if (serverCode === "DATABASE_UNAVAILABLE") {
      throw new ApiError(
        response.status,
        "DATABASE_UNAVAILABLE",
        data.error.message || "Database connection is not ready. Please try again shortly."
      );
    }

    if (
      serverCode === "SERVICE_UNAVAILABLE" ||
      response.status === 502 ||
      response.status === 503 ||
      response.status === 504 ||
      !serverCode
    ) {
      throw new ApiError(
        response.status,
        "SERVICE_UNAVAILABLE",
        data?.error?.message || "Backend service is temporarily unavailable. Please try again."
      );
    }

    throw new ApiError(
      response.status,
      serverCode || "INTERNAL_ERROR",
      "Something went wrong. Please try again."
    );
  }

  if (response.status === 401 && attachedBearer && typeof unauthorizedHandler === "function") {
    unauthorizedHandler();
  }

  const code = data?.error?.code || "REQUEST_ERROR";
  const details = Array.isArray(data?.error?.details) ? data.error.details : [];
  let message = data?.error?.message || defaultMessage;
  let retryAfter = null;

  if (response.status === 429) {
    retryAfter = parseRetryAfter(response.headers?.get?.("Retry-After"));
    const waitLabel = formatWaitDuration(retryAfter);
    message = `Too many attempts. Please wait ${waitLabel} before trying again.`;
  }

  throw new ApiError(response.status, code, message, details, retryAfter);
}

export async function apiFetch(
  path,
  { method = "GET", body, attachAuth = false } = {}
) {
  const headers = {};
  let attachedBearer = false;

  if (attachAuth) {
    const auth = getStoredAuth();
    if (auth?.token) {
      headers.Authorization = `Bearer ${auth.token}`;
      attachedBearer = true;
    }
  }

  const fetchOptions = {
    method,
    headers,
  };

  // Omit Content-Type when no body or when sending FormData (browser sets multipart boundary).
  if (body instanceof FormData) {
    fetchOptions.body = body;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    fetchOptions.body = JSON.stringify(body);
  }

  const response = await performApiFetch(path, fetchOptions);

  if (!response.ok) {
    await parseErrorResponse(response, { attachedBearer, defaultMessage: "Request failed" });
  }

  let data = null;
  const contentType = response.headers?.get?.("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  return data;
}

export async function apiFetchBlob(path, { attachAuth = true } = {}) {
  const headers = {};
  let attachedBearer = false;
  if (attachAuth) {
    const auth = getStoredAuth();
    if (auth?.token) {
      headers.Authorization = `Bearer ${auth.token}`;
      attachedBearer = true;
    }
  }

  const response = await performApiFetch(path, { method: "GET", headers });

  if (!response.ok) {
    await parseErrorResponse(response, {
      attachedBearer,
      defaultMessage: "Could not download document.",
    });
  }

  return response.blob();
}
