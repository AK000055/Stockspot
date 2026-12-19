import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { clearStoredAuth, getStoredAuth, setStoredAuth } from "../lib/storage.js";
import { registerUnauthorizedHandler } from "../api/client.js";
import {
  loginAdmin,
  loginCustomer,
  signupAdmin,
  signupCustomer,
  verifyAdminTotp,
} from "../api/endpoints.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(() => getStoredAuth());

  const logout = useCallback(() => {
    clearStoredAuth();
    setAuth(null);
  }, []);

  useEffect(() => {
    return registerUnauthorizedHandler(() => {
      clearStoredAuth();
      setAuth(null);
    });
  }, []);

  const persistSession = useCallback((result) => {
    if (result?.token && result?.user) {
      const nextAuth = { token: result.token, user: result.user };
      setStoredAuth(nextAuth);
      setAuth(nextAuth);
    }
    return result;
  }, []);

  const login = useCallback(
    async (credentials) => {
      const result = await loginAdmin(credentials);
      if (result?.mfaRequired) {
        return result;
      }
      return persistSession(result);
    },
    [persistSession]
  );

  const completeMfaLogin = useCallback(
    async (payload) => {
      const result = await verifyAdminTotp(payload);
      return persistSession(result);
    },
    [persistSession]
  );

  const signup = useCallback(
    async (payload) => {
      const result = await signupAdmin(payload);
      return persistSession(result);
    },
    [persistSession]
  );

  const customerLogin = useCallback(
    async (credentials) => {
      const result = await loginCustomer(credentials);
      return persistSession(result);
    },
    [persistSession]
  );

  const customerSignup = useCallback(
    async (payload) => {
      const result = await signupCustomer(payload);
      return persistSession(result);
    },
    [persistSession]
  );

  const updateUser = useCallback((nextUser) => {
    setAuth((prev) => {
      if (!prev?.token || !nextUser) return prev;
      const updated = { token: prev.token, user: nextUser };
      setStoredAuth(updated);
      return updated;
    });
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user: auth?.user || null,
        token: auth?.token || null,
        isAuthenticated: Boolean(auth?.token && auth?.user),
        login,
        completeMfaLogin,
        signup,
        customerLogin,
        customerSignup,
        updateUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
