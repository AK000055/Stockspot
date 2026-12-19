import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export const THEME_STORAGE_KEY = "stockspot.theme";
const VALID_THEMES = new Set(["light", "dark", "system"]);

const ThemeContext = createContext(null);

export function normalizeThemePreference(raw) {
  return typeof raw === "string" && VALID_THEMES.has(raw) ? raw : "system";
}

export function readStoredThemePreference() {
  if (typeof window === "undefined") {
    return "system";
  }
  try {
    return normalizeThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

export function getSystemPrefersDark() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return Boolean(window.matchMedia("(prefers-color-scheme: dark)").matches);
}

export function resolveThemeMode(theme, systemPrefersDark) {
  if (theme === "dark") return "dark";
  if (theme === "light") return "light";
  return systemPrefersDark ? "dark" : "light";
}

export function applyDocumentTheme(resolvedTheme) {
  if (typeof document === "undefined") {
    return;
  }
  const isDark = resolvedTheme === "dark";
  document.documentElement.classList.toggle("dark", isDark);
  document.documentElement.style.colorScheme = isDark ? "dark" : "light";
}

function ThemeProviderRoot({ children }) {
  const [theme, setThemeState] = useState(() => readStoredThemePreference());
  const [systemPrefersDark, setSystemPrefersDark] = useState(() => getSystemPrefersDark());

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemPrefersDark(Boolean(mediaQuery.matches));

    const handleChange = (event) => {
      setSystemPrefersDark(Boolean(event?.matches ?? mediaQuery.matches));
    };

    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", handleChange);
      return () => mediaQuery.removeEventListener("change", handleChange);
    }
    if (typeof mediaQuery.addListener === "function") {
      mediaQuery.addListener(handleChange);
      return () => mediaQuery.removeListener(handleChange);
    }
    return undefined;
  }, []);

  const resolvedTheme = resolveThemeMode(theme, systemPrefersDark);

  useEffect(() => {
    applyDocumentTheme(resolvedTheme);
  }, [resolvedTheme]);

  const setTheme = useCallback((nextValue) => {
    const normalized = normalizeThemePreference(nextValue);
    setThemeState(normalized);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, normalized);
      } catch {
        // Ignore storage write errors in restricted browsing contexts.
      }
    }
  }, []);

  const value = useMemo(
    () => ({
      theme,
      resolvedTheme,
      setTheme,
    }),
    [theme, resolvedTheme, setTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function ThemeProvider({ children }) {
  const existing = useContext(ThemeContext);
  if (existing) {
    return children;
  }
  return <ThemeProviderRoot>{children}</ThemeProviderRoot>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used inside ThemeProvider");
  }
  return ctx;
}
