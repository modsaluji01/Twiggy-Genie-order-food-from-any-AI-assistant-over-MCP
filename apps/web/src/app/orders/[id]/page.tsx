"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowLeft, CheckCircle2, Clock, FastForward, XCircle } from "lucide-react";
import { apiRequest, subscribeOrderStream, type OrderView } from "@/lib/api";
import { ORDER_LIFECYCLE, cn, formatInr } from "@/lib/utils";
import { useAuth, useToast } from "@/components/providers";
import { AppShell } from "@/components/AppShell";
import { OrderRouteTracker } from "@/components/OrderRouteTracker";
import { useOrderCountdown } from "@/components/OrderPickupQrPanel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

function LiveEtaCountdownPill({ order }: { order: OrderView }) {
  const countdown = useOrderCountdown(order);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface/70 px-4 py-3">
      <div className="flex items-center gap-2.5 text-sm">
        <Clock className="h-4 w-4 shrink-0 text-lime-accent" />
        <div>
          <p className="font-medium text-foreground">
            {order.status === "DELIVERED"
              ? "Your order has arrived"
              : order.status === "CANCELLED"
                ? "Order cancelled"
                : "Estimated arrival"}
          </p>
          <p className="text-xs text-muted">
            {order.etaMinutes ? `Total ETA ${order.etaMinutes} min` : "Live status updates"}
            {order.deliveryDistanceKm ? ` · ${order.deliveryDistanceKm} km` : ""}
          </p>
        </div>
      </div>
      <div className="text-right">
        <p className="font-mono text-xl font-bold leading-none text-lime-accent">
          {countdown.label}
        </p>
        <p className="mt-0.5 text-[11px] text-muted">{countdown.sub}</p>
      </div>
    </div>
  );
}

export default function OrderTrackingPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const { user, token } = useAuth();
  const { pushToast } = useToast();

  const [order, setOrder] = useState<OrderView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [streamStatus, setStreamStatus] = useState<"connecting" | "live" | "disconnected">(
    "connecting",
  );
  const [streamRetryTick, setStreamRetryTick] = useState(0);

  // Live SSE order lifecycle subscription
  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();

    apiRequest<{ order: OrderView }>(`/api/orders/${encodeURIComponent(id)}`, { token })
      .then((res) => {
        setOrder(res.order);
        setLoading(false);
        void subscribeOrderStream(
          token,
          id,
          (updated) => setOrder(updated),
          controller.signal,
          (status) => setStreamStatus(status),
        );
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Order not found.");
        setStreamStatus("disconnected");
        setLoading(false);
      });

    return () => controller.abort();
  }, [token, id, streamRetryTick]);

  const handleAdvance = async () => {
    if (!token || !order) return;
    setActing(true);
    try {
      const res = await apiRequest<{ order: OrderView }>(`/api/orders/${order.id}/advance`, {
        method: "POST",
        token,
        body: {},
      });
      setOrder(res.order);
      pushToast({ tone: "success", title: `Order ${res.order.status}` });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Cannot advance",
        description: err instanceof Error ? err.message : "Transition rejected.",
      });
    } finally {
      setActing(false);
    }
  };

  const handleCancel = async () => {
    if (!token || !order) return;
    setActing(true);
    try {
      const res = await apiRequest<{ order: OrderView }>(`/api/orders/${order.id}/cancel`, {
        method: "POST",
        token,
        body: { reason: "Cancelled by user from tracking screen" },
      });
      setOrder(res.order);
      pushToast({ tone: "info", title: "Order cancelled" });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Cannot cancel",
        description: err instanceof Error ? err.message : "Cancellation not allowed.",
      });
    } finally {
      setActing(false);
    }
  };

  if (!user) {
    return (
      <AppShell>
        <Card className="mx-auto max-w-md text-center">
          <CardHeader><CardTitle>Log in to track your order</CardTitle></CardHeader>
          <CardContent><Link href="/login"><Button>Log in</Button></Link></CardContent>
        </Card>
      </AppShell>
    );
  }

  const currentIdx = order
    ? ORDER_LIFECYCLE.findIndex((step) => step.status === order.status)
    : -1;
  const isTerminal = order?.status === "DELIVERED" || order?.status === "CANCELLED";
  const canCancel = order?.status === "PLACED" || order?.status === "ACCEPTED";

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-6">
        <Link href="/orders" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> All orders
        </Link>

        {loading ? (
          <Skeleton className="h-64" />
        ) : error || !order ? (
          <Card className="border-red-500/40 bg-red-500/10 p-6 text-sm text-red-400">
            {error ?? "Order unavailable."}
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs text-muted">{order.id}</p>
                    <CardTitle className="mt-1 text-2xl">{order.restaurant.name}</CardTitle>
                    <CardDescription className="flex flex-wrap items-center gap-2">
                      <span>{order.restaurant.city}</span>
                      {!isTerminal ? (
                        <>
                          <span>·</span>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 font-medium",
                              streamStatus === "live"
                                ? "text-emerald-500"
                                : streamStatus === "disconnected"
                                  ? "text-amber-400"
                                  : "text-muted",
                            )}
                          >
                            <span
                              className={cn(
                                "h-1.5 w-1.5 rounded-full",
                                streamStatus === "live"
                                  ? "bg-emerald-500"
                                  : streamStatus === "disconnected"
                                    ? "bg-amber-400"
                                    : "bg-muted",
                              )}
                            />
                            {streamStatus === "live"
                              ? "Live updates"
                              : streamStatus === "disconnected"
                                ? "Disconnected"
                                : "Connecting..."}
                          </span>
                          {streamStatus === "disconnected" ? (
                            <button
                              type="button"
                              onClick={() => setStreamRetryTick((t) => t + 1)}
                              className="underline hover:text-foreground"
                            >
                              Reconnect
                            </button>
                          ) : null}
                        </>
                      ) : null}
                    </CardDescription>
                  </div>
                  <Badge
                    variant={
                      order.status === "CANCELLED"
                        ? "danger"
                        : order.status === "DELIVERED"
                          ? "success"
                          : "default"
                    }
                    className="px-3 py-1 text-xs"
                  >
                    {order.status}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Animated live delivery corridor synced to actual SSE status */}
                <OrderRouteTracker
                  status={order.status}
                  restaurantName={order.restaurant.name}
                  etaMinutes={order.etaMinutes}
                  distanceKm={order.deliveryDistanceKm}
                />

                {/* Customer-focused live ETA countdown (no rider/kitchen handover tools) */}
                <LiveEtaCountdownPill order={order} />

                {/* Lifecycle stepper */}
                {order.status === "CANCELLED" ? (
                  <div className="flex items-center gap-3 rounded-md border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-400">
                    <XCircle className="h-5 w-5 shrink-0" />
                    <div>
                      <p className="font-semibold">Order cancelled</p>
                      <p className="text-xs">{order.cancellationReason ?? "Cancelled"}</p>
                    </div>
                  </div>
                ) : (
                  <ol className="grid gap-3 sm:grid-cols-5" aria-label="Order lifecycle">
                    {ORDER_LIFECYCLE.map((step, idx) => {
                      const done = currentIdx >= idx;
                      const active = currentIdx === idx;
                      return (
                        <motion.li
                          key={step.status}
                          initial={{ opacity: 0.7 }}
                          animate={{ opacity: 1, scale: active ? 1.02 : 1 }}
                          className={cn(
                            "rounded-sm border p-3 text-center transition-colors",
                            active
                              ? "border-lime-accent bg-lime-soft text-lime-accent"
                              : done
                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
                                : "border-border bg-surface-hover text-muted",
                          )}
                        >
                          <CheckCircle2 className="mx-auto mb-1 h-4 w-4" />
                          <p className="text-[11px] font-semibold uppercase tracking-wide">
                            {step.label}
                          </p>
                        </motion.li>
                      );
                    })}
                  </ol>
                )}

                {order.etaMinutes ? (
                  <div className="flex items-center gap-2 text-sm text-muted">
                    <Clock className="h-4 w-4 text-lime-accent" />
                    Estimated delivery: <strong className="text-foreground">{order.etaMinutes} min</strong>
                    {order.deliveryDistanceKm ? ` (${order.deliveryDistanceKm} km)` : ""}
                  </div>
                ) : null}

                {/* Controlled simulator actions */}
                {!isTerminal ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                    <div>
                      {canCancel ? (
                        <Button variant="danger" size="sm" onClick={() => void handleCancel()} disabled={acting}>
                          <XCircle className="h-4 w-4" /> Cancel order
                        </Button>
                      ) : (
                        <p className="text-xs text-muted">
                          This order is already being prepared and can no longer be cancelled.
                        </p>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs text-muted hover:text-foreground"
                      onClick={() => void handleAdvance()}
                      disabled={acting}
                    >
                      <FastForward className="h-3.5 w-3.5" /> Advance status (simulator)
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <CardHeader><CardTitle>Items &amp; Price Breakdown</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {order.items.map((item) => (
                    <div key={item.id} className="flex justify-between gap-2">
                      <span>{item.quantity}× {item.dishName}</span>
                      <span className="font-medium">{formatInr(item.lineTotal)}</span>
                    </div>
                  ))}
                  <div className="space-y-1 border-t border-border pt-2 text-xs text-muted">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span>{formatInr(order.charges.subtotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Delivery fee</span>
                      <span>{formatInr(order.charges.deliveryFee)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Platform fee</span>
                      <span>{formatInr(order.charges.platformFee)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Taxes</span>
                      <span>{formatInr(order.charges.taxAmount)}</span>
                    </div>
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 font-bold">
                    <span>Total</span>
                    <span>{formatInr(order.charges.totalAmount)}</span>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader><CardTitle>Order Updates</CardTitle></CardHeader>
                <CardContent className="space-y-3 text-xs">
                  {order.events.map((ev) => (
                    <div key={ev.id} className="flex items-start justify-between gap-2 border-l-2 border-lime-accent pl-3">
                      <div>
                        <p className="font-semibold text-foreground">{ev.toStatus}</p>
                        <p className="text-muted">{ev.note}</p>
                      </div>
                      <span className="shrink-0 text-muted">
                        {new Date(ev.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
