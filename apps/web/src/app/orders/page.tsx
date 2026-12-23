"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Package } from "lucide-react";
import { apiRequest, type OrderView } from "@/lib/api";
import { formatInr } from "@/lib/utils";
import { useAuth } from "@/components/providers";
import { AppShell } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function OrdersListPage() {
  const { user, token } = useAuth();
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    apiRequest<{ orders: OrderView[] }>("/api/orders?limit=25", { token })
      .then((res) => setOrders(res.orders))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [token]);

  if (!user) {
    return (
      <AppShell>
        <Card className="mx-auto max-w-md text-center">
          <CardHeader><CardTitle>Log in to view your orders</CardTitle></CardHeader>
          <CardContent><Link href="/login"><Button>Log in</Button></Link></CardContent>
        </Card>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-lime-accent">Orders</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Order Tracking</h1>
        </div>

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : orders.length === 0 ? (
          <Card className="flex flex-col items-center gap-3 p-12 text-center">
            <Package className="h-10 w-10 text-muted" />
            <p className="text-base font-medium">No orders yet</p>
            <Link href="/restaurants"><Button>Discover restaurants</Button></Link>
          </Card>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => (
              <Link key={order.id} href={`/orders/${order.id}`} className="block">
                <Card className="transition-colors hover:border-lime-accent/50">
                  <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
                    <div>
                      <p className="text-base font-semibold">{order.restaurant.name}</p>
                      <p className="text-xs text-muted">
                        {order.items.length} item(s) · {new Date(order.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge
                        variant={
                          order.status === "CANCELLED"
                            ? "danger"
                            : order.status === "DELIVERED"
                              ? "success"
                              : "default"
                        }
                      >
                        {order.status}
                      </Badge>
                      <span className="text-base font-bold">
                        {formatInr(order.charges.totalAmount)}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
