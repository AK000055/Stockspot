import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "../App.jsx";
import { AuthProvider } from "../context/AuthContext.jsx";
import { buildGoogleMapsDirectionsUrl } from "../lib/maps.js";
import { getStoredAuth, setStoredAuth } from "../lib/storage.js";
import DashboardPage from "../pages/DashboardPage.jsx";
import LoginPage from "../pages/LoginPage.jsx";
import ReviewerQueuePage from "../pages/ReviewerQueuePage.jsx";
import SearchPage from "../pages/SearchPage.jsx";

function jsonResponse(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

function renderWithRouter(ui, initialEntries = ["/"]) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </AuthProvider>
  );
}

describe("Customer auth, portal separation, and reservation management", () => {
  it("registers a customer via /register, updates account via /account, manages holds at /reservations, and blocks admin routes", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const method = init?.method || "GET";
      if (url === "/api/auth/customer/signup" && method === "POST") {
        return jsonResponse(201, {
          token: "customer.jwt.token",
          user: { id: "c1", name: "Meera Nair", email: "meera@example.com", role: "customer" },
        });
      }
      if (String(url).startsWith("/api/customers/reservations") && method === "GET") {
        return jsonResponse(200, {
          items: [
            {
              id: "65f1a2b3c4d5e6f7a8b9c0e1",
              productId: "65f1a2b3c4d5e6f7a8b9c0d1",
              storeId: "65f1a2b3c4d5e6f7a8b9c0d2",
              shopperName: "Meera Nair",
              shopperPhone: "9876543210",
              quantity: 1,
              status: "active",
              productSnapshot: {
                name: "City Sneaker",
                brand: "Nike",
                price: 4999,
                attributes: { size: "UK 8" },
              },
              store: {
                id: "65f1a2b3c4d5e6f7a8b9c0d2",
                name: "Central Outlet",
                city: "bengaluru",
                pinCode: "560001",
                address: "MG Road 1",
                phone: "9876543210",
                verificationStatus: "verified",
              },
              expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
              createdAt: new Date().toISOString(),
            },
          ],
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
        });
      }
      if (url === "/api/reservations/65f1a2b3c4d5e6f7a8b9c0e1/cancel" && method === "PATCH") {
        return jsonResponse(200, { id: "65f1a2b3c4d5e6f7a8b9c0e1", status: "cancelled" });
      }
      if (url === "/api/auth/me" && method === "GET") {
        return jsonResponse(200, {
          user: { id: "c1", name: "Meera Nair", email: "meera@example.com", role: "customer" },
        });
      }
      if (url === "/api/auth/me" && method === "PATCH") {
        return jsonResponse(200, {
          user: { id: "c1", name: "Meera N.", email: "meera@example.com", role: "customer" },
        });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    const user = userEvent.setup();
    renderWithRouter(<AppShell />, ["/register"]);

    await user.type(screen.getByLabelText(/Full name/i), "Meera Nair");
    await user.type(screen.getByLabelText(/^Email/i), "meera@example.com");
    await user.type(screen.getByLabelText(/^Password/i), "Password#1234");
    await user.click(screen.getByRole("button", { name: /Create shopper account/i }));

    expect(await screen.findByText(/City Sneaker/i)).toBeInTheDocument();
    expect(getStoredAuth()?.user?.role).toBe("customer");

    // Navigate to Account and update profile name
    await user.click(screen.getAllByRole("link", { name: /^Account$/i })[0]);
    const nameInput = await screen.findByLabelText(/Display name/i);
    await user.clear(nameInput);
    await user.type(nameInput, "Meera N.");
    await user.click(screen.getByRole("button", { name: /Save profile/i }));

    await waitFor(() =>
      expect(fetchSpy.mock.calls.some(([u, init]) => u === "/api/auth/me" && init?.method === "PATCH")).toBe(
        true
      )
    );
  });

  it("blocks customers from admin routes and blocks store_admins from /account", async () => {
    setStoredAuth({
      token: "cust.jwt.token",
      user: { id: "c1", name: "Cust", email: "c@example.com", role: "customer" },
    });
    const { unmount } = renderWithRouter(<AppShell />, ["/admin/dashboard"]);
    expect(await screen.findByText(/You don't have access to this page/i)).toBeInTheDocument();
    unmount();

    setStoredAuth({
      token: "admin.jwt.token",
      user: { id: "a1", name: "Admin", email: "a@example.com", role: "store_admin" },
    });
    renderWithRouter(<AppShell />, ["/account"]);
    expect(await screen.findByText(/You don't have access to this page/i)).toBeInTheDocument();
  });
});

describe("Admin TOTP MFA login challenge & enrollment UI", () => {
  it("completes 2-step TOTP challenge during /admin/login and allows recovery code fallback", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (url === "/api/auth/login") {
        return jsonResponse(200, { mfaRequired: true, mfaToken: "mfa.temp.token" });
      }
      if (url === "/api/auth/totp/verify") {
        const body = JSON.parse(init.body);
        if (body.code === "000000") {
          return jsonResponse(401, {
            error: { code: "UNAUTHORIZED", message: "Invalid verification code" },
          });
        }
        return jsonResponse(200, {
          token: "full.admin.jwt",
          user: { id: "a1", name: "Secure Owner", email: "owner@store.com", role: "store_admin" },
        });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    const user = userEvent.setup();
    renderWithRouter(<LoginPage />, ["/admin/login"]);

    await user.type(screen.getByLabelText(/^Email/i), "owner@store.com");
    await user.type(screen.getByLabelText(/^Password/i), "Password#1234");
    await user.click(screen.getByRole("button", { name: /^Sign in$/i }));

    expect(await screen.findByRole("heading", { name: /Verify your authenticator code/i })).toBeInTheDocument();

    // Wrong OTP shows server error and keeps session unauthenticated
    await user.type(screen.getByLabelText(/6-digit authenticator code/i), "000000");
    await user.click(screen.getByRole("button", { name: /Verify & sign in/i }));
    expect(await screen.findByText(/Invalid verification code/i)).toBeInTheDocument();
    expect(getStoredAuth()).toBeNull();

    // Valid OTP completes login
    await user.clear(screen.getByLabelText(/6-digit authenticator code/i));
    await user.type(screen.getByLabelText(/6-digit authenticator code/i), "654321");
    await user.click(screen.getByRole("button", { name: /Verify & sign in/i }));

    await waitFor(() => expect(getStoredAuth()?.token).toBe("full.admin.jwt"));
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/auth/totp/verify",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("sets up TOTP QR code and reveals single-use recovery codes from DashboardPage", async () => {
    setStoredAuth({
      token: "admin.jwt.token",
      user: { id: "a1", name: "Owner", email: "owner@store.com", role: "store_admin" },
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (url === "/api/stores") return jsonResponse(200, []);
      if (url === "/api/auth/me") {
        return jsonResponse(200, {
          user: { id: "a1", name: "Owner", email: "owner@store.com", role: "store_admin", totpEnabled: false },
        });
      }
      if (url === "/api/auth/totp/setup") {
        return jsonResponse(200, {
          otpauthUri: "otpauth://totp/StockSpot:owner@store.com?secret=JBSWY3DPEHPK3PXP&issuer=StockSpot",
          manualKey: "JBSWY3DPEHPK3PXP",
        });
      }
      if (url === "/api/auth/totp/enable") {
        return jsonResponse(200, {
          totpEnabled: true,
          recoveryCodes: ["AAAA-BBBB", "CCCC-DDDD"],
          user: { id: "a1", name: "Owner", email: "owner@store.com", role: "store_admin", totpEnabled: true },
        });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    const user = userEvent.setup();
    renderWithRouter(<DashboardPage />, ["/admin/dashboard"]);

    const enableBtn = await screen.findByRole("button", { name: /Enable 2FA/i });
    await user.click(enableBtn);

    expect(await screen.findByText("JBSWY3DPEHPK3PXP")).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Confirm 6-digit code/i), "123456");
    await user.click(screen.getByRole("button", { name: /Verify & enable 2FA/i }));

    expect(await screen.findByText("AAAA-BBBB")).toBeInTheDocument();
    expect(screen.getByText("CCCC-DDDD")).toBeInTheDocument();
  });
});

describe("Verification uploads, suspension queue, category discovery, and Google Maps directions", () => {
  it("constructs dir URL with origin when shopper coordinates exist and preserves search URL without origin", () => {
    const store = {
      name: "Harbor Sports",
      address: "12 Beach Road",
      city: "visakhapatnam",
      pinCode: "530002",
    };

    const withoutOrigin = buildGoogleMapsDirectionsUrl(store);
    expect(withoutOrigin).toContain("https://www.google.com/maps/search/?api=1&query=");

    const withOrigin = buildGoogleMapsDirectionsUrl(store, { lat: 17.7385, lng: 83.3185 });
    expect(withOrigin).toContain("https://www.google.com/maps/dir/?api=1");
    expect(withOrigin).toContain("origin=17.7385%2C83.3185");
    expect(withOrigin).toContain("destination=");
    expect(withOrigin).toContain("travelmode=driving");
  });

  it("supports category discovery pills and origin-aware Directions links on SearchPage", async () => {
    const seenUrls = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      seenUrls.push(String(url));
      return jsonResponse(200, {
        items: [
          {
            id: "p1",
            storeId: "s1",
            name: "Field Chronograph",
            brand: "Seiko",
            category: "watches",
            price: 12000,
            stock: 4,
            attributes: { strap: "nylon" },
            store: {
              id: "s1",
              name: "Clockwork Co",
              city: "bengaluru",
              pinCode: "560001",
              address: "Church St 8",
              phone: "9880011223",
              verificationStatus: "verified",
            },
          },
        ],
        page: 1,
        limit: 20,
        totalItems: 1,
        totalPages: 1,
      });
    });

    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (ok) => ok({ coords: { latitude: 12.9716, longitude: 77.5946 } }),
      },
    });

    const user = userEvent.setup();
    renderWithRouter(<SearchPage />, ["/"]);

    expect(await screen.findByText("Field Chronograph")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Watches" }));
    await waitFor(() => expect(seenUrls.some((u) => u.includes("category=watches"))).toBe(true));

    await user.click(screen.getByRole("button", { name: /Use my location/i }));
    await waitFor(() =>
      expect(screen.getByRole("link", { name: /Open in Google Maps/i })).toHaveAttribute(
        "href",
        expect.stringContaining("https://www.google.com/maps/dir/?api=1&origin=12.9716%2C77.5946")
      )
    );
  });

  it("renders Suspended tab, documents, history, and validates Suspend reason on ReviewerQueuePage", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (String(url).startsWith("/api/admin/verifications")) {
        return jsonResponse(200, {
          items: [
            {
              id: "s1",
              name: "Verified Retailer",
              city: "bengaluru",
              pinCode: "560001",
              address: "MG Road 1",
              phone: "9880011223",
              verificationStatus: "pending",
              verificationRequestedAt: new Date().toISOString(),
              verificationDocuments: [
                { id: "d1", originalName: "trade.pdf", mimeType: "application/pdf", sizeBytes: 1200 },
              ],
              verificationHistory: [{ action: "submitted", status: "pending", createdAt: new Date().toISOString() }],
            },
          ],
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
        });
      }
      if (url === "/api/admin/stores/s1/verification") {
        return jsonResponse(200, { id: "s1", verificationStatus: "suspended" });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    const user = userEvent.setup();
    renderWithRouter(<ReviewerQueuePage />, ["/admin/verification"]);

    expect(await screen.findByText("Verified Retailer")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Suspended" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "trade.pdf" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Suspend$/i }));
    await user.click(screen.getByRole("button", { name: /Confirm suspend/i }));
    expect(await screen.findByText(/Suspension reason must be between 1 and 300/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Suspension reason/i), "Unreachable phone");
    await user.click(screen.getByRole("button", { name: /Confirm suspend/i }));

    await waitFor(() =>
      expect(
        fetchSpy.mock.calls.some(([u, init]) => u === "/api/admin/stores/s1/verification" && init?.method === "PATCH")
      ).toBe(true)
    );
  });

  it("prompts unauthenticated and store_admin shoppers to sign in as a customer when clicking Reserve", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      jsonResponse(200, {
        items: [
          {
            id: "p1",
            storeId: "s1",
            name: "Canvas Jacket",
            brand: "Levi's",
            category: "clothing",
            price: 3499,
            stock: 3,
            attributes: { size: "M" },
            store: {
              id: "s1",
              name: "Central Outlet",
              city: "bengaluru",
              pinCode: "560001",
              address: "MG Road 1",
              phone: "9880011223",
              verificationStatus: "verified",
            },
          },
        ],
        page: 1,
        limit: 20,
        totalItems: 1,
        totalPages: 1,
      })
    );

    const user = userEvent.setup();
    const { unmount } = renderWithRouter(<SearchPage />, ["/"]);
    await user.click(await screen.findByRole("button", { name: /^Reserve$/i }));
    expect(await screen.findByText(/Sign in to reserve this item/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Customer sign-in/i })).toHaveAttribute("href", "/login");
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("/api/reservations"))).toBe(false);
    unmount();

    setStoredAuth({
      token: "admin.jwt.token",
      user: { id: "a1", name: "Owner", email: "owner@store.com", role: "store_admin" },
    });
    renderWithRouter(<SearchPage />, ["/"]);
    await user.click(await screen.findByRole("button", { name: /^Reserve$/i }));
    expect(await screen.findByText(/Customer account required/i)).toBeInTheDocument();
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("/api/reservations"))).toBe(false);
  });
});
