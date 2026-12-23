"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Package,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";
import { apiRequest, type OrderView } from "@/lib/api";
import { formatInr } from "@/lib/utils";
import { useAuth, useCart } from "@/components/providers";
import { AppShell } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardPage() {
  const { user, token, loading } = useAuth();
  const { cart } = useCart();
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  useEffect(() => {
    if (!token) return;
    setOrdersLoading(true);
    apiRequest<{ orders: OrderView[] }>("/api/orders?limit=5", { token })
      .then((res) => setOrders(res.orders))
      .catch(() => {})
      .finally(() => setOrdersLoading(false));
  }, [token]);

  if (loading) {
    return (
      <AppShell>
        <div className="space-y-4">
          <Skeleton className="h-10 w-64" />
          <div className="grid gap-4 md:grid-cols-3">
            <Skeleton className="h-36" />
            <Skeleton className="h-36" />
            <Skeleton className="h-36" />
          </div>
        </div>
      </AppShell>
    );
  }

  if (!user) {
    return (
      <AppShell>
        <Card className="mx-auto max-w-lg text-center">
          <CardHeader>
            <CardTitle className="text-xl">Sign in to view your dashboard</CardTitle>
            <CardDescription>
              Track your live cart, dietary policies, conversations, and orders.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center gap-3">
            <Link href="/login"><Button>Log in</Button></Link>
            <Link href="/signup"><Button variant="secondary">Sign up</Button></Link>
          </CardContent>
        </Card>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-lime-accent">
              User Dashboard
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">
              Welcome back, {user.name}
            </h1>
            <p className="mt-1 text-sm text-muted">
              {user.city} · {user.diet} profile · Budget {formatInr(user.budget)}
            </p>
          </div>
          <div className="flex gap-2">
            <Link href="/genie">
              <Button>
                <Sparkles className="h-4 w-4" />
                Chat with Genie
              </Button>
            </Link>
            <Link href="/restaurants">
              <Button variant="secondary">
                <UtensilsCrossed className="h-4 w-4" />
                Discover
              </Button>
            </Link>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm text-muted">
                <ShieldCheck className="h-4 w-4 text-lime-accent" />
                TrustShield Profile
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="success">{user.diet}</Badge>
                <Badge variant="neutral">{user.city}</Badge>
                <Badge variant="default">Max {formatInr(user.budget)}</Badge>
              </div>
              <p className="text-xs text-muted">
                Allergens:{" "}
                {user.allergens.length > 0 ? user.allergens.join(", ") : "None declared"}
              </p>
              <Link href="/profile" className="inline-flex items-center gap-1 text-xs font-medium text-lime-accent hover:underline">
                Edit preferences <ArrowRight className="h-3 w-3" />
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm text-muted">
                <ShoppingBag className="h-4 w-4 text-lime-accent" />
                Active Cart
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="text-2xl font-bold">
                {formatInr(cart?.charges.totalAmount ?? 0)}
              </p>
              <p className="text-xs text-muted">
                {cart?.items.length ?? 0} item(s)
                {cart?.restaurant ? ` from ${cart.restaurant.name}` : ""}
              </p>
              <Link href="/cart" className="inline-flex items-center gap-1 text-xs font-medium text-lime-accent hover:underline">
                Open cart <ArrowRight className="h-3 w-3" />
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm text-muted">
                <Package className="h-4 w-4 text-lime-accent" />
                Recent Orders
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="text-2xl font-bold">{orders.length}</p>
              <p className="text-xs text-muted">
                Latest:{" "}
                {orders[0] ? `${orders[0].restaurant.name} (${orders[0].status})` : "No orders yet"}
              </p>
              <Link href="/orders" className="inline-flex items-center gap-1 text-xs font-medium text-lime-accent hover:underline">
                Track orders <ArrowRight className="h-3 w-3" />
              </Link>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Order History</CardTitle>
            <CardDescription>Live orders scoped strictly to your account</CardDescription>
          </CardHeader>
          <CardContent>
            {ordersLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-12" />
                <Skeleton className="h-12" />
              </div>
            ) : orders.length === 0 ? (
              <p className="text-sm text-muted">
                You haven&apos;t placed any orders yet. Try discovering restaurants in {user.city}.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {orders.map((order) => (
                  <Link
                    key={order.id}
                    href={`/orders/${order.id}`}
                    className="flex items-center justify-between gap-4 py-3 hover:opacity-80"
                  >
                    <div>
                      <p className="text-sm font-semibold">{order.restaurant.name}</p>
                      <p className="text-xs text-muted">
                        {order.items.length} item(s) · {new Date(order.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge variant={order.status === "CANCELLED" ? "danger" : "default"}>
                        {order.status}
                      </Badge>
                      <span className="text-sm font-semibold">
                        {formatInr(order.charges.totalAmount)}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
