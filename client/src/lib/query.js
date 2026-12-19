export const SEARCH_SORT_OPTIONS = [
  "price_asc",
  "price_desc",
  "stock_desc",
  "newest",
  "distance",
];
export const SEARCH_RADIUS_OPTIONS = [1, 5, 10, 25, 50];
export const DEFAULT_SEARCH_RADIUS_KM = 25;
export const RESERVATION_STATUS_VALUES = ["active", "picked_up", "expired", "cancelled"];
export const ADMIN_VERIFICATION_STATUSES = ["pending", "verified", "rejected", "suspended"];
export const ATTRIBUTE_KEY_REGEX = /^[a-z0-9_]{1,30}$/;

function parseFiniteInRange(value, min, max) {
  if (value === "" || value === null || value === undefined || typeof value === "boolean") {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    return null;
  }
  return num;
}

function appendTrimmedString(params, key, value, maxLength) {
  if (typeof value !== "string") {
    return;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return;
  }
  params.set(key, maxLength ? trimmed.slice(0, maxLength) : trimmed);
}

function appendNonNegativeNumber(params, key, value) {
  if (value === "" || value === null || value === undefined) {
    return;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return;
  }
  params.set(key, String(num));
}

function appendPositiveInt(params, key, value, max) {
  if (value === "" || value === null || value === undefined) {
    return;
  }
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) {
    return;
  }
  if (max !== undefined && num > max) {
    return;
  }
  params.set(key, String(num));
}

export function serializeSearchParams(filters = {}) {
  const params = new URLSearchParams();

  appendTrimmedString(params, "q", filters.q, 100);
  appendTrimmedString(params, "category", filters.category?.toLowerCase(), 50);
  appendTrimmedString(params, "brand", filters.brand, 80);
  appendTrimmedString(params, "city", filters.city?.toLowerCase(), 60);

  if (typeof filters.pinCode === "string") {
    const trimmedPin = filters.pinCode.trim();
    if (/^\d{6}$/.test(trimmedPin)) {
      params.set("pinCode", trimmedPin);
    }
  }

  appendTrimmedString(params, "mallName", filters.mallName, 100);

  const lat = parseFiniteInRange(filters.lat, -90, 90);
  const lng = parseFiniteInRange(filters.lng, -180, 180);
  const hasCoordinates = lat !== null && lng !== null;

  if (hasCoordinates) {
    params.set("lat", String(lat));
    params.set("lng", String(lng));
    const radiusKm = parseFiniteInRange(filters.radiusKm, 0.1, 50);
    if (radiusKm !== null) {
      params.set("radiusKm", String(radiusKm));
    }
  }

  appendNonNegativeNumber(params, "minPrice", filters.minPrice);
  appendNonNegativeNumber(params, "maxPrice", filters.maxPrice);

  const attrEntries = Array.isArray(filters.attributes)
    ? filters.attributes.map((item) => [item?.key, item?.value])
    : filters.attributes && typeof filters.attributes === "object"
      ? Object.entries(filters.attributes)
      : [];

  let attrCount = 0;
  const seenKeys = new Set();
  for (const [rawKey, rawValue] of attrEntries) {
    if (attrCount >= 10) {
      break;
    }
    if (typeof rawKey !== "string" || typeof rawValue !== "string") {
      continue;
    }
    const key = rawKey.trim().toLowerCase();
    const val = rawValue.trim();
    if (!ATTRIBUTE_KEY_REGEX.test(key) || !val || val.length > 60 || seenKeys.has(key)) {
      continue;
    }
    seenKeys.add(key);
    params.set(`attr.${key}`, val);
    attrCount += 1;
  }

  if (filters.inStockOnly === true || filters.inStockOnly === "true") {
    params.set("inStockOnly", "true");
  } else if (filters.inStockOnly === false || filters.inStockOnly === "false") {
    params.set("inStockOnly", "false");
  }

  if (filters.sort === "distance") {
    params.set("sort", hasCoordinates ? "distance" : "price_asc");
  } else if (typeof filters.sort === "string" && SEARCH_SORT_OPTIONS.includes(filters.sort)) {
    params.set("sort", filters.sort);
  }

  appendPositiveInt(params, "page", filters.page);
  appendPositiveInt(params, "limit", filters.limit, 100);

  return params;
}

export function serializeStoreProductsParams({ category, page, limit } = {}) {
  const params = new URLSearchParams();
  appendTrimmedString(params, "category", category?.toLowerCase(), 50);
  appendPositiveInt(params, "page", page);
  appendPositiveInt(params, "limit", limit, 100);
  return params;
}

export function serializeStoreReservationsParams({ status, page, limit } = {}) {
  const params = new URLSearchParams();
  if (typeof status === "string" && RESERVATION_STATUS_VALUES.includes(status)) {
    params.set("status", status);
  }
  appendPositiveInt(params, "page", page);
  appendPositiveInt(params, "limit", limit, 100);
  return params;
}

export function serializeCustomerReservationsParams({ status, page, limit } = {}) {
  return serializeStoreReservationsParams({ status, page, limit });
}

export function serializeAdminVerificationsParams({ status, page, limit } = {}) {
  const params = new URLSearchParams();
  if (typeof status === "string" && ADMIN_VERIFICATION_STATUSES.includes(status)) {
    params.set("status", status);
  }
  if (Number.isInteger(Number(page)) && Number(page) > 1) {
    appendPositiveInt(params, "page", page);
  }
  if (limit !== undefined && limit !== null && limit !== "" && Number(limit) !== 20) {
    appendPositiveInt(params, "limit", limit, 100);
  }
  return params;
}
