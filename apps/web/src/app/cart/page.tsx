"use client";

import Link from "next/link";
import { AlertTriangle, Clock, Minus, Plus, ShieldCheck, ShoppingBag, Trash2 } from "lucide-react";
import { evaluateDishSafety } from "@twiggy/security";
import { formatInr } from "@/lib/utils";
import { useAuth, useCart } from "@/components/providers";
import { AppShell } from "@/components/AppShell";
import { FoodImage } from "@/components/FoodImage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function CartPage() {
  const { user } = useAuth();
  const { cart, busyItems, updateQuantity, removeItem, clearCart } = useCart();

  if (!user) {
    return (
      <AppShell>
        <Card className="mx-auto max-w-md text-center">
          <CardHeader><CardTitle>Log in to view your cart</CardTitle></CardHeader>
          <CardContent><Link href="/login"><Button>Log in</Button></Link></CardContent>
        </Card>
      </AppShell>
    );
  }

  const items = cart?.items ?? [];
  const safetyBlocked = items.some(
    (item) =>
      !evaluateDishSafety(
        { diet: user.diet, allergens: user.allergens },
        {
          name: item.name,
          vegType: item.vegType,
          jainFriendly: item.jainFriendly,
          allergens: item.allergens,
        },
      ).allowed,
  );

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Shopping Cart</h1>
            <p className="mt-1 text-sm text-muted">
              {cart?.restaurant ? `Ordering from ${cart.restaurant.name} (${cart.restaurant.city})` : "No active restaurant"}
            </p>
          </div>
          {items.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={() => void clearCart()}>
              <Trash2 className="h-4 w-4" /> Clear cart
            </Button>
          ) : null}
        </div>

        {items.length === 0 ? (
          <Card className="flex flex-col items-center gap-3 p-12 text-center">
            <ShoppingBag className="h-10 w-10 text-muted" />
            <p className="text-lg font-medium">Your cart is empty</p>
            <p className="text-sm text-muted">Browse restaurants or ask Genie to curate a safe meal.</p>
            <div className="mt-2 flex gap-2">
              <Link href="/restaurants"><Button>Discover restaurants</Button></Link>
              <Link href="/genie"><Button variant="secondary">Ask Genie</Button></Link>
            </div>
          </Card>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1.5fr_0.9fr]">
            <div className="space-y-3">
              {safetyBlocked ? (
                <div className="flex items-center gap-2 rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>One or more dishes conflict with your diet/allergens. Remove them before previewing.</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-500">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>All items pass TrustShield checks for your {user.diet} profile.</span>
                </div>
              )}

              {items.map((item) => {
                const isBusy = Boolean(busyItems[item.id]);
                return (
                <Card key={item.id} className={isBusy ? "opacity-60 transition-opacity" : ""}>
                  <CardContent className="flex gap-4 p-4">
                    <Link href={`/dishes/${item.dishExternalId}`} className="shrink-0">
                      <FoodImage
                        dishName={item.name}
                        vegType={item.vegType}
                        jainFriendly={item.jainFriendly}
                        size="md"
                      />
                    </Link>
                    <div className="flex flex-1 flex-wrap items-center justify-between gap-4">
                      <div>
                        <Link href={`/dishes/${item.dishExternalId}`} className="text-base font-semibold hover:text-lime-accent">
                          {item.name}
                        </Link>
                        <p className="text-xs text-muted">
                          {formatInr(item.unitPrice)} · {item.prepMinutes} min prep
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          <Badge variant="neutral">{item.vegType}</Badge>
                          {item.jainFriendly ? <Badge variant="success">Jain</Badge> : null}
                          {item.allergens.map((a) => (
                            <Badge key={a} variant="warning">{a}</Badge>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="inline-flex items-center gap-1 rounded-sm border border-border">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void updateQuantity(item.id, item.quantity - 1)}
                            className="p-2 hover:bg-surface-hover disabled:opacity-40"
                            aria-label={`Decrease quantity of ${item.name}`}
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-[24px] text-center text-sm font-semibold">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void updateQuantity(item.id, item.quantity + 1)}
                            className="p-2 hover:bg-surface-hover disabled:opacity-40"
                            aria-label={`Increase quantity of ${item.name}`}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <span className="min-w-[72px] text-right text-base font-bold">
                          {formatInr(item.lineTotal)}
                        </span>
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
                    </div>
                  </CardContent>
                </Card>
                );
              })}
            </div>

            <Card className="h-fit">
              <CardHeader><CardTitle>Bill Summary</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex justify-between text-muted">
                  <span>Subtotal</span><span>{formatInr(cart?.charges.subtotal ?? 0)}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>Delivery fee</span><span>{formatInr(cart?.charges.deliveryFee ?? 0)}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>Platform fee</span><span>{formatInr(cart?.charges.platformFee ?? 0)}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>GST (5%)</span><span>{formatInr(cart?.charges.taxAmount ?? 0)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-3 text-lg font-bold">
                  <span>Total</span><span>{formatInr(cart?.charges.totalAmount ?? 0)}</span>
                </div>
                {cart?.eta ? (
                  <div className="flex items-center gap-2 rounded-sm bg-surface-hover p-2.5 text-xs text-muted">
                    <Clock className="h-4 w-4 text-lime-accent" />
                    ETA {cart.eta.etaMinutes} min ({cart.eta.prepMinutes}m prep + {cart.eta.travelMinutes}m travel)
                  </div>
                ) : null}
                <Link href="/preview" className="block pt-2">
                  <Button className="w-full" size="lg" disabled={safetyBlocked}>
                    Proceed to order preview
                  </Button>
                </Link>
                <Link href="/restaurants" className="block">
                  <Button variant="secondary" className="w-full">
                    Continue shopping
                  </Button>
                </Link>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </AppShell>
  );
}
