
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react";

type Theme = "light" | "dark";

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const STORAGE_KEY = "fm-theme";

const ThemeContext = createContext<ThemeContextType | undefined>(
  undefined
);

const listeners = new Set<() => void>();

let fallbackTheme: Theme | null = null;

function getSystemTheme(): Theme {
  if (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }

  return "light";
}

function getThemeSnapshot(): Theme {
  try {
    const savedTheme = localStorage.getItem(STORAGE_KEY);

    if (savedTheme === "light" || savedTheme === "dark") {
      return savedTheme;
    }
  } catch {
    // localStorage puede no estar disponible.
  }

  return fallbackTheme ?? getSystemTheme();
}

function getServerThemeSnapshot(): Theme {
  return "light";
}

function notifyThemeChange() {
  listeners.forEach((listener) => listener());
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  function handleStorage(event: StorageEvent) {
    if (event.key === STORAGE_KEY || event.key === null) {
      fallbackTheme = null;
      notifyThemeChange();
    }
  }

  const mediaQuery = window.matchMedia(
    "(prefers-color-scheme: dark)"
  );

  function handleSystemThemeChange() {
    let hasSavedTheme = false;

    try {
      const savedTheme = localStorage.getItem(STORAGE_KEY);

      hasSavedTheme =
        savedTheme === "light" || savedTheme === "dark";
    } catch {
      // Si localStorage falla, se utiliza el tema del sistema.
    }

    if (!hasSavedTheme) {
      fallbackTheme = null;
      notifyThemeChange();
    }
  }

  window.addEventListener("storage", handleStorage);
  mediaQuery.addEventListener("change", handleSystemThemeChange);

  return () => {
    listeners.delete(listener);

    window.removeEventListener("storage", handleStorage);
    mediaQuery.removeEventListener(
      "change",
      handleSystemThemeChange
    );
  };
}

export function ThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const theme = useSyncExternalStore(
    subscribe,
    getThemeSnapshot,
    getServerThemeSnapshot
  );

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const setTheme = useCallback((value: Theme) => {
    fallbackTheme = value;

    applyTheme(value);

    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // Se conserva la selección en memoria.
    }

    notifyThemeChange();
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === "light" ? "dark" : "light");
  }, [theme, setTheme]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        toggleTheme,
        setTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);

  if (!context) {
    throw new Error(
      "useTheme debe utilizarse dentro de ThemeProvider"
    );
  }

  return context;
}
