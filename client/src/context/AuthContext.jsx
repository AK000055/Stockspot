import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { clearStoredAuth, getStoredAuth, setStoredAuth } from "../lib/storage.js";
import { registerUnauthorizedHandler } from "../api/client.js";
import { loginAdmin, signupAdmin } from "../api/endpoints.js";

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

  const login = useCallback(async (credentials) => {
    const result = await loginAdmin(credentials);
    const nextAuth = { token: result.token, user: result.user };
    setStoredAuth(nextAuth);
    setAuth(nextAuth);
    return result;
  }, []);

  const signup = useCallback(async (payload) => {
    const result = await signupAdmin(payload);
    const nextAuth = { token: result.token, user: result.user };
    setStoredAuth(nextAuth);
    setAuth(nextAuth);
    return result;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user: auth?.user || null,
        token: auth?.token || null,
        isAuthenticated: Boolean(auth?.token && auth?.user),
        login,
        signup,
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
