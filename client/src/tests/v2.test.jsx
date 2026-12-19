import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "../App.jsx";
import ThemeToggle from "../components/ThemeToggle.jsx";
import { AuthProvider } from "../context/AuthContext.jsx";
import { THEME_STORAGE_KEY, ThemeProvider } from "../context/ThemeContext.jsx";
import { getPostLoginPath, getRoleHomePath } from "../lib/authRouting.js";
import { buildGoogleMapsDirectionsUrl, buildTelHref } from "../lib/maps.js";
import { serializeSearchParams } from "../lib/query.js";
import { setStoredAuth } from "../lib/storage.js";
import DashboardPage from "../pages/DashboardPage.jsx";
import ReviewerQueuePage from "../pages/ReviewerQueuePage.jsx";
import SearchPage from "../pages/SearchPage.jsx";

function jsonResponse(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

function mockMatchMedia(initialDark = false) {
  let matches = initialDark;
  const listeners = new Set();

  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
    get matches() {
      return query === "(prefers-color-scheme: dark)" ? matches : false;
    },
    media: query,
    onchange: null,
    addListener: (cb) => listeners.add(cb),
    removeListener: (cb) => listeners.delete(cb),
    addEventListener: (_event, cb) => listeners.add(cb),
    removeEventListener: (_event, cb) => listeners.delete(cb),
    dispatchEvent: () => false,
  }));

  return {
    setDark(nextDark) {
      matches = nextDark;
      const event = { matches: nextDark, media: "(prefers-color-scheme: dark)" };
      for (const cb of listeners) {
        cb(event);
      }
    },
  };
}

function renderWithProviders(ui, initialEntries = ["/"]) {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

describe("v2 ThemeProvider and ThemeToggle", () => {
  it("honors stored theme preference, falls back invalid values to system, and reacts to matchMedia changes", async () => {
    const media = mockMatchMedia(false);
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");

    const { unmount } = render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>
    );

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(screen.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
    unmount();

    // Invalid stored value falls back to system and follows matchMedia updates.
    window.localStorage.setItem(THEME_STORAGE_KEY, "neon-purple");
    media.setDark(false);

    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>
    );

    expect(screen.getByRole("button", { name: "System" })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    act(() => {
      media.setDark(true);
    });
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Light" }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(screen.getByRole("button", { name: "Light" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("v2 query serialization, directions URL, and role routing helpers", () => {
  it("drops unpaired coordinates and radiusKm without coords, and turns sort=distance into price_asc", () => {
    const onlyLat = serializeSearchParams({
      lat: 17.7385,
      radiusKm: 10,
      sort: "distance",
      unknownField: "x",
    });
    expect(onlyLat.has("lat")).toBe(false);
    expect(onlyLat.has("lng")).toBe(false);
    expect(onlyLat.has("radiusKm")).toBe(false);
    expect(onlyLat.get("sort")).toBe("price_asc");
    expect(onlyLat.has("unknownField")).toBe(false);

    const onlyLng = serializeSearchParams({ lng: 83.3185, radiusKm: 5 });
    expect(onlyLng.has("lat")).toBe(false);
    expect(onlyLng.has("lng")).toBe(false);
    expect(onlyLng.has("radiusKm")).toBe(false);

    const paired = serializeSearchParams({
      lat: 17.7385,
      lng: 83.3185,
      radiusKm: 25,
      sort: "distance",
    });
    expect(paired.get("lat")).toBe("17.7385");
    expect(paired.get("lng")).toBe("83.3185");
    expect(paired.get("radiusKm")).toBe("25");
    expect(paired.get("sort")).toBe("distance");
  });

  it("builds Google Maps directions URLs with encoded spaces and ampersands and digit-only tel links", () => {
    const url = buildGoogleMapsDirectionsUrl({
      name: "Urban & Co Shoes",
      address: "10 Beach Road & Lane 2",
      city: "visakhapatnam",
      pinCode: "530002",
    });

    expect(url.startsWith("https://www.google.com/maps/search/?api=1&query=")).toBe(true);
    const queryValue = url.split("&query=")[1];
    expect(queryValue).not.toContain(" ");
    expect(queryValue).not.toContain("&");
    expect(decodeURIComponent(queryValue)).toBe(
      "Urban & Co Shoes, 10 Beach Road & Lane 2, visakhapatnam 530002"
    );

    expect(buildTelHref("+91 98480-11223")).toBe("tel:919848011223");
  });

  it("maps user roles to exact portal destinations", () => {
    expect(getRoleHomePath("store_admin")).toBe("/dashboard");
    expect(getRoleHomePath("platform_reviewer")).toBe("/reviewer");
    expect(getRoleHomePath("shopper")).toBe("/admin/login");
    expect(getRoleHomePath(undefined)).toBe("/admin/login");

    expect(getPostLoginPath("platform_reviewer", { pathname: "/dashboard" })).toBe("/reviewer");
    expect(getPostLoginPath("store_admin", { pathname: "/reviewer" })).toBe("/dashboard");
  });
});

describe("v2 shopper search location, geolocation fallback, and hold store contact", () => {
  it("handles geolocation denial cleanly while keeping search working and hiding Store admin navbar button", async () => {
    let searchCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (String(url).startsWith("/api/products/search")) {
        searchCalls += 1;
        return jsonResponse(200, {
          items: [
            {
              id: "65f1a2b3c4d5e6f7a8b9c0d1",
              storeId: "65f1a2b3c4d5e6f7a8b9c0d2",
              name: "Coastal Runner",
              brand: "Nike",
              category: "shoes",
              price: 4999,
              stock: 5,
              attributes: { size: "UK 9" },
              store: {
                id: "65f1a2b3c4d5e6f7a8b9c0d2",
                name: "Harbor Sports & Co",
                city: "visakhapatnam",
                pinCode: "530002",
                mallName: null,
                address: "12 Beach Road",
                phone: "9848011223",
                verificationStatus: "verified",
              },
            },
          ],
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
        });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (_success, error) => error({ code: 1, message: "Denied" }),
      },
    });

    renderWithProviders(<AppShell />, ["/"]);

    expect(await screen.findByText("Coastal Runner")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Store admin$/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Store and reviewer sign-in/i })).toHaveAttribute(
      "href",
      "/admin/login"
    );
    expect(
      screen.getByText("Your location is used only in this browser to sort results.")
    ).toBeInTheDocument();
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open in Google Maps/i })).toHaveAttribute(
      "target",
      "_blank"
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Use my location/i }));
    expect(
      await screen.findByText("Location unavailable. Search by city or PIN code instead.")
    ).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText(/Search product or brand/i), "Coastal");
    await user.click(screen.getByRole("button", { name: /^Search$/i }));
    await waitFor(() => expect(searchCalls).toBeGreaterThanOrEqual(2));
  });

  it("uses browser coordinates in state only, enables Nearest to me and radius, and falls back when cleared", async () => {
    const seenUrls = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      seenUrls.push(String(url));
      if (String(url).startsWith("/api/products/search")) {
        const hasCoords = String(url).includes("lat=");
        return jsonResponse(200, {
          items: [
            {
              id: "65f1a2b3c4d5e6f7a8b9c0d1",
              storeId: "65f1a2b3c4d5e6f7a8b9c0d2",
              name: "Trail Watch",
              brand: "Casio",
              category: "watches",
              price: 7995,
              stock: 3,
              attributes: {},
              distanceKm: hasCoords ? 2.4 : undefined,
              store: {
                id: "65f1a2b3c4d5e6f7a8b9c0d2",
                name: "City Time",
                city: "bengaluru",
                pinCode: "560001",
                mallName: null,
                address: "MG Road",
                phone: "9880011223",
                verificationStatus: "unverified",
              },
            },
          ],
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
        });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (success) =>
          success({ coords: { latitude: 17.7385, longitude: 83.3185 } }),
      },
    });

    renderWithProviders(<SearchPage />, ["/"]);
    await screen.findByText("Trail Watch");
    expect(screen.getByText("Not verified yet")).toBeInTheDocument();
    expect(screen.getByLabelText("Search radius")).toBeDisabled();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Use my location/i }));

    expect(await screen.findByText("2.4 km away")).toBeInTheDocument();
    expect(screen.getByLabelText("Search radius")).not.toBeDisabled();
    expect(window.localStorage.length).toBe(0);

    await user.selectOptions(screen.getByLabelText("Sort order"), "distance");
    await waitFor(() =>
      expect(seenUrls.some((u) => u.includes("sort=distance") && u.includes("radiusKm=25"))).toBe(
        true
      )
    );

    await user.click(screen.getByRole("button", { name: /Clear location/i }));
    await waitFor(() => expect(seenUrls[seenUrls.length - 1]).toContain("sort=price_asc"));
    expect(seenUrls[seenUrls.length - 1]).not.toContain("lat=");
  });

  it("renders Hold page store contact and Call/Directions links without fetching /api/stores/:id", async () => {
    const resId = "65f1a2b3c4d5e6f7a8b9c0d3";
    setStoredAuth({
      token: "cust.jwt.token",
      user: { id: "c1", name: "Aarav", email: "aarav@example.com", role: "customer" },
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (url === `/api/reservations/${resId}`) {
        return jsonResponse(200, {
          id: resId,
          productId: "65f1a2b3c4d5e6f7a8b9c0d1",
          storeId: "65f1a2b3c4d5e6f7a8b9c0d2",
          shopperName: "Aarav",
          shopperPhone: "9876543210",
          quantity: 1,
          status: "active",
          productSnapshot: { name: "Pegasus 41", brand: "Nike", price: 11995, attributes: {} },
          store: {
            id: "65f1a2b3c4d5e6f7a8b9c0d2",
            name: "Beachside Kicks",
            city: "visakhapatnam",
            pinCode: "530002",
            mallName: null,
            address: "10 Beach Road",
            phone: "98480-11223",
            verificationStatus: "verified",
          },
          expiresAt: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
        });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    renderWithProviders(<AppShell />, [`/holds/${resId}`]);

    expect(await screen.findByText("Beachside Kicks")).toBeInTheDocument();
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Call store/i })).toHaveAttribute(
      "href",
      "tel:9848011223"
    );
    expect(screen.getByRole("link", { name: /Open in Google Maps/i })).toHaveAttribute(
      "target",
      "_blank"
    );
    expect(fetchSpy).not.toHaveBeenCalledWith(
      expect.stringContaining("/api/stores/"),
      expect.anything()
    );
  });
});

describe("v2 admin sign-in split, owner verification request, and reviewer queue", () => {
  it("routes store_admin to /dashboard, platform_reviewer to /reviewer, blocks wrong roles, and surfaces 401/429 messages", async () => {
    const user = userEvent.setup();
    let mode = "401";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (url === "/api/auth/login") {
        if (mode === "401") {
          return jsonResponse(401, {
            error: { code: "UNAUTHORIZED", message: "Invalid email or password" },
          });
        }
        if (mode === "429") {
          return jsonResponse(
            429,
            { error: { code: "RATE_LIMITED", message: "Too many attempts" } },
            { "Retry-After": "90" }
          );
        }
        return jsonResponse(200, {
          token: "reviewer.jwt.token",
          user: {
            id: "r1",
            name: "Reviewer",
            email: "demo.reviewer@stockspot.local",
            role: "platform_reviewer",
          },
        });
      }
      if (String(url).startsWith("/api/admin/verifications")) {
        return jsonResponse(200, { items: [], page: 1, limit: 20, totalItems: 0, totalPages: 0 });
      }
      return jsonResponse(200, []);
    });

    const { unmount } = renderWithProviders(<AppShell />, ["/admin/login"]);

    await user.type(screen.getByLabelText(/Email/i), "demo.reviewer@stockspot.local");
    await user.type(screen.getByLabelText(/Password/i), "WrongPassword1");
    await user.click(screen.getByRole("button", { name: /^Sign in$/i }));
    expect(await screen.findByText("Invalid email or password")).toBeInTheDocument();

    mode = "429";
    await user.click(screen.getByRole("button", { name: /^Sign in$/i }));
    expect(await screen.findByText(/2 minutes/i)).toBeInTheDocument();

    mode = "reviewer";
    await user.click(screen.getByRole("button", { name: /^Sign in$/i }));
    expect(await screen.findByRole("heading", { name: /Store verification queue/i })).toBeInTheDocument();
    unmount();

    // store_admin visiting /reviewer sees access denied with link to /dashboard.
    setStoredAuth({
      token: "admin.jwt.token",
      user: { id: "u1", name: "Priya", email: "priya@store.com", role: "store_admin" },
    });
    renderWithProviders(<AppShell />, ["/reviewer"]);
    expect(await screen.findByText(/You don't have access to this page/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Go to Store Dashboard/i })).toHaveAttribute(
      "href",
      "/dashboard"
    );
  });

  it("enforces declaration checkbox and GSTIN format in verification request dialog and validates store coordinates", async () => {
    const user = userEvent.setup();
    setStoredAuth({
      token: "admin.jwt.token",
      user: { id: "u1", name: "Priya", email: "priya@store.com", role: "store_admin" },
    });

    let verificationPayload = null;
    const storesList = [
      {
        id: "s1",
        name: "Unverified Store",
        city: "visakhapatnam",
        pinCode: "530002",
        mallName: null,
        address: "10 Beach Road",
        phone: "9848011223",
        verificationStatus: "unverified",
      },
      {
        id: "s2",
        name: "Rejected Store",
        city: "bengaluru",
        pinCode: "560001",
        mallName: null,
        address: "100 MG Road",
        phone: "9880011223",
        verificationStatus: "rejected",
        rejectionReason: "Desk phone unreachable",
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (url === "/api/stores" && (!init?.method || init.method === "GET")) {
        return jsonResponse(200, storesList);
      }
      if (String(url).includes("/products")) {
        return jsonResponse(200, { items: [], page: 1, limit: 1, totalItems: 0, totalPages: 0 });
      }
      if (url === "/api/stores/s1/verification-request" && init?.method === "POST") {
        verificationPayload = JSON.parse(init.body);
        return jsonResponse(200, { ...storesList[0], verificationStatus: "pending" });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    renderWithProviders(<DashboardPage />, ["/dashboard"]);
    expect(await screen.findByText("Not verified")).toBeInTheDocument();
    expect(screen.getByText("Desk phone unreachable")).toBeInTheDocument();

    const reqBtns = screen.getAllByRole("button", { name: /Request verification/i });
    await user.click(reqBtns[0]);
    expect(await screen.findByText(/manual review by the StockSpot team/i)).toBeInTheDocument();

    // Unchecked declaration + invalid GSTIN blocked client-side.
    await user.type(screen.getByLabelText(/GSTIN/i), "BAD");
    await user.click(screen.getByRole("button", { name: /Submit verification request/i }));
    expect(await screen.findByText(/15 uppercase letters or numbers/i)).toBeInTheDocument();
    expect(screen.getByText(/must confirm you are authorised/i)).toBeInTheDocument();
    expect(verificationPayload).toBeNull();

    // Valid uppercase GSTIN + checked declaration submits cleanly.
    const gstinField = screen.getByLabelText(/GSTIN/i);
    await user.clear(gstinField);
    await user.type(gstinField, "29abcde1234f1z5");
    await user.click(
      screen.getByLabelText(/I confirm I am authorised to manage this store/i)
    );
    await user.click(screen.getByRole("button", { name: /Submit verification request/i }));

    await waitFor(() =>
      expect(verificationPayload).toEqual({
        gstin: "29ABCDE1234F1Z5",
        declaration: true,
      })
    );
  });

  it("renders ReviewerQueuePage with status-only tab requests and validates 1-300 char reject reason", async () => {
    const user = userEvent.setup();
    setStoredAuth({
      token: "reviewer.jwt.token",
      user: { id: "r1", name: "Reviewer", email: "demo.reviewer@stockspot.local", role: "platform_reviewer" },
    });

    const requestedUrls = [];
    let rejectPayload = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      requestedUrls.push(String(url));
      if (String(url).startsWith("/api/admin/verifications")) {
        return jsonResponse(200, {
          items: [
            {
              id: "s-pending-1",
              name: "Coastal Gear",
              city: "visakhapatnam",
              pinCode: "530002",
              address: "10 Beach Road",
              phone: "9848011223",
              gstin: "37ABCDE1234F1Z5",
              verificationStatus: "pending",
              verificationRequestedAt: new Date().toISOString(),
            },
          ],
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
        });
      }
      if (url === "/api/admin/stores/s-pending-1/verification" && init?.method === "PATCH") {
        rejectPayload = JSON.parse(init.body);
        return jsonResponse(200, { id: "s-pending-1", verificationStatus: "rejected" });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    renderWithProviders(<ReviewerQueuePage />, ["/reviewer"]);
    expect(await screen.findByText("Coastal Gear")).toBeInTheDocument();
    expect(screen.getByText(/37ABCDE1234F1Z5/)).toBeInTheDocument();
    expect(requestedUrls[0]).toBe("/api/admin/verifications?status=pending");

    await user.click(screen.getByRole("button", { name: /^Reject$/i }));
    await user.click(await screen.findByRole("button", { name: /Confirm reject/i }));
    expect(await screen.findByText(/between 1 and 300 characters/i)).toBeInTheDocument();
    expect(rejectPayload).toBeNull();

    await user.type(screen.getByLabelText(/Rejection reason/i), "Phone unreachable");
    await user.click(screen.getByRole("button", { name: /Confirm reject/i }));

    await waitFor(() =>
      expect(rejectPayload).toEqual({ decision: "reject", reason: "Phone unreachable" })
    );

    await user.click(screen.getByRole("tab", { name: "Verified" }));
    await waitFor(() => expect(requestedUrls).toContain("/api/admin/verifications?status=verified"));
  });

  it("validates store create/edit coordinate pairs, fills geolocation into Store form, and handles Reviewer Approve and 409 refresh", async () => {
    const user = userEvent.setup();
    setStoredAuth({
      token: "admin.jwt.token",
      user: { id: "u1", name: "Priya", email: "priya@store.com", role: "store_admin" },
    });

    let patchStoreBody = null;
    const storeDoc = {
      id: "s-edit-1",
      name: "Harbor Store",
      city: "visakhapatnam",
      pinCode: "530002",
      mallName: null,
      address: "10 Beach Road",
      phone: "9848011223",
      verificationStatus: "unverified",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (url === "/api/stores" && (!init?.method || init.method === "GET")) {
        return jsonResponse(200, [storeDoc]);
      }
      if (String(url).includes("/products")) {
        return jsonResponse(200, { items: [], page: 1, limit: 1, totalItems: 0, totalPages: 0 });
      }
      if (url === "/api/stores/s-edit-1" && init?.method === "PATCH") {
        patchStoreBody = JSON.parse(init.body);
        return jsonResponse(200, {
          ...storeDoc,
          location: { type: "Point", coordinates: [patchStoreBody.longitude, patchStoreBody.latitude] },
        });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (success) =>
          success({ coords: { latitude: 17.7385, longitude: 83.3185 } }),
      },
    });

    const { unmount } = renderWithProviders(<DashboardPage />, ["/dashboard"]);
    await screen.findByText("Harbor Store");

    await user.click(screen.getByRole("button", { name: /^Edit$/i }));
    const latInput = await screen.findByLabelText(/^Latitude$/i);
    const lngInput = screen.getByLabelText(/^Longitude$/i);
    await user.type(latInput, "17.7385");
    await user.click(screen.getByRole("button", { name: /Save changes/i }));

    expect(
      await screen.findByText(/Enter both latitude and longitude, or leave both blank/i)
    ).toBeInTheDocument();
    expect(patchStoreBody).toBeNull();

    await user.clear(latInput);
    await user.type(latInput, "95");
    await user.type(lngInput, "185");
    await user.click(screen.getByRole("button", { name: /Save changes/i }));
    expect(await screen.findByText(/Latitude must be between -90 and 90/i)).toBeInTheDocument();
    expect(screen.getByText(/Longitude must be between -180 and 180/i)).toBeInTheDocument();
    expect(patchStoreBody).toBeNull();

    await user.click(screen.getByRole("button", { name: /Use current location/i }));
    expect(await screen.findByText("You can change these values.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Save changes/i }));

    await waitFor(() =>
      expect(patchStoreBody).toMatchObject({ latitude: 17.7385, longitude: 83.3185 })
    );
    expect(patchStoreBody).not.toHaveProperty("location");
    expect(patchStoreBody).not.toHaveProperty("verificationStatus");
    expect(patchStoreBody).not.toHaveProperty("verifiedBy");
    unmount();

    // Reviewer approve + 409 conflict refreshes the queue.
    setStoredAuth({
      token: "reviewer.jwt.token",
      user: { id: "r1", name: "Reviewer", email: "demo.reviewer@stockspot.local", role: "platform_reviewer" },
    });

    let queueFetchCount = 0;
    let approveBody = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (String(url).startsWith("/api/admin/verifications")) {
        queueFetchCount += 1;
        return jsonResponse(200, {
          items: [
            {
              id: "s-rev-1",
              name: "Review Me",
              city: "bengaluru",
              pinCode: "560001",
              address: "MG Road 1",
              phone: "9880011223",
              verificationStatus: "pending",
              verificationRequestedAt: new Date().toISOString(),
            },
          ],
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
        });
      }
      if (url === "/api/admin/stores/s-rev-1/verification" && init?.method === "PATCH") {
        approveBody = JSON.parse(init.body);
        return jsonResponse(409, {
          error: { code: "CONFLICT", message: "Store is no longer pending review" },
        });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    renderWithProviders(<ReviewerQueuePage />, ["/reviewer"]);
    await screen.findByText("Review Me");
    const initialCount = queueFetchCount;

    await user.click(screen.getByRole("button", { name: /^Approve$/i }));
    await user.click(await screen.findByRole("button", { name: /Confirm approve/i }));

    expect(await screen.findByText("Store is no longer pending review")).toBeInTheDocument();
    expect(approveBody).toEqual({ decision: "approve" });
    await waitFor(() => expect(queueFetchCount).toBeGreaterThan(initialCount));
  });
});
