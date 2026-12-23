"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import {
  ApiError,
  apiRequest,
  registerTokenRefresher,
  type AuthResponse,
  type CartView,
  type PublicUserProfile,
} from "@/lib/api";
import { OrderEffectsProvider } from "./OrderEffectsProvider";
import { SiteExperienceOverlays } from "./SiteExperienceOverlays";

/* -------------------------------------------------------------------------- */
/* Theme Provider (Dark charcoal/navy default + Light mode toggle)            */
/* -------------------------------------------------------------------------- */

type Theme = "dark" | "light";

const ThemeContext = createContext<{
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}>({
  theme: "dark",
  toggleTheme: () => {},
  setTheme: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("dark");

  useEffect(() => {
    const saved = window.localStorage.getItem("twiggy_theme");
    const next: Theme = saved === "light" ? "light" : "dark";
    setThemeState(next);
    document.documentElement.classList.toggle("dark", next === "dark");
  }, []);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    window.localStorage.setItem("twiggy_theme", next);
    document.documentElement.classList.toggle("dark", next === "dark");
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [theme, setTheme]);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

/* -------------------------------------------------------------------------- */
/* Toast Provider                                                             */
/* -------------------------------------------------------------------------- */

type ToastTone = "success" | "error" | "info";
interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

const ToastContext = createContext<{
  pushToast: (toast: Omit<ToastItem, "id">) => void;
}>({ pushToast: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, "id">) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      window.setTimeout(() => dismiss(id), 4500);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
        aria-live="polite"
        role="region"
        aria-label="Notifications"
      >
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              className="pointer-events-auto flex items-start gap-3 rounded-md border border-border bg-surface p-3.5 shadow-xl"
            >
              {t.tone === "success" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-lime-accent" />
              ) : t.tone === "error" ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
              ) : (
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">{t.title}</p>
                {t.description ? (
                  <p className="mt-0.5 text-xs text-muted">{t.description}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="rounded p-0.5 text-muted hover:text-foreground"
                aria-label="Dismiss notification"
              >
                <X className="h-4 w-4" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

/* -------------------------------------------------------------------------- */
/* Auth Provider                                                              */
/* -------------------------------------------------------------------------- */

const ACCESS_KEY = "twiggy_access_token";
const LEGACY_REFRESH_KEY = "twiggy_refresh_token";

interface AuthContextValue {
  user: PublicUserProfile | null;
  token: string | null;
  loading: boolean;
  setSession: (res: AuthResponse) => void;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  token: null,
  loading: true,
  setSession: () => {},
  refreshProfile: async () => {},
  logout: async () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<PublicUserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const clearSession = useCallback(() => {
    window.localStorage.removeItem(ACCESS_KEY);
    window.localStorage.removeItem(LEGACY_REFRESH_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const setSession = useCallback((res: AuthResponse) => {
    // Only store short-lived access token client-side; refresh token stays in HttpOnly cookie
    window.localStorage.setItem(ACCESS_KEY, res.accessToken);
    window.localStorage.removeItem(LEGACY_REFRESH_KEY);
    setToken(res.accessToken);
    setUser(res.user);
  }, []);

  const rotateViaCookie = useCallback(async (): Promise<string | null> => {
    try {
      const rotated = await apiRequest<AuthResponse>("/api/auth/refresh", {
        method: "POST",
        body: {},
        _retried: true,
      });
      setSession(rotated);
      return rotated.accessToken;
    } catch {
      clearSession();
      return null;
    }
  }, [clearSession, setSession]);

  useEffect(() => {
    registerTokenRefresher(rotateViaCookie);
    return () => registerTokenRefresher(null);
  }, [rotateViaCookie]);

  const refreshProfile = useCallback(async () => {
    window.localStorage.removeItem(LEGACY_REFRESH_KEY);
    const activeToken = window.localStorage.getItem(ACCESS_KEY);
    if (!activeToken) {
      setLoading(false);
      return;
    }
    try {
      const me = await apiRequest<{ user: PublicUserProfile }>("/api/auth/me", {
        token: activeToken,
      });
      setToken(window.localStorage.getItem(ACCESS_KEY) ?? activeToken);
      setUser(me.user);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await rotateViaCookie();
      }
    } finally {
      setLoading(false);
    }
  }, [rotateViaCookie]);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const logout = useCallback(async () => {
    const activeToken = window.localStorage.getItem(ACCESS_KEY);
    try {
      await apiRequest("/api/auth/logout", {
        method: "POST",
        token: activeToken,
        body: {},
      });
    } catch {
      // Clear local session regardless of network error
    }
    clearSession();
  }, [clearSession]);

  return (
    <AuthContext.Provider value={{ user, token, loading, setSession, refreshProfile, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

/* -------------------------------------------------------------------------- */
/* Live Cart Provider                                                         */
/* -------------------------------------------------------------------------- */

interface CartContextValue {
  cart: CartView | null;
  loading: boolean;
  busyItems: Record<string, boolean>;
  addingDishId: string | null;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  refreshCart: () => Promise<void>;
  addDish: (dishId: string, quantity?: number) => Promise<boolean>;
  updateQuantity: (itemId: string, quantity: number) => Promise<void>;
  removeItem: (itemId: string) => Promise<void>;
  clearCart: () => Promise<void>;
}

const CartContext = createContext<CartContextValue>({
  cart: null,
  loading: false,
  busyItems: {},
  addingDishId: null,
  drawerOpen: false,
  setDrawerOpen: () => {},
  refreshCart: async () => {},
  addDish: async () => false,
  updateQuantity: async () => {},
  removeItem: async () => {},
  clearCart: async () => {},
});

export function useCart() {
  return useContext(CartContext);
}

function CartProvider({ children }: { children: React.ReactNode }) {
  const { token } = useAuth();
  const { pushToast } = useToast();
  const [cart, setCart] = useState<CartView | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyItems, setBusyItems] = useState<Record<string, boolean>>({});
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const refreshCart = useCallback(async () => {
    if (!token) {
      setCart(null);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ cart: CartView }>("/api/cart", { token });
      setCart(res.cart);
    } catch {
      // Leave previous cart state on transient failure
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void refreshCart();
  }, [refreshCart]);

  const addDish = useCallback(
    async (dishId: string, quantity = 1): Promise<boolean> => {
      if (!token) {
        pushToast({
          tone: "error",
          title: "Sign in required",
          description: "Please log in to add dishes to your cart.",
        });
        return false;
      }
      if (addingDishId) return false;
      setAddingDishId(dishId);
      try {
        const res = await apiRequest<{ cart: CartView }>("/api/cart/items", {
          method: "POST",
          token,
          body: { dishId, quantity },
        });
        setCart(res.cart);
        pushToast({ tone: "success", title: "Added to cart" });
        return true;
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Could not add dish.";
        const code = error instanceof ApiError ? error.code : "ERROR";
        pushToast({
          tone: "error",
          title:
            code === "DIET_VIOLATION"
              ? "Blocked by diet policy"
              : code === "ALLERGEN_VIOLATION"
                ? "Allergen protection triggered"
                : code === "BUDGET_EXCEEDED"
                  ? "Budget limit exceeded"
                  : "Could not add dish",
          description: msg,
        });
        return false;
      } finally {
        setAddingDishId(null);
      }
    },
    [token, pushToast, addingDishId],
  );

  const updateQuantity = useCallback(
    async (itemId: string, quantity: number) => {
      if (!token || busyItems[itemId]) return;
      setBusyItems((prev) => ({ ...prev, [itemId]: true }));
      try {
        const res = await apiRequest<{ cart: CartView }>(`/api/cart/items/${encodeURIComponent(itemId)}`, {
          method: "PATCH",
          token,
          body: { quantity },
        });
        setCart(res.cart);
      } catch (error) {
        pushToast({
          tone: "error",
          title: "Update blocked",
          description: error instanceof Error ? error.message : "Unable to update quantity.",
        });
      } finally {
        setBusyItems((prev) => ({ ...prev, [itemId]: false }));
      }
    },
    [token, pushToast, busyItems],
  );

  const removeItem = useCallback(
    async (itemId: string) => {
      if (!token || busyItems[itemId]) return;
      setBusyItems((prev) => ({ ...prev, [itemId]: true }));
      try {
        const res = await apiRequest<{ cart: CartView }>(`/api/cart/items/${encodeURIComponent(itemId)}`, {
          method: "DELETE",
          token,
        });
        setCart(res.cart);
        pushToast({ tone: "info", title: "Removed item" });
      } catch (error) {
        pushToast({
          tone: "error",
          title: "Remove failed",
          description: error instanceof Error ? error.message : "Unable to remove item.",
        });
      } finally {
        setBusyItems((prev) => ({ ...prev, [itemId]: false }));
      }
    },
    [token, pushToast, busyItems],
  );

  const clearCart = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiRequest<{ cart: CartView }>("/api/cart", {
        method: "DELETE",
        token,
      });
      setCart(res.cart);
      pushToast({ tone: "info", title: "Cart cleared" });
    } catch (error) {
      pushToast({
        tone: "error",
        title: "Clear failed",
        description: error instanceof Error ? error.message : "Unable to clear cart.",
      });
    } finally {
      setLoading(false);
    }
  }, [token, pushToast]);

  return (
    <CartContext.Provider
      value={{
        cart,
        loading,
        busyItems,
        addingDishId,
        drawerOpen,
        setDrawerOpen,
        refreshCart,
        addDish,
        updateQuantity,
        removeItem,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <CartProvider>
            <OrderEffectsProvider>
              <SiteExperienceOverlays />
              {children}
            </OrderEffectsProvider>
          </CartProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
