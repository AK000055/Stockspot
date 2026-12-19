import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "../App.jsx";
import { AuthProvider } from "../context/AuthContext.jsx";
import { setStoredAuth } from "../lib/storage.js";

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const STORE_ID = "65f1a2b3c4d5e6f7a8b9c0d2";
const PRODUCT_ID = "65f1a2b3c4d5e6f7a8b9c0d1";
const RES_ID = "65f1a2b3c4d5e6f7a8b9c0d3";

const SAMPLE_STORE = {
  id: STORE_ID,
  name: "Metro Kicks Indiranagar",
  city: "bengaluru",
  pinCode: "560038",
  mallName: "Orion Mall",
  address: "100 Feet Road, HAL 2nd Stage",
  phone: "9880011223",
};

const SAMPLE_PRODUCT = {
  id: PRODUCT_ID,
  storeId: STORE_ID,
  name: "Air Runner Pro",
  brand: "Nike",
  category: "shoes",
  sku: "NK-01",
  price: 5499,
  stock: 2,
  attributes: { size: "UK 9", color: "teal" },
  store: SAMPLE_STORE,
};

const SAMPLE_RESERVATION = {
  id: RES_ID,
  productId: PRODUCT_ID,
  storeId: STORE_ID,
  shopperName: "Aarav Mehta",
  shopperPhone: "9876543210",
  quantity: 1,
  status: "active",
  store: SAMPLE_STORE,
  productSnapshot: {
    name: "Air Runner Pro",
    brand: "Nike",
    price: 5499,
    attributes: { size: "UK 9" },
  },
  expiresAt: new Date(Date.now() + 25 * 60 * 1000).toISOString(),
  createdAt: new Date().toISOString(),
};

function mockApiRoutes({ reservationStatus = "active", onCancelCall } = {}) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const method = init?.method || "GET";
    if (String(url).startsWith("/api/products/search")) {
      return jsonResponse(200, {
        items: [SAMPLE_PRODUCT],
        page: 1,
        limit: 20,
        totalItems: 1,
        totalPages: 1,
      });
    }
    if (url === `/api/reservations/${RES_ID}` && method === "GET") {
      return jsonResponse(200, { ...SAMPLE_RESERVATION, status: reservationStatus });
    }
    if (url === `/api/reservations/${RES_ID}/cancel` && method === "PATCH") {
      onCancelCall?.(init);
      return jsonResponse(200, {
        ...SAMPLE_RESERVATION,
        status: "cancelled",
        cancelledAt: new Date().toISOString(),
      });
    }
    if (url === `/api/stores/${STORE_ID}` && method === "GET") {
      return jsonResponse(200, SAMPLE_STORE);
    }
    if (url === "/api/stores" && method === "GET") {
      return jsonResponse(200, [SAMPLE_STORE]);
    }
    if (String(url).startsWith(`/api/stores/${STORE_ID}/products`) && method === "GET") {
      return jsonResponse(200, {
        items: [SAMPLE_PRODUCT],
        page: 1,
        limit: 20,
        totalItems: 1,
        totalPages: 1,
      });
    }
    if (String(url).startsWith(`/api/stores/${STORE_ID}/reservations`) && method === "GET") {
      return jsonResponse(200, {
        items: [SAMPLE_RESERVATION],
        page: 1,
        limit: 20,
        totalItems: 1,
        totalPages: 1,
      });
    }
    return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
  });
}

function renderAt(path) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <AppShell />
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("Page render smoke tests across all StockSpot routes", () => {
  it("renders SearchPage (/) with product card and Reserve action", async () => {
    mockApiRoutes();
    renderAt("/");
    expect(await screen.findByText("Air Runner Pro")).toBeInTheDocument();
    expect(screen.getByText("Only 2 left")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Reserve$/i })).toBeInTheDocument();
  });

  it("renders ReservationConfirmationPage (/holds/:id) with snapshot and empty-body cancel", async () => {
    let cancelInit = null;
    mockApiRoutes({ onCancelCall: (init) => { cancelInit = init; } });
    setStoredAuth({
      token: "cust.jwt.token",
      user: { id: "c1", name: "Aarav", email: "aarav@example.com", role: "customer" },
    });

    renderAt(`/holds/${RES_ID}`);
    expect(await screen.findByText("Air Runner Pro")).toBeInTheDocument();
    expect(screen.getByText("Metro Kicks Indiranagar")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Cancel hold/i }));
    await user.click(await screen.findByRole("button", { name: /Yes, cancel hold/i }));

    await waitFor(() => expect(cancelInit).not.toBeNull());
    expect(cancelInit.body).toBeUndefined();
    expect(cancelInit.headers["Content-Type"]).toBeUndefined();
    expect(cancelInit.headers["X-Reservation-Token"]).toBeUndefined();
  });

  it("prompts sign-in when unauthenticated on /holds/:id and renders expired status when authenticated", async () => {
    mockApiRoutes();
    renderAt(`/holds/${RES_ID}`);
    expect(
      await screen.findByText(/Sign in to view reservation/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Customer sign-in/i })).toHaveAttribute("href", "/login");

    mockApiRoutes({ reservationStatus: "expired" });
    setStoredAuth({
      token: "cust.jwt.token",
      user: { id: "c1", name: "Aarav", email: "aarav@example.com", role: "customer" },
    });
    renderAt(`/holds/${RES_ID}`);
    expect(await screen.findByText(/This hold has expired/i)).toBeInTheDocument();
  });

  it("renders LoginPage (/login) and redirects unauthenticated dashboard visits to /login", async () => {
    renderAt("/dashboard");
    expect(
      await screen.findByRole("heading", { name: /Store admin sign in/i })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Email/i)).toBeInTheDocument();
  });

  it("renders SignupPage (/signup) with byte counter hint", async () => {
    renderAt("/signup");
    expect(
      await screen.findByRole("heading", { name: /Create store admin account/i })
    ).toBeInTheDocument();
    expect(screen.getByText(/8 to 72 UTF-8 bytes/i)).toBeInTheDocument();
  });

  it("renders DashboardPage (/dashboard) for authenticated admin", async () => {
    setStoredAuth({
      token: "jwt.test.token",
      user: { id: "u1", name: "Priya", email: "priya@store.com", role: "store_admin" },
    });
    mockApiRoutes();
    renderAt("/dashboard");
    expect(await screen.findByText("Metro Kicks Indiranagar")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Inventory/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Reservations/i })).toBeInTheDocument();
  });

  it("renders InventoryPage (/stores/:storeId/inventory) and signs out cleanly to /", async () => {
    setStoredAuth({
      token: "jwt.test.token",
      user: { id: "u1", name: "Priya", email: "priya@store.com", role: "store_admin" },
    });
    mockApiRoutes();
    renderAt(`/stores/${STORE_ID}/inventory`);
    expect(await screen.findAllByText("Air Runner Pro")).not.toHaveLength(0);
    expect(screen.getByRole("button", { name: /Add product/i })).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Sign out/i }));
    expect(await screen.findByText(/Find nearby store stock right now/i)).toBeInTheDocument();
  });

  it("renders ReservationsPage (/stores/:storeId/reservations)", async () => {
    setStoredAuth({
      token: "jwt.test.token",
      user: { id: "u1", name: "Priya", email: "priya@store.com", role: "store_admin" },
    });
    mockApiRoutes();
    renderAt(`/stores/${STORE_ID}/reservations`);
    expect(await screen.findByText("Aarav Mehta")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Active" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Mark picked up/i })).toBeInTheDocument();
  });

  it("renders NotFoundPage (*) with home link", async () => {
    renderAt("/does-not-exist");
    expect(await screen.findByRole("heading", { name: /Page not found/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to StockSpot search/i })).toHaveAttribute(
      "href",
      "/"
    );
  });
});
