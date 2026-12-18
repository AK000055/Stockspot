import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import StockBadge, { getStockStatus } from "../components/StockBadge.jsx";
import { formatCountdown, formatCurrency, getRemainingSeconds, getUtf8ByteLength } from "../lib/format.js";
import {
  serializeSearchParams,
  serializeStoreProductsParams,
  serializeStoreReservationsParams,
} from "../lib/query.js";
import {
  clearStoredAuth,
  getHoldToken,
  getStoredAuth,
  removeHoldToken,
  setHoldToken,
  setStoredAuth,
} from "../lib/storage.js";

describe("StockBadge thresholds", () => {
  it("classifies 0, 1, 2, 3, and negative/high boundary values consistently", () => {
    expect(getStockStatus(-1)).toMatchObject({ tier: "out", label: "Out of stock" });
    expect(getStockStatus(0)).toMatchObject({ tier: "out", label: "Out of stock" });
    expect(getStockStatus(1)).toMatchObject({ tier: "low", label: "Only 1 left" });
    expect(getStockStatus(2)).toMatchObject({ tier: "low", label: "Only 2 left" });
    expect(getStockStatus(3)).toMatchObject({ tier: "in", label: "In stock (3)" });
    expect(getStockStatus(42)).toMatchObject({ tier: "in", label: "In stock (42)" });
  });

  it("renders accessible status label and tier attributes for 0, 1, 2, and 3", async () => {
    const cases = [
      { stock: 0, text: "Out of stock", tier: "out" },
      { stock: 1, text: "Only 1 left", tier: "low" },
      { stock: 2, text: "Only 2 left", tier: "low" },
      { stock: 3, text: "In stock (3)", tier: "in" },
    ];

    for (const c of cases) {
      const { unmount } = render(<StockBadge stock={c.stock} />);
      const label = screen.getByText(c.text);
      expect(label.closest("[data-stock-tier]")).toHaveAttribute("data-stock-tier", c.tier);
      unmount();
    }

    const { rerender } = render(<StockBadge stock={1} />);
    rerender(<StockBadge stock={3} />);
    expect(await screen.findByText("In stock (3)")).toBeInTheDocument();
  });
});

describe("query serialization allowlists", () => {
  it("drops unknown keys and empty values while encoding attr.* pairs cleanly", () => {
    const params = serializeSearchParams({
      q: "  Air Runner  ",
      city: " Bengaluru ",
      pinCode: "560001",
      mallName: "",
      category: "  SHOES ",
      brand: "   ",
      minPrice: 500,
      maxPrice: "",
      attributes: [
        { key: "Color", value: "black+white" },
        { key: "size", value: "UK 9" },
        { key: "bad$key", value: "nope" },
        { key: "emptyval", value: "   " },
      ],
      inStockOnly: true,
      sort: "price_desc",
      page: 2,
      limit: 20,
      unknownParam: "evil",
      createdBy: "someone",
      adminOverride: true,
    });

    expect(params.get("q")).toBe("Air Runner");
    expect(params.get("city")).toBe("bengaluru");
    expect(params.get("pinCode")).toBe("560001");
    expect(params.get("category")).toBe("shoes");
    expect(params.get("minPrice")).toBe("500");
    expect(params.get("attr.color")).toBe("black+white");
    expect(params.get("attr.size")).toBe("UK 9");
    expect(params.get("inStockOnly")).toBe("true");
    expect(params.get("sort")).toBe("price_desc");
    expect(params.get("page")).toBe("2");
    expect(params.get("limit")).toBe("20");

    expect(params.has("mallName")).toBe(false);
    expect(params.has("brand")).toBe(false);
    expect(params.has("maxPrice")).toBe(false);
    expect(params.has("attr.bad$key")).toBe(false);
    expect(params.has("attr.emptyval")).toBe(false);
    expect(params.has("unknownParam")).toBe(false);
    expect(params.has("createdBy")).toBe(false);
    expect(params.has("adminOverride")).toBe(false);

    expect(params.toString()).toContain("attr.color=black%2Bwhite");
  });

  it("caps attribute parameters at 10 distinct keys and omits invalid status/sort values", () => {
    const attrs = Array.from({ length: 12 }, (_, idx) => ({
      key: `k_${idx}`,
      value: `v_${idx}`,
    }));
    const params = serializeSearchParams({
      attributes: attrs,
      sort: "invalid_sort",
      pinCode: "123",
      limit: 101,
    });

    const attrKeys = Array.from(params.keys()).filter((k) => k.startsWith("attr."));
    expect(attrKeys).toHaveLength(10);
    expect(params.has("sort")).toBe(false);
    expect(params.has("pinCode")).toBe(false);
    expect(params.has("limit")).toBe(false);

    const storeResParams = serializeStoreReservationsParams({ status: "all", page: 1, limit: 20 });
    expect(storeResParams.has("status")).toBe(false);

    const storeProdParams = serializeStoreProductsParams({ category: "watches", unknown: "1" });
    expect(storeProdParams.get("category")).toBe("watches");
    expect(storeProdParams.has("unknown")).toBe(false);
  });

  it("drops null/undefined values, encodes object-form attr keys/values, and keeps 10 deduplicated keys", () => {
    const objectAttrs = {};
    for (let i = 0; i < 12; i += 1) {
      objectAttrs[`Spec_${i}`] = i === 0 ? "steel & resin" : `val ${i}`;
    }

    const params = serializeSearchParams({
      q: null,
      city: undefined,
      mallName: "   ",
      minPrice: undefined,
      maxPrice: null,
      attributes: objectAttrs,
      extraUnknown: "drop_me",
    });

    expect(params.has("q")).toBe(false);
    expect(params.has("city")).toBe(false);
    expect(params.has("mallName")).toBe(false);
    expect(params.has("minPrice")).toBe(false);
    expect(params.has("maxPrice")).toBe(false);
    expect(params.has("extraUnknown")).toBe(false);

    const attrKeys = Array.from(params.keys()).filter((k) => k.startsWith("attr."));
    expect(attrKeys).toHaveLength(10);
    expect(params.get("attr.spec_0")).toBe("steel & resin");
    expect(params.toString()).toContain("attr.spec_0=steel+%26+resin");
    expect(params.toString()).toContain("attr.spec_1=val+1");
  });
});

describe("formatters, UTF-8 byte lengths, and countdown clamping", () => {
  it("counts UTF-8 bytes accurately for ASCII and 4-byte emoji", () => {
    expect(getUtf8ByteLength("a".repeat(72))).toBe(72);
    expect(getUtf8ByteLength("a".repeat(73))).toBe(73);
    expect(getUtf8ByteLength("🚀".repeat(18))).toBe(72);
    expect(getUtf8ByteLength("🚀".repeat(19))).toBe(76);
  });

  it("formats countdown as mm:ss and clamps negative durations to 00:00", () => {
    const base = Date.UTC(2026, 0, 1, 12, 0, 0);
    expect(getRemainingSeconds(base + 30 * 60 * 1000, base)).toBe(1800);
    expect(formatCountdown(base + 30 * 60 * 1000, base)).toBe("30:00");
    expect(formatCountdown(base + 299 * 1000, base)).toBe("04:59");
    expect(formatCountdown(base + 5 * 1000, base)).toBe("00:05");
    expect(formatCountdown(base, base)).toBe("00:00");
    expect(formatCountdown(base - 90 * 1000, base)).toBe("00:00");
    expect(formatCountdown(null, base)).toBe("00:00");
  });

  it("formats INR prices with Indian grouping", () => {
    expect(formatCurrency(12999)).toMatch(/12,999/);
    expect(formatCurrency(150000)).toMatch(/1,50,000/);
  });
});

describe("token storage and removal", () => {
  it("stores, reads, and removes hold tokens in sessionStorage cleanly", () => {
    const id = "65f1a2b3c4d5e6f7a8b9c0d1";
    expect(getHoldToken(id)).toBeNull();
    setHoldToken(id, "tok_abcdef1234567890_secretvalue_12345");
    expect(getHoldToken(id)).toBe("tok_abcdef1234567890_secretvalue_12345");
    expect(window.sessionStorage.getItem(`stockspot.hold.${id}`)).toBe(
      "tok_abcdef1234567890_secretvalue_12345"
    );
    removeHoldToken(id);
    expect(getHoldToken(id)).toBeNull();
  });

  it("stores and clears admin JWT auth cleanly in localStorage", () => {
    expect(getStoredAuth()).toBeNull();
    setStoredAuth({
      token: "jwt.token.here",
      user: { id: "u1", name: "Priya", email: "priya@store.com", role: "store_admin" },
    });
    expect(getStoredAuth()?.user?.email).toBe("priya@store.com");
    clearStoredAuth();
    expect(getStoredAuth()).toBeNull();
  });
});
