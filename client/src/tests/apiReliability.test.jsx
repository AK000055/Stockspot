import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "../App.jsx";
import { ApiError, apiFetch } from "../api/client.js";
import { AuthProvider } from "../context/AuthContext.jsx";

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderSearchHome() {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={["/"]}>
        <AppShell />
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("Frontend API Error Classification and Recovery Reliability", () => {
  it("classifies network errors, Vite proxy ECONNREFUSED, DB unavailable, auth/validation, and genuine 500 distinctly", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");

    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(apiFetch("/api/products/search")).rejects.toMatchObject({
      name: "ApiError",
      status: 503,
      code: "SERVICE_UNAVAILABLE",
    });

    fetchMock.mockResolvedValueOnce(
      new Response("Vite proxy error: AggregateError [ECONNREFUSED]", {
        status: 500,
        headers: { "Content-Type": "text/plain" },
      })
    );
    await expect(apiFetch("/api/products/search")).rejects.toMatchObject({
      status: 500,
      code: "SERVICE_UNAVAILABLE",
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse(503, {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Backend service is temporarily unavailable. Please try again.",
        },
      })
    );
    await expect(apiFetch("/api/health")).rejects.toMatchObject({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse(503, {
        error: {
          code: "DATABASE_UNAVAILABLE",
          message: "Database connection is not ready. Please try again shortly.",
        },
      })
    );
    await expect(apiFetch("/api/health")).rejects.toMatchObject({
      status: 503,
      code: "DATABASE_UNAVAILABLE",
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse(503, {
        error: {
          code: "DATABASE_UNAVAILABLE",
          message: "Database connection is not ready. Please try again shortly.",
        },
      })
    );
    await expect(apiFetch("/api/products/search")).rejects.toMatchObject({
      status: 503,
      code: "DATABASE_UNAVAILABLE",
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse(401, {
        error: {
          code: "UNAUTHORIZED",
          message: "Invalid credentials",
        },
      })
    );
    await expect(apiFetch("/api/stores")).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
      message: "Invalid credentials",
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse(400, {
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed",
          details: [{ field: "pinCode", message: "Must be 6 digits" }],
        },
      })
    );
    await expect(apiFetch("/api/products/search?pinCode=12")).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      details: [{ field: "pinCode", message: "Must be 6 digits" }],
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse(500, {
        error: {
          code: "INTERNAL_ERROR",
          message: "Something went wrong",
        },
      })
    );
    await expect(apiFetch("/api/products/search")).rejects.toBeInstanceOf(ApiError);
    fetchMock.mockResolvedValueOnce(
      jsonResponse(500, {
        error: {
          code: "INTERNAL_ERROR",
          message: "Something went wrong",
        },
      })
    );
    await expect(apiFetch("/api/products/search")).rejects.toMatchObject({
      status: 500,
      code: "INTERNAL_ERROR",
    });
  });

  it("renders distinct Backend Unavailable UI without INTERNAL_ERROR or request loops, and recovers on retry", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("ECONNREFUSED"))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          items: [
            {
              id: "65f1a2b3c4d5e6f7a8b9c0d1",
              storeId: "65f1a2b3c4d5e6f7a8b9c0d2",
              name: "Recovery Running Shoe",
              brand: "Asics",
              category: "shoes",
              price: 4999,
              stock: 5,
              attributes: { size: "UK 8" },
              store: {
                id: "65f1a2b3c4d5e6f7a8b9c0d2",
                name: "City Sports Hub",
                city: "bengaluru",
                pinCode: "560001",
                address: "MG Road",
                phone: "9880011223",
              },
            },
          ],
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
        })
      );

    renderSearchHome();

    expect(await screen.findByText("Backend service unavailable")).toBeInTheDocument();
    expect(screen.getByText("SERVICE_UNAVAILABLE")).toBeInTheDocument();
    expect(screen.queryByText("INTERNAL_ERROR")).not.toBeInTheDocument();

    // Verify no uncontrolled retry loop occurred after initial load failure
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /try again/i }));

    expect(await screen.findByText("Recovery Running Shoe")).toBeInTheDocument();
    expect(screen.queryByText("Backend service unavailable")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("distinguishes DATABASE_UNAVAILABLE from genuine INTERNAL_ERROR in SearchPage error banner", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse(503, {
          error: {
            code: "DATABASE_UNAVAILABLE",
            message: "Database connection is not ready. Please try again shortly.",
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse(500, {
          error: {
            code: "INTERNAL_ERROR",
            message: "Something went wrong",
          },
        })
      );

    renderSearchHome();
    expect(await screen.findByText("Database unavailable")).toBeInTheDocument();
    expect(screen.getByText("DATABASE_UNAVAILABLE")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /try again/i }));

    expect(await screen.findByText("Internal server error")).toBeInTheDocument();
    expect(screen.getByText("INTERNAL_ERROR")).toBeInTheDocument();
  });
});
