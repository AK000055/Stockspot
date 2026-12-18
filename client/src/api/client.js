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

export async function apiFetch(
  path,
  { method = "GET", body, attachAuth = false, reservationToken } = {}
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

  if (typeof reservationToken === "string" && reservationToken.trim()) {
    headers["X-Reservation-Token"] = reservationToken.trim();
  }

  const fetchOptions = {
    method,
    headers,
  };

  // Omit Content-Type and body when no body is supplied (cancel/pickup require empty requests).
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    fetchOptions.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, fetchOptions);
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Unable to reach the server. Check your connection.");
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

  if (!response.ok) {
    if (response.status >= 500) {
      throw new ApiError(
        response.status,
        "INTERNAL_ERROR",
        "Something went wrong. Please try again."
      );
    }

    if (response.status === 401 && attachedBearer && typeof unauthorizedHandler === "function") {
      unauthorizedHandler();
    }

    const code = data?.error?.code || "REQUEST_ERROR";
    const details = Array.isArray(data?.error?.details) ? data.error.details : [];
    let message = data?.error?.message || "Request failed";
    let retryAfter = null;

    if (response.status === 429) {
      retryAfter = parseRetryAfter(response.headers?.get?.("Retry-After"));
      const waitLabel = formatWaitDuration(retryAfter);
      message = `Too many attempts. Please wait ${waitLabel} before trying again.`;
    }

    throw new ApiError(response.status, code, message, details, retryAfter);
  }

  return data;
}
