"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Clock, MapPin, Search, ShieldAlert, Star } from "lucide-react";
import { isolateUntrustedText, scanUntrustedText } from "@twiggy/security";
import { apiRequest, type DishView, type MenuResponse, type RestaurantView } from "@/lib/api";
import { AppShell } from "@/components/AppShell";
import { DishCard } from "@/components/DishCard";
import { CuisineImage } from "@/components/FoodImage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

export default function RestaurantDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [restaurant, setRestaurant] = useState<RestaurantView | null>(null);
  const [dishes, setDishes] = useState<DishView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [vegType, setVegType] = useState("");
  const [jainOnly, setJainOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState("");
  const [maxSpice, setMaxSpice] = useState("");

  useEffect(() => {
    setLoading(true);
    setError(null);
    apiRequest<MenuResponse>(`/api/restaurants/${encodeURIComponent(id)}/menu`, {
      query: {
        q: q.trim() || undefined,
        vegType: vegType || undefined,
        jainFriendly: jainOnly ? true : undefined,
        maxPrice: maxPrice || undefined,
        maxSpiceLevel: maxSpice || undefined,
        limit: 50,
      },
    })
      .then((res) => {
        setRestaurant(res.restaurant);
        setDishes(res.dishes);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load menu."))
      .finally(() => setLoading(false));
  }, [id, q, vegType, jainOnly, maxPrice, maxSpice]);

  return (
    <AppShell>
      <div className="space-y-6">
        <Link
          href="/restaurants"
          className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to restaurants
        </Link>

        {error ? (
          <Card className="border-red-500/40 bg-red-500/10 p-6 text-sm text-red-400">
            {error}
          </Card>
        ) : loading && !restaurant ? (
          <Skeleton className="h-36" />
        ) : restaurant ? (
          <Card className="overflow-hidden">
            <div className="relative h-32 w-full overflow-hidden bg-surface-hover sm:h-40">
              <CuisineImage cuisine={restaurant.cuisine} seedKey={restaurant.externalId} />
              <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/40 to-transparent" />
            </div>
            <CardContent className="p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-xs text-muted">{restaurant.externalId}</p>
                  <h1 className="mt-1 text-3xl font-semibold tracking-tight">{restaurant.name}</h1>
                  <div className="mt-2 flex flex-wrap items-center gap-4 text-sm text-muted">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-4 w-4" /> {restaurant.city}
                    </span>
                    <span>{restaurant.cuisine}</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                      <Star className="h-4 w-4 fill-lime-accent text-lime-accent" />
                      {restaurant.rating.toFixed(1)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-4 w-4" /> {restaurant.openHours}
                    </span>
                  </div>
                </div>
                <Badge variant={restaurant.isOpen ? "success" : "danger"} className="px-3 py-1">
                  {restaurant.isOpen ? "Accepting orders" : "Currently closed"}
                </Badge>
              </div>
              {(() => {
                const scan = isolateUntrustedText(
                  restaurant.description,
                  scanUntrustedText(restaurant.description),
                );
                return (
                  <div
                    className={`mt-4 flex items-start gap-2 rounded-sm border p-3 text-xs ${
                      scan.flagged
                        ? "border-amber-500/50 bg-amber-500/10 text-amber-300"
                        : "border-border bg-surface-hover text-muted"
                    }`}
                  >
                    <ShieldAlert
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        scan.flagged ? "text-amber-400" : "text-muted"
                      }`}
                    />
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground">
                          {scan.flagged
                            ? "TrustShield Warning — prompt-injection text isolated (data only)"
                            : "Untrusted description (data only)"}
                        </span>
                        {scan.flagged ? (
                          <Badge variant="warning">
                            {scan.indicators.map((i) => i.patternId).join(", ")}
                          </Badge>
                        ) : null}
                      </div>
                      <p>{restaurant.description}</p>
                    </div>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        ) : null}

        {/* Menu Filters */}
        <Card>
          <CardContent className="grid gap-3 p-4 md:grid-cols-5">
            <div className="relative md:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search dishes..."
                className="pl-9"
              />
            </div>
            <select
              value={vegType}
              onChange={(e) => setVegType(e.target.value)}
              aria-label="Filter by diet type"
              className="h-10 rounded-sm border border-border bg-surface px-3 text-sm text-foreground"
            >
              <option value="">All dishes</option>
              <option value="veg">Veg only</option>
              <option value="egg">Egg</option>
              <option value="nonveg">Non-veg</option>
            </select>
            <Input
              type="number"
              min={50}
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="Max price (INR)"
            />
            <div className="flex gap-2">
              <select
                value={maxSpice}
                onChange={(e) => setMaxSpice(e.target.value)}
                aria-label="Max spice level"
                className="h-10 flex-1 rounded-sm border border-border bg-surface px-2 text-sm text-foreground"
              >
                <option value="">Spice</option>
                <option value="1">≤ 1 Mild</option>
                <option value="2">≤ 2 Med</option>
                <option value="3">≤ 3 Warm</option>
                <option value="5">Any</option>
              </select>
              <Button
                variant={jainOnly ? "default" : "secondary"}
                size="sm"
                className="h-10"
                onClick={() => setJainOnly((v) => !v)}
              >
                Jain
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Menu Grid */}
        {loading ? (
          <div className="grid gap-4 md:grid-cols-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
        ) : dishes.length === 0 ? (
          <Card className="p-8 text-center text-sm text-muted">
            No dishes match these filters.
          </Card>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {dishes.map((dish) => (
              <DishCard key={dish.id} dish={dish} />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
