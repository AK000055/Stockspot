// Safe external link helpers for store pickup directions and phone dialing.

function isValidCoords(coords) {
  if (!coords || typeof coords !== "object") return false;
  const lat = Number(coords.lat);
  const lng = Number(coords.lng);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function buildGoogleMapsDirectionsUrl(store, originCoords = null) {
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

  if (isValidCoords(originCoords)) {
    const originLat = Number(originCoords.lat);
    const originLng = Number(originCoords.lng);
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
      `${originLat},${originLng}`
    )}&destination=${encodeURIComponent(query)}&travelmode=driving`;
  }

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function buildTelHref(phone) {
  const digits = typeof phone === "string" ? phone.replace(/\D/g, "") : "";
  return digits ? `tel:${digits}` : null;
}
