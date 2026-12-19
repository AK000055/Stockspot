import { describe, expect, it } from "vitest";
import {
  hashPassword,
  PasswordTooLongError,
  verifyPassword,
} from "../services/authService.js";
import { assertTestJwtSecret, getValidatedTestMongoUri } from "./testEnv.js";

getValidatedTestMongoUri();
assertTestJwtSecret();

describe("authService.hashPassword byte-length guard", () => {
  it("throws PasswordTooLongError for a 73-byte ASCII password without echoing the password", async () => {
    const overLimit = "a".repeat(73);
    await expect(hashPassword(overLimit)).rejects.toMatchObject({
      name: "PasswordTooLongError",
    });

    try {
      await hashPassword(overLimit);
    } catch (err) {
      expect(err).toBeInstanceOf(PasswordTooLongError);
      expect(err.message).not.toContain(overLimit);
    }
  });

  it("hashes a 72-byte password without throwing", async () => {
    const exactLimit = "b".repeat(72);
    const hash = await hashPassword(exactLimit);
    expect(typeof hash).toBe("string");
    expect(hash.startsWith("$2b$")).toBe(true);
    await expect(verifyPassword(exactLimit, hash)).resolves.toBe(true);
  });

  it("throws PasswordTooLongError for a 25-character emoji string (100 UTF-8 bytes)", async () => {
    const emojiPassword = "😀".repeat(25);
    expect([...emojiPassword]).toHaveLength(25);
    expect(Buffer.byteLength(emojiPassword, "utf8")).toBe(100);

    try {
      await hashPassword(emojiPassword);
      throw new Error("Expected hashPassword to throw PasswordTooLongError");
    } catch (err) {
      expect(err.name).toBe("PasswordTooLongError");
      expect(err.message).not.toContain(emojiPassword);
    }
  });
});
