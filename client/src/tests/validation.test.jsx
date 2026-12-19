import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext.jsx";
import { setStoredAuth } from "../lib/storage.js";
import InventoryPage from "../pages/InventoryPage.jsx";
import SearchPage from "../pages/SearchPage.jsx";
import SignupPage from "../pages/SignupPage.jsx";

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SAMPLE_PRODUCT = {
  id: "65f1a2b3c4d5e6f7a8b9c0d1",
  storeId: "65f1a2b3c4d5e6f7a8b9c0d2",
  name: "Air Runner Pro",
  brand: "Nike",
  category: "shoes",
  sku: "NK-01",
  price: 4999,
  stock: 4,
  attributes: { size: "UK 9", color: "black" },
  store: {
    id: "65f1a2b3c4d5e6f7a8b9c0d2",
    name: "Metro Kicks",
    city: "bengaluru",
    pinCode: "560001",
    mallName: null,
    address: "MG Road 12",
    phone: "9880011223",
  },
};

describe("Client form validation and request allowlists", () => {
  it("validates phone length and quantity bounds in the Reserve sheet before submitting", async () => {
    setStoredAuth({
      token: "cust.jwt.token",
      user: { id: "c1", name: "", email: "aarav@example.com", role: "customer" },
    });
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (String(url).startsWith("/api/products/search")) {
        return jsonResponse(200, {
          items: [SAMPLE_PRODUCT],
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
        });
      }
      if (url === "/api/reservations" && init?.method === "POST") {
        return jsonResponse(201, {
          id: "65f1a2b3c4d5e6f7a8b9c0f9",
          productId: SAMPLE_PRODUCT.id,
          storeId: SAMPLE_PRODUCT.storeId,
          customerId: "c1",
          shopperName: "Aarav Mehta",
          shopperPhone: "9876543210",
          quantity: 2,
          status: "active",
        });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={["/"]}>
          <Routes>
            <Route path="/" element={<SearchPage />} />
            <Route path="/holds/:reservationId" element={<div>Hold confirmation target</div>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    const reserveBtn = await screen.findByRole("button", { name: /^Reserve$/i });
    await user.click(reserveBtn);

    const nameInput = await screen.findByLabelText(/Your name/i);
    const phoneInput = screen.getByLabelText(/Phone number/i);
    const qtyInput = screen.getByRole("spinbutton", { name: /^Reservation quantity$/i });

    await user.type(nameInput, "Aarav Mehta");
    await user.type(phoneInput, "98765");
    await user.clear(qtyInput);
    await user.type(qtyInput, "8");
    await user.click(screen.getByRole("button", { name: /Confirm 30-min hold/i }));

    expect(await screen.findByText(/10-digit mobile number/i)).toBeInTheDocument();
    expect(screen.getByText(/between 1 and 4/i)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalledWith("/api/reservations", expect.anything());

    await user.clear(phoneInput);
    await user.type(phoneInput, "9876543210");
    await user.clear(qtyInput);
    await user.type(qtyInput, "2");
    await user.click(screen.getByRole("button", { name: /Confirm 30-min hold/i }));

    expect(await screen.findByText("Hold confirmation target")).toBeInTheDocument();
  });

  it("shows Only N left and refreshes search results when reservation hits 409", async () => {
    setStoredAuth({
      token: "cust.jwt.token",
      user: { id: "c1", name: "", email: "aarav@example.com", role: "customer" },
    });
    const user = userEvent.setup();
    let searchCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (String(url).startsWith("/api/products/search")) {
        searchCount += 1;
        return jsonResponse(200, {
          items: [{ ...SAMPLE_PRODUCT, stock: searchCount === 1 ? 4 : 1 }],
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
        });
      }
      if (url === "/api/reservations") {
        return jsonResponse(409, { error: { code: "CONFLICT", message: "Insufficient stock" } });
      }
      if (url === `/api/products/${SAMPLE_PRODUCT.id}`) {
        return jsonResponse(200, { ...SAMPLE_PRODUCT, stock: 1 });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={["/"]}>
          <SearchPage />
        </MemoryRouter>
      </AuthProvider>
    );

    await user.click(await screen.findByRole("button", { name: /^Reserve$/i }));
    await user.type(await screen.findByLabelText(/Your name/i), "Aarav Mehta");
    await user.type(screen.getByLabelText(/Phone number/i), "9876543210");
    await user.click(screen.getByRole("button", { name: /Confirm 30-min hold/i }));

    expect(await screen.findByText(/Only 1 left/i)).toBeInTheDocument();
    await waitFor(() => expect(searchCount).toBeGreaterThanOrEqual(2));
  });

  it("rejects ASCII >72 bytes and multi-byte emoji >72 UTF-8 bytes in Signup without calling API", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={["/signup"]}>
          <SignupPage />
        </MemoryRouter>
      </AuthProvider>
    );

    const passwordInput = screen.getByLabelText(/Password/i);
    await user.type(screen.getByLabelText(/Full name/i), "Priya Sharma");
    await user.type(screen.getByLabelText(/Email/i), "priya@store.com");

    await user.type(passwordInput, "a".repeat(73));
    await user.click(screen.getByRole("button", { name: /Create account/i }));
    expect(await screen.findByText(/at most 72 UTF-8 bytes/i)).toBeInTheDocument();

    await user.clear(passwordInput);
    await user.type(passwordInput, "🚀".repeat(20));
    await user.click(screen.getByRole("button", { name: /Create account/i }));
    expect(await screen.findByText(/at most 72 UTF-8 bytes/i)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("omits stock field when updating product metadata on InventoryPage", async () => {
    const user = userEvent.setup();
    setStoredAuth({
      token: "test.jwt.token",
      user: { id: "u1", name: "Priya", email: "priya@store.com", role: "store_admin" },
    });

    let patchPayload = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (url === `/api/stores/${SAMPLE_PRODUCT.storeId}` && (!init?.method || init.method === "GET")) {
        return jsonResponse(200, SAMPLE_PRODUCT.store);
      }
      if (String(url).startsWith(`/api/stores/${SAMPLE_PRODUCT.storeId}/products`)) {
        return jsonResponse(200, {
          items: [SAMPLE_PRODUCT],
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
        });
      }
      if (url === `/api/products/${SAMPLE_PRODUCT.id}` && init?.method === "PATCH") {
        patchPayload = JSON.parse(init.body);
        return jsonResponse(200, { ...SAMPLE_PRODUCT, name: patchPayload.name });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Not found" } });
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={[`/stores/${SAMPLE_PRODUCT.storeId}/inventory`]}>
          <Routes>
            <Route path="/stores/:storeId/inventory" element={<InventoryPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    );

    const editBtns = await screen.findAllByRole("button", { name: /Edit/i });
    await user.click(editBtns[0]);

    const prodName = await screen.findByLabelText(/Product name/i);
    await user.clear(prodName);
    await user.type(prodName, "Air Runner Max");
    await user.click(screen.getByRole("button", { name: /Save changes/i }));

    await waitFor(() => expect(patchPayload).not.toBeNull());
    expect(patchPayload).not.toHaveProperty("stock");
    expect(patchPayload.name).toBe("Air Runner Max");
  });
});
