import crypto from "node:crypto";

export function generateReservationToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function tokensMatch(token, storedHash) {
  if (typeof token !== "string" || typeof storedHash !== "string") {
    return false;
  }
  const candidateBuf = Buffer.from(hashToken(token), "utf8");
  const storedBuf = Buffer.from(storedHash, "utf8");
  if (candidateBuf.length !== storedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidateBuf, storedBuf);
}
