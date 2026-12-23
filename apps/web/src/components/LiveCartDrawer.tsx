"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import { evaluateDishSafety } from "@twiggy/security";
import { formatInr } from "@/lib/utils";
import { useAuth, useCart } from "./providers";
import { FoodImage } from "./FoodImage";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

export function LiveCartDrawer() {
  const { user } = useAuth();
  const { cart, busyItems, drawerOpen, setDrawerOpen, updateQuantity, removeItem } = useCart();

  const items = cart?.items ?? [];

  const safetyResults = items.map((item) => {
    if (!user) return { id: item.id, allowed: true, reason: null as string | null };
    const decision = evaluateDishSafety(
      { diet: user.diet, allergens: user.allergens },
      {
        name: item.name,
        vegType: item.vegType,
        jainFriendly: item.jainFriendly,
        allergens: item.allergens,
      },
    );
    return { id: item.id, allowed: decision.allowed, reason: decision.reason };
  });

  const hasSafetyIssue = safetyResults.some((r) => !r.allowed);

  return (
    <AnimatePresence>
      {drawerOpen ? (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Live shopping cart"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 360, damping: 36 }}
            className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-border bg-navy shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="h-5 w-5 text-lime-accent" />
                <div>
                  <h2 className="text-base font-semibold">Live Cart</h2>
                  <p className="text-xs text-muted">
                    {cart?.restaurant ? cart.restaurant.name : "No restaurant selected"}
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close cart"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {!user ? (
                <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
                  <ShoppingBag className="h-10 w-10 text-muted" />
                  <p className="text-sm text-muted">
                    Log in to start adding dishes and verifying dietary safety.
                  </p>
                  <Link href="/login" onClick={() => setDrawerOpen(false)}>
                    <Button>Log in</Button>
                  </Link>
                </div>
              ) : items.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                  <ShoppingBag className="h-10 w-10 text-muted" />
                  <p className="text-sm font-medium">Your cart is empty</p>
                  <p className="text-xs text-muted">
                    Explore restaurants or ask Genie for safe recommendations.
                  </p>
                  <Link href="/restaurants" onClick={() => setDrawerOpen(false)}>
                    <Button variant="secondary" size="sm">
                      Browse restaurants
                    </Button>
                  </Link>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {/* TrustShield summary banner */}
                  {hasSafetyIssue ? (
                    <div className="flex items-start gap-2 rounded-sm border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        One or more items violate your current diet/allergen profile. Remove them before checkout.
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 rounded-sm border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-500">
                      <ShieldCheck className="h-4 w-4 shrink-0" />
                      <span>Diet & allergen verified for {user.diet} profile</span>
                    </div>
                  )}

                  {items.map((item) => {
                    const safety = safetyResults.find((r) => r.id === item.id);
                    const isBusy = Boolean(busyItems[item.id]);
                    return (
                      <div
                        key={item.id}
                        className={`flex gap-3 rounded-md border border-border bg-surface p-3 transition-opacity ${isBusy ? "opacity-60" : ""}`}
                      >
                        <Link
                          href={`/dishes/${item.dishExternalId}`}
                          onClick={() => setDrawerOpen(false)}
                          className="shrink-0"
                        >
                          <FoodImage
                            dishName={item.name}
                            vegType={item.vegType}
                            jainFriendly={item.jainFriendly}
                            size="sm"
                          />
                        </Link>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <Link
                              href={`/dishes/${item.dishExternalId}`}
                              onClick={() => setDrawerOpen(false)}
                              className="truncate text-sm font-semibold hover:text-lime-accent"
                            >
                              {item.name}
                            </Link>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void removeItem(item.id)}
                              className="text-muted hover:text-danger disabled:opacity-40"
                              aria-label={`Remove ${item.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <p className="mt-0.5 text-xs text-muted">
                            {formatInr(item.unitPrice)} each
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {item.jainFriendly ? (
                              <Badge variant="success">Jain</Badge>
                            ) : null}
                            {item.allergens.length > 0 ? (
                              <Badge variant="warning">
                                {item.allergens.join(", ")}
                              </Badge>
                            ) : null}
                            {!safety?.allowed ? (
                              <Badge variant="danger">Blocked</Badge>
                            ) : null}
                          </div>
                          <div className="mt-2.5 flex items-center justify-between">
                            <div className="inline-flex items-center gap-1 rounded-sm border border-border">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void updateQuantity(item.id, item.quantity - 1)}
                                className="p-1.5 text-muted hover:text-foreground disabled:opacity-40"
                                aria-label={`Decrease quantity of ${item.name}`}
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="min-w-[20px] text-center text-xs font-semibold">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void updateQuantity(item.id, item.quantity + 1)}
                                className="p-1.5 text-muted hover:text-foreground disabled:opacity-40"
                                aria-label={`Increase quantity of ${item.name}`}
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                            <span className="text-sm font-semibold">
                              {formatInr(item.lineTotal)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {user && cart && items.length > 0 ? (
              <div className="border-t border-border bg-surface p-5">
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between text-muted">
                    <span>Subtotal</span>
                    <span>{formatInr(cart.charges.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <span>Delivery & platform</span>
                    <span>{formatInr(cart.charges.deliveryFee + cart.charges.platformFee)}</span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <span>GST (5%)</span>
                    <span>{formatInr(cart.charges.taxAmount)}</span>
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 text-base font-bold">
                    <span>Total</span>
                    <span>{formatInr(cart.charges.totalAmount)}</span>
                  </div>
                </div>
                {cart.eta ? (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
                    <Clock className="h-3.5 w-3.5 text-lime-accent" />
                    Estimated delivery: {cart.eta.etaMinutes} min ({cart.eta.distanceKm} km)
                  </p>
                ) : null}
                <div className="mt-4 flex gap-2">
                  <Link href="/cart" className="flex-1" onClick={() => setDrawerOpen(false)}>
                    <Button variant="secondary" className="w-full">
                      View cart
                    </Button>
                  </Link>
                  <Link href="/preview" className="flex-1" onClick={() => setDrawerOpen(false)}>
                    <Button className="w-full" disabled={hasSafetyIssue}>
                      Preview order
                    </Button>
                  </Link>
                </div>
              </div>
            ) : null}
          </motion.aside>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
