const currencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatCurrency(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return currencyFormatter.format(0);
  }
  return currencyFormatter.format(value);
}

export function formatDateTime(value) {
  if (!value) {
    return "—";
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return dateTimeFormatter.format(date);
}

export function getRemainingSeconds(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) {
    return 0;
  }
  const targetMs = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  if (Number.isNaN(targetMs)) {
    return 0;
  }
  return Math.max(0, Math.floor((targetMs - nowMs) / 1000));
}

export function formatCountdown(expiresAt, nowMs = Date.now()) {
  const remaining = getRemainingSeconds(expiresAt, nowMs);
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function getUtf8ByteLength(value) {
  return new TextEncoder().encode(String(value ?? "")).length;
}
