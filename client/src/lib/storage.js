const AUTH_STORAGE_KEY = "stockspot.auth";
const HOLD_TOKEN_PREFIX = "stockspot.hold.";

export function getStoredAuth() {
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.token !== "string" ||
      !parsed.token ||
      !parsed.user ||
      typeof parsed.user !== "object"
    ) {
      return null;
    }
    return { token: parsed.token, user: parsed.user };
  } catch {
    return null;
  }
}

export function setStoredAuth(auth) {
  if (!auth || typeof auth.token !== "string" || !auth.user) {
    return;
  }
  window.localStorage.setItem(
    AUTH_STORAGE_KEY,
    JSON.stringify({ token: auth.token, user: auth.user })
  );
}

export function clearStoredAuth() {
  window.localStorage.removeItem(AUTH_STORAGE_KEY);
}

export function getHoldToken(reservationId) {
  if (!reservationId || typeof reservationId !== "string") {
    return null;
  }
  return window.sessionStorage.getItem(`${HOLD_TOKEN_PREFIX}${reservationId}`);
}

export function setHoldToken(reservationId, token) {
  if (!reservationId || typeof reservationId !== "string" || typeof token !== "string" || !token) {
    return;
  }
  window.sessionStorage.setItem(`${HOLD_TOKEN_PREFIX}${reservationId}`, token);
}

export function removeHoldToken(reservationId) {
  if (!reservationId || typeof reservationId !== "string") {
    return;
  }
  window.sessionStorage.removeItem(`${HOLD_TOKEN_PREFIX}${reservationId}`);
}
