"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock, ShieldCheck } from "lucide-react";
import { apiRequest, type OrderPreviewView, type OrderView } from "@/lib/api";
import { formatInr } from "@/lib/utils";
import { useAuth, useCart, useToast } from "@/components/providers";
import { useOrderEffects } from "@/components/OrderEffectsProvider";
import { AppShell } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function PreviewOrderPage() {
  const router = useRouter();
  const { user, token } = useAuth();
  const { refreshCart } = useCart();
  const { pushToast } = useToast();
  const { celebrateOrder } = useOrderEffects();

  const [preview, setPreview] = useState<OrderPreviewView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [placing, setPlacing] = useState(false);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    apiRequest<{ preview: OrderPreviewView }>("/api/orders/preview", {
      method: "POST",
      token,
      body: {},
    })
      .then((res) => setPreview(res.preview))
      .catch((err) => setError(err instanceof Error ? err.message : "Could not generate preview."))
      .finally(() => setLoading(false));
  }, [token]);

  const handleConfirm = async () => {
    if (!token || !preview) return;
    setPlacing(true);
    try {
      const res = await apiRequest<{ order: OrderView }>("/api/orders/confirm", {
        method: "POST",
        token,
        body: {
          confirmationId: preview.confirmationId,
          highValueConfirmed: preview.requiresHighValueApproval ? highValueChecked : false,
        },
      });
      await refreshCart();
      celebrateOrder(res.order);
      pushToast({ tone: "success", title: "Order placed!", description: `Tracking ${res.order.restaurant.name}` });
      router.push(`/orders/${res.order.id}`);
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Order blocked",
        description: err instanceof Error ? err.message : "Confirmation failed.",
      });
    } finally {
      setPlacing(false);
    }
  };

  if (!user) {
    return (
      <AppShell>
        <Card className="mx-auto max-w-md text-center">
          <CardHeader><CardTitle>Log in to preview your order</CardTitle></CardHeader>
          <CardContent><Link href="/login"><Button>Log in</Button></Link></CardContent>
        </Card>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-lime-accent">
            Confirmation Handshake
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Order Preview</h1>
        </div>

        {loading ? (
          <Skeleton className="h-64" />
        ) : error ? (
          <Card className="border-red-500/40 bg-red-500/10 p-6 text-sm text-red-400">
            <p>{error}</p>
            <Link href="/cart" className="mt-4 inline-block">
              <Button variant="secondary" size="sm">Return to cart</Button>
            </Link>
          </Card>
        ) : preview ? (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-xl">{preview.restaurant.name}</CardTitle>
                  <CardDescription>{preview.restaurant.city}</CardDescription>
                </div>
                <Badge variant="success">
                  <ShieldCheck className="h-3.5 w-3.5" /> Verified preview
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="divide-y divide-border rounded-sm border border-border">
                {preview.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between px-4 py-3 text-sm">
                    <div>
                      <p className="font-medium">{item.name}</p>
                      <p className="text-xs text-muted">Qty {item.quantity} × {formatInr(item.unitPrice)}</p>
                    </div>
                    <span className="font-semibold">{formatInr(item.lineTotal)}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between text-muted">
                  <span>Subtotal</span><span>{formatInr(preview.charges.subtotal)}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>Delivery fee</span><span>{formatInr(preview.charges.deliveryFee)}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>Platform fee</span><span>{formatInr(preview.charges.platformFee)}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>GST (5%)</span><span>{formatInr(preview.charges.taxAmount)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-2 text-lg font-bold">
                  <span>Final Total</span><span>{formatInr(preview.charges.totalAmount)}</span>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex items-center gap-2 rounded-sm bg-surface-hover p-3 text-xs">
                  <Clock className="h-4 w-4 text-lime-accent" />
                  <span>ETA {preview.eta.etaMinutes} min ({preview.eta.distanceKm} km)</span>
                </div>
                <div className="flex items-center gap-2 rounded-sm bg-surface-hover p-3 text-xs">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  <span>Diet ({user.diet}) & allergens passed</span>
                </div>
              </div>

              {preview.requiresHighValueApproval ? (
                <label className="flex items-start gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-300">
                  <input
                    type="checkbox"
                    checked={highValueChecked}
                    onChange={(e) => setHighValueChecked(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-lime-accent"
                  />
                  <span>
                    <strong className="flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4" />
                      High-value order approval required (&gt; {formatInr(preview.highValueThresholdInr)})
                    </strong>
                    <span className="mt-1 block text-xs">
                      I explicitly confirm placing this {formatInr(preview.charges.totalAmount)} order.
                    </span>
                  </span>
                </label>
              ) : null}

              <p className="text-[11px] text-muted">
                Confirmation expires at {new Date(preview.expiresAt).toLocaleTimeString()}. Single-use & tamper-evident.
              </p>

              <div className="flex gap-3">
                <Link href="/cart" className="flex-1">
                  <Button variant="secondary" className="w-full">Back to cart</Button>
                </Link>
                <Button
                  className="flex-1"
                  size="lg"
                  disabled={placing || (preview.requiresHighValueApproval && !highValueChecked)}
                  onClick={() => void handleConfirm()}
                >
                  {placing ? "Placing order..." : `Confirm & place ${formatInr(preview.charges.totalAmount)}`}
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </AppShell>
  );
}
