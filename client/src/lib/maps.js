// Safe external link helpers for store pickup directions and phone dialing.

export function buildGoogleMapsDirectionsUrl(store) {
  if (!store || typeof store !== "object") {
    return "https://www.google.com/maps/search/?api=1&query=";
  }

  const cityPin = [store.city, store.pinCode]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" ");

  const parts = [store.name, store.address, cityPin]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean);

  const query = parts.join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function buildTelHref(phone) {
  const digits = typeof phone === "string" ? phone.replace(/\D/g, "") : "";
  return digits ? `tel:${digits}` : null;
}
