import { apiFetch } from "./client.js";
import {
  serializeSearchParams,
  serializeStoreProductsParams,
  serializeStoreReservationsParams,
} from "../lib/query.js";

function withQuery(basePath, params) {
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function signupAdmin({ name, email, password }) {
  return apiFetch("/api/auth/signup", {
    method: "POST",
    body: {
      name: String(name ?? "").trim(),
      email: String(email ?? "").trim(),
      password: String(password ?? ""),
    },
    attachAuth: false,
  });
}

export function loginAdmin({ email, password }) {
  return apiFetch("/api/auth/login", {
    method: "POST",
    body: {
      email: String(email ?? "").trim(),
      password: String(password ?? ""),
    },
    attachAuth: false,
  });
}

export function listMyStores() {
  return apiFetch("/api/stores", {
    method: "GET",
    attachAuth: true,
  });
}

export function getPublicStore(storeId) {
  return apiFetch(`/api/stores/${encodeURIComponent(storeId)}`, {
    method: "GET",
    attachAuth: false,
  });
}

export function createStore({ name, city, pinCode, mallName, address, phone }) {
  const trimmedMall = typeof mallName === "string" ? mallName.trim() : "";
  return apiFetch("/api/stores", {
    method: "POST",
    body: {
      name: String(name ?? "").trim(),
      city: String(city ?? "").trim(),
      pinCode: String(pinCode ?? "").trim(),
      mallName: trimmedMall ? trimmedMall : null,
      address: String(address ?? "").trim(),
      phone: String(phone ?? "").trim(),
    },
    attachAuth: true,
  });
}

export function deleteStore(storeId) {
  return apiFetch(`/api/stores/${encodeURIComponent(storeId)}`, {
    method: "DELETE",
    attachAuth: true,
  });
}

export function listStoreProducts(storeId, filters) {
  const params = serializeStoreProductsParams(filters);
  return apiFetch(withQuery(`/api/stores/${encodeURIComponent(storeId)}/products`, params), {
    method: "GET",
    attachAuth: true,
  });
}

export function createProduct(storeId, { name, brand, category, sku, price, stock, attributes }) {
  const trimmedSku = typeof sku === "string" ? sku.trim() : "";
  const payload = {
    name: String(name ?? "").trim(),
    brand: String(brand ?? "").trim(),
    category: String(category ?? "").trim(),
    sku: trimmedSku ? trimmedSku : null,
    price: Number(price),
    attributes: attributes && typeof attributes === "object" ? attributes : {},
  };
  if (stock !== undefined && stock !== "") {
    payload.stock = Number(stock);
  }

  return apiFetch(`/api/stores/${encodeURIComponent(storeId)}/products`, {
    method: "POST",
    body: payload,
    attachAuth: true,
  });
}

export function updateProduct(productId, { name, brand, category, sku, price, attributes }) {
  // Never include stock on PATCH /api/products/:productId (rejected by server).
  const body = {};
  if (name !== undefined) body.name = String(name).trim();
  if (brand !== undefined) body.brand = String(brand).trim();
  if (category !== undefined) body.category = String(category).trim();
  if (sku !== undefined) {
    const trimmedSku = typeof sku === "string" ? sku.trim() : "";
    body.sku = trimmedSku ? trimmedSku : null;
  }
  if (price !== undefined) body.price = Number(price);
  if (attributes !== undefined) {
    body.attributes = attributes && typeof attributes === "object" ? attributes : {};
  }

  return apiFetch(`/api/products/${encodeURIComponent(productId)}`, {
    method: "PATCH",
    body,
    attachAuth: true,
  });
}

export function adjustProductStock(productId, delta) {
  return apiFetch(`/api/products/${encodeURIComponent(productId)}/stock`, {
    method: "PATCH",
    body: { delta: Number(delta) },
    attachAuth: true,
  });
}

export function deleteProduct(productId) {
  return apiFetch(`/api/products/${encodeURIComponent(productId)}`, {
    method: "DELETE",
    attachAuth: true,
  });
}

export function searchProducts(filters) {
  const params = serializeSearchParams(filters);
  return apiFetch(withQuery("/api/products/search", params), {
    method: "GET",
    attachAuth: false,
  });
}

export function getPublicProduct(productId) {
  return apiFetch(`/api/products/${encodeURIComponent(productId)}`, {
    method: "GET",
    attachAuth: false,
  });
}

export function createReservation({ productId, shopperName, shopperPhone, quantity }) {
  return apiFetch("/api/reservations", {
    method: "POST",
    body: {
      productId: String(productId ?? "").trim(),
      shopperName: String(shopperName ?? "").trim(),
      shopperPhone: String(shopperPhone ?? "").trim(),
      quantity: Number(quantity),
    },
    attachAuth: false,
  });
}

export function getReservation(reservationId, { reservationToken, attachAuth = true } = {}) {
  return apiFetch(`/api/reservations/${encodeURIComponent(reservationId)}`, {
    method: "GET",
    attachAuth,
    reservationToken,
  });
}

export function cancelReservation(reservationId, { reservationToken, attachAuth = true } = {}) {
  return apiFetch(`/api/reservations/${encodeURIComponent(reservationId)}/cancel`, {
    method: "PATCH",
    attachAuth,
    reservationToken,
  });
}

export function pickupReservation(reservationId) {
  return apiFetch(`/api/reservations/${encodeURIComponent(reservationId)}/pickup`, {
    method: "PATCH",
    attachAuth: true,
  });
}

export function listStoreReservations(storeId, filters) {
  const params = serializeStoreReservationsParams(filters);
  return apiFetch(withQuery(`/api/stores/${encodeURIComponent(storeId)}/reservations`, params), {
    method: "GET",
    attachAuth: true,
  });
}
