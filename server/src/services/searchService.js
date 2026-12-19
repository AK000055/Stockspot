import Store from "../models/Store.js";
import Product from "../models/Product.js";
import { AppError } from "../middleware/errorHandler.js";
import { escapeRegex } from "../utils/regex.js";
import { releaseExpiredReservations } from "./expiryService.js";

const PIN_CODE_REGEX = /^\d{6}$/;
const ATTRIBUTE_KEY_REGEX = /^[a-z0-9_]{1,30}$/;
const ALLOWED_SORTS = new Set(["price_asc", "price_desc", "stock_desc", "newest", "distance"]);
const SCALAR_QUERY_KEYS = new Set([
  "q",
  "category",
  "brand",
  "city",
  "pinCode",
  "mallName",
  "lat",
  "lng",
  "radiusKm",
  "minPrice",
  "maxPrice",
  "inStockOnly",
  "sort",
  "page",
  "limit",
]);

const EARTH_RADIUS_KM = 6371;
const EARTH_SPHERE_RADIUS_KM = 6378.1;
const DEFAULT_RADIUS_KM = 25;
const MAX_MATCHING_STORES = 500;
const MAX_DISTANCE_PRODUCTS = 5000;

const SORT_MAP = {
  price_asc: { price: 1, _id: 1 },
  price_desc: { price: -1, _id: 1 },
  stock_desc: { stock: -1, _id: 1 },
  newest: { createdAt: -1, _id: 1 },
};

export function computeHaversineDistanceKm(lat1, lng1, lat2, lng2) {
  const toRadians = (deg) => (deg * Math.PI) / 180;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const rLat1 = toRadians(lat1);
  const rLat2 = toRadians(lat2);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const km = EARTH_RADIUS_KM * c;
  return Math.round(km * 10) / 10;
}

export function formatPublicStoreRef(store) {
  if (!store) return null;
  return {
    id: String(store._id),
    name: store.name,
    city: store.city,
    pinCode: store.pinCode,
    mallName: store.mallName ?? null,
    address: store.address,
    phone: store.phone,
  };
}

export function formatPublicProduct(product, store, extra = {}) {
  const attrs =
    product.attributes instanceof Map
      ? Object.fromEntries(product.attributes)
      : product.attributes && typeof product.attributes === "object"
        ? { ...product.attributes }
        : {};

  const storePayload = formatPublicStoreRef(store);
  if (storePayload && extra.includeVerification) {
    storePayload.verificationStatus = store.verificationStatus || "unverified";
  }

  const formatted = {
    id: String(product._id),
    storeId: String(product.storeId),
    name: product.name,
    brand: product.brand,
    category: product.category,
    sku: product.sku ?? null,
    price: product.price,
    stock: product.stock,
    attributes: attrs,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
    store: storePayload,
  };

  if (extra.distanceKm !== undefined) {
    formatted.distanceKm = extra.distanceKm;
  }

  return formatted;
}

function parseStrictNonNegativeNumber(raw, field, details) {
  const trimmed = raw.trim();
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) {
    details.push({ field, message: `${field} must be a non-negative number` });
    return undefined;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) {
    details.push({ field, message: `${field} must be a finite number >= 0` });
    return undefined;
  }
  return num;
}

function parseStrictNumberInRange(raw, field, { min, max }, details) {
  const trimmed = raw.trim();
  if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) {
    details.push({ field, message: `${field} must be a finite number` });
    return undefined;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < min || num > max) {
    details.push({
      field,
      message: `${field} must be between ${min} and ${max}`,
    });
    return undefined;
  }
  return num;
}

function parseStrictInteger(raw, field, { min, max }, details) {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    details.push({ field, message: `${field} must be an integer` });
    return undefined;
  }
  const num = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(num) || num < min || (max !== undefined && num > max)) {
    const msg =
      max !== undefined
        ? `${field} must be an integer between ${min} and ${max}`
        : `${field} must be an integer >= ${min}`;
    details.push({ field, message: msg });
    return undefined;
  }
  return num;
}

export function parseSearchQuery(rawQuery = {}) {
  const details = [];
  const parsed = {
    inStockOnly: true,
    sort: "price_asc",
    page: 1,
    limit: 20,
    attributes: {},
  };

  let attrCount = 0;

  for (const [rawKey, rawVal] of Object.entries(rawQuery)) {
    if (rawKey.startsWith("attr.")) {
      const attrRawName = rawKey.slice(5);
      const attrKey = attrRawName.trim().toLowerCase();

      if (!ATTRIBUTE_KEY_REGEX.test(attrKey)) {
        details.push({
          field: rawKey,
          message: "Attribute key must match /^[a-z0-9_]{1,30}$/",
        });
        continue;
      }

      if (Array.isArray(rawVal) || typeof rawVal !== "string") {
        details.push({
          field: rawKey,
          message: `${rawKey} must be a single string value`,
        });
        continue;
      }

      if (Object.hasOwn(parsed.attributes, attrKey)) {
        details.push({
          field: rawKey,
          message: `Duplicate attribute filter '${attrKey}'`,
        });
        continue;
      }

      attrCount += 1;
      if (attrCount > 10) {
        details.push({
          field: rawKey,
          message: "At most 10 attribute filters are allowed",
        });
        continue;
      }

      const trimmedVal = rawVal.trim();
      if (trimmedVal.length < 1 || trimmedVal.length > 60) {
        details.push({
          field: rawKey,
          message: "Attribute filter value must be 1 to 60 characters",
        });
        continue;
      }

      parsed.attributes[attrKey] = trimmedVal;
      continue;
    }

    if (!SCALAR_QUERY_KEYS.has(rawKey)) {
      details.push({
        field: rawKey,
        message: `Unknown query parameter '${rawKey}'`,
      });
      continue;
    }

    if (Array.isArray(rawVal)) {
      details.push({
        field: rawKey,
        message: `${rawKey} must appear at most once`,
      });
      continue;
    }

    if (typeof rawVal !== "string") {
      details.push({
        field: rawKey,
        message: `${rawKey} must be a string`,
      });
      continue;
    }

    const trimmed = rawVal.trim();

    if (rawKey === "q" || rawKey === "mallName") {
      if (trimmed.length < 1 || trimmed.length > 100) {
        details.push({
          field: rawKey,
          message: `${rawKey} must be 1 to 100 characters`,
        });
      } else {
        parsed[rawKey] = trimmed;
      }
    } else if (rawKey === "category") {
      if (trimmed.length < 1 || trimmed.length > 80) {
        details.push({
          field: "category",
          message: "category must be 1 to 80 characters",
        });
      } else {
        const lower = trimmed.toLowerCase();
        if (lower.length > 50) {
          details.push({
            field: "category",
            message: "category must be at most 50 characters",
          });
        } else {
          parsed.category = lower;
        }
      }
    } else if (rawKey === "brand") {
      if (trimmed.length < 1 || trimmed.length > 80) {
        details.push({
          field: "brand",
          message: "brand must be 1 to 80 characters",
        });
      } else {
        parsed.brand = trimmed;
      }
    } else if (rawKey === "city") {
      if (trimmed.length < 1 || trimmed.length > 60) {
        details.push({
          field: "city",
          message: "city must be 1 to 60 characters",
        });
      } else {
        parsed.city = trimmed.toLowerCase();
      }
    } else if (rawKey === "pinCode") {
      if (!PIN_CODE_REGEX.test(trimmed)) {
        details.push({
          field: "pinCode",
          message: "pinCode must be a 6-digit number",
        });
      } else {
        parsed.pinCode = trimmed;
      }
    } else if (rawKey === "lat") {
      const val = parseStrictNumberInRange(trimmed, "lat", { min: -90, max: 90 }, details);
      if (val !== undefined) parsed.lat = val;
    } else if (rawKey === "lng") {
      const val = parseStrictNumberInRange(trimmed, "lng", { min: -180, max: 180 }, details);
      if (val !== undefined) parsed.lng = val;
    } else if (rawKey === "radiusKm") {
      const val = parseStrictNumberInRange(
        trimmed,
        "radiusKm",
        { min: 0.1, max: 50 },
        details
      );
      if (val !== undefined) parsed.radiusKm = val;
    } else if (rawKey === "minPrice") {
      const val = parseStrictNonNegativeNumber(trimmed, "minPrice", details);
      if (val !== undefined) parsed.minPrice = val;
    } else if (rawKey === "maxPrice") {
      const val = parseStrictNonNegativeNumber(trimmed, "maxPrice", details);
      if (val !== undefined) parsed.maxPrice = val;
    } else if (rawKey === "inStockOnly") {
      if (trimmed !== "true" && trimmed !== "false") {
        details.push({
          field: "inStockOnly",
          message: 'inStockOnly must be "true" or "false"',
        });
      } else {
        parsed.inStockOnly = trimmed === "true";
      }
    } else if (rawKey === "sort") {
      if (!ALLOWED_SORTS.has(trimmed)) {
        details.push({
          field: "sort",
          message: "sort must be one of price_asc, price_desc, stock_desc, newest, distance",
        });
      } else {
        parsed.sort = trimmed;
      }
    } else if (rawKey === "page") {
      const val = parseStrictInteger(trimmed, "page", { min: 1 }, details);
      if (val !== undefined) parsed.page = val;
    } else if (rawKey === "limit") {
      const val = parseStrictInteger(trimmed, "limit", { min: 1, max: 100 }, details);
      if (val !== undefined) parsed.limit = val;
    }
  }

  const hasLatKey = Object.hasOwn(rawQuery, "lat");
  const hasLngKey = Object.hasOwn(rawQuery, "lng");
  if (hasLatKey !== hasLngKey) {
    details.push({
      field: hasLatKey ? "lng" : "lat",
      message: "lat and lng must be provided together",
    });
  }

  const hasCoords = parsed.lat !== undefined && parsed.lng !== undefined;
  if (Object.hasOwn(rawQuery, "radiusKm") && !hasLatKey && !hasLngKey) {
    details.push({
      field: "radiusKm",
      message: "radiusKm requires lat and lng",
    });
  }
  if (parsed.sort === "distance" && (!hasLatKey || !hasLngKey)) {
    details.push({
      field: "sort",
      message: "sort=distance requires lat and lng",
    });
  }

  if (
    parsed.minPrice !== undefined &&
    parsed.maxPrice !== undefined &&
    parsed.minPrice > parsed.maxPrice
  ) {
    details.push({
      field: "minPrice",
      message: "minPrice cannot be greater than maxPrice",
    });
  }

  if (details.length > 0) {
    throw new AppError(400, "VALIDATION_ERROR", "Validation failed", details);
  }

  if (hasCoords && parsed.radiusKm === undefined) {
    parsed.radiusKm = DEFAULT_RADIUS_KM;
  }

  return parsed;
}

export async function searchProducts(rawQuery) {
  const filters = parseSearchQuery(rawQuery);
  const hasCoords = filters.lat !== undefined && filters.lng !== undefined;

  await releaseExpiredReservations({ limit: 100 });

  const productFilter = {
    stock: filters.inStockOnly ? { $gt: 0 } : { $gte: 0 },
  };

  let distanceByStoreId = null;

  if (filters.city || filters.pinCode || filters.mallName || hasCoords) {
    const storeFilter = { verificationStatus: { $ne: "suspended" } };
    if (filters.city) storeFilter.city = filters.city;
    if (filters.pinCode) storeFilter.pinCode = filters.pinCode;
    if (filters.mallName) {
      storeFilter.mallName = new RegExp(escapeRegex(filters.mallName), "i");
    }

    if (hasCoords) {
      storeFilter.location = {
        $geoWithin: {
          $centerSphere: [[filters.lng, filters.lat], filters.radiusKm / EARTH_SPHERE_RADIUS_KM],
        },
      };

      const matchingStores = await Store.find(storeFilter)
        .select("_id location")
        .limit(MAX_MATCHING_STORES + 1)
        .lean();

      if (matchingStores.length > MAX_MATCHING_STORES) {
        throw new AppError(400, "VALIDATION_ERROR", "Reduce radiusKm to see fewer stores.", [
          { field: "radiusKm", message: "Reduce radiusKm to see fewer stores." },
        ]);
      }

      if (matchingStores.length === 0) {
        return {
          items: [],
          page: filters.page,
          limit: filters.limit,
          totalItems: 0,
          totalPages: 0,
        };
      }

      distanceByStoreId = new Map();
      for (const storeDoc of matchingStores) {
        const coords = storeDoc.location?.coordinates;
        if (Array.isArray(coords) && coords.length === 2) {
          const dist = computeHaversineDistanceKm(
            filters.lat,
            filters.lng,
            coords[1],
            coords[0]
          );
          distanceByStoreId.set(String(storeDoc._id), dist);
        }
      }

      productFilter.storeId = { $in: matchingStores.map((s) => s._id) };
    } else {
      const matchingStoreIds = await Store.find(storeFilter).select("_id").lean();
      if (matchingStoreIds.length === 0) {
        return {
          items: [],
          page: filters.page,
          limit: filters.limit,
          totalItems: 0,
          totalPages: 0,
        };
      }

      productFilter.storeId = { $in: matchingStoreIds.map((s) => s._id) };
    }
  } else {
    const suspendedStoreIds = await Store.find({ verificationStatus: "suspended" }).distinct("_id");
    if (suspendedStoreIds.length > 0) {
      productFilter.storeId = { $nin: suspendedStoreIds };
    }
  }

  if (filters.category) {
    productFilter.category = new RegExp(`^${escapeRegex(filters.category)}$`, "i");
  }

  if (filters.brand) {
    productFilter.brand = new RegExp(`^${escapeRegex(filters.brand)}$`, "i");
  }

  if (filters.q) {
    const qRegex = new RegExp(escapeRegex(filters.q), "i");
    productFilter.$or = [{ name: qRegex }, { brand: qRegex }];
  }

  if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
    productFilter.price = {};
    if (filters.minPrice !== undefined) productFilter.price.$gte = filters.minPrice;
    if (filters.maxPrice !== undefined) productFilter.price.$lte = filters.maxPrice;
  }

  for (const [key, value] of Object.entries(filters.attributes)) {
    productFilter[`attributes.${key}`] = new RegExp(`^${escapeRegex(value)}$`, "i");
  }

  const skip = (filters.page - 1) * filters.limit;
  let products;
  let totalItems;

  if (filters.sort === "distance") {
    const allMatched = await Product.find(productFilter)
      .select("storeId name brand category sku price stock attributes createdAt updatedAt")
      .limit(MAX_DISTANCE_PRODUCTS + 1)
      .lean();

    if (allMatched.length > MAX_DISTANCE_PRODUCTS) {
      throw new AppError(400, "VALIDATION_ERROR", "Narrow your filters or radiusKm.", [
        { field: "sort", message: "Narrow your filters or radiusKm." },
      ]);
    }

    allMatched.sort((a, b) => {
      const distA = distanceByStoreId?.get(String(a.storeId)) ?? Number.POSITIVE_INFINITY;
      const distB = distanceByStoreId?.get(String(b.storeId)) ?? Number.POSITIVE_INFINITY;
      if (distA !== distB) return distA - distB;
      const idA = String(a._id);
      const idB = String(b._id);
      return idA < idB ? -1 : idA > idB ? 1 : 0;
    });

    totalItems = allMatched.length;
    products = allMatched.slice(skip, skip + filters.limit);
  } else {
    const sortOrder = SORT_MAP[filters.sort];
    [products, totalItems] = await Promise.all([
      Product.find(productFilter)
        .select("storeId name brand category sku price stock attributes createdAt updatedAt")
        .sort(sortOrder)
        .skip(skip)
        .limit(filters.limit)
        .lean(),
      Product.countDocuments(productFilter),
    ]);
  }

  const storeIds = [...new Set(products.map((p) => String(p.storeId)))];
  const storeSelect = "name city pinCode mallName address phone verificationStatus";

  const stores =
    storeIds.length > 0
      ? await Store.find({ _id: { $in: storeIds } })
          .select(storeSelect)
          .lean()
      : [];

  const storeById = new Map(stores.map((s) => [String(s._id), s]));
  const items = products.map((product) => {
    const store = storeById.get(String(product.storeId));
    const extra = { includeVerification: true };
    if (hasCoords) {
      extra.distanceKm = distanceByStoreId?.get(String(product.storeId));
    }
    return formatPublicProduct(product, store, extra);
  });

  return {
    items,
    page: filters.page,
    limit: filters.limit,
    totalItems,
    totalPages: Math.ceil(totalItems / filters.limit),
  };
}
