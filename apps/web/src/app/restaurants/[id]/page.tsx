"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Clock, Loader2, MapPin, Search, ShieldAlert, Star, X } from "lucide-react";
import { isolateUntrustedText, scanUntrustedText } from "@twiggy/security";
import { apiRequest, type DishView, type MenuResponse, type RestaurantView } from "@/lib/api";
import { AppShell } from "@/components/AppShell";
import { DishCard } from "@/components/DishCard";
import { CuisineImage } from "@/components/FoodImage";
import { useAuth } from "@/components/providers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

export default function RestaurantDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const { user } = useAuth();

  const [restaurant, setRestaurant] = useState<RestaurantView | null>(null);
  const [dishes, setDishes] = useState<DishView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [vegType, setVegType] = useState("");
  const [jainOnly, setJainOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState("");
  const [debouncedMaxPrice, setDebouncedMaxPrice] = useState("");
  const [maxSpice, setMaxSpice] = useState("");
  const [fetching, setFetching] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q);
      setDebouncedMaxPrice(maxPrice);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q, maxPrice]);

  useEffect(() => {
    let cancelled = false;
    if (!hasLoaded) setLoading(true);
    setFetching(true);
    setError(null);
    apiRequest<MenuResponse>(`/api/restaurants/${encodeURIComponent(id)}/menu`, {
      query: {
        q: debouncedQ.trim() || undefined,
        vegType: vegType || undefined,
        jainFriendly: jainOnly ? true : undefined,
        maxPrice: debouncedMaxPrice || undefined,
        maxSpiceLevel: maxSpice || undefined,
        limit: 50,
      },
    })
      .then((res) => {
        if (cancelled) return;
        setRestaurant(res.restaurant);
        setDishes(res.dishes);
        setHasLoaded(true);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load menu.");
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setFetching(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id, debouncedQ, vegType, jainOnly, debouncedMaxPrice, maxSpice]);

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
              {user && user.city.trim().toLowerCase() !== restaurant.city.trim().toLowerCase() ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-amber-500/50 bg-amber-500/10 p-3 text-xs text-amber-300">
                  <div className="flex items-start gap-2">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <span>
                      <strong>Delivery city mismatch:</strong> Your profile city is{" "}
                      <strong>{user.city}</strong>, while {restaurant.name} is in{" "}
                      <strong>{restaurant.city}</strong>. Orders are locked to your profile city
                      and cannot cross cities.
                    </span>
                  </div>
                  <Link href="/profile">
                    <Button size="sm" variant="secondary">
                      Update city in Profile
                    </Button>
                  </Link>
                </div>
              ) : null}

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
                className="pl-9 pr-9"
              />
              {q ? (
                <button
                  type="button"
                  onClick={() => {
                    setQ("");
                    setDebouncedQ("");
                  }}
                  aria-label="Clear dish search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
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
        <div className="min-h-[280px]">
          {fetching && hasLoaded ? (
            <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-lime-accent/35 bg-lime-soft px-3 py-1 text-xs font-medium text-lime-accent">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Updating menu...
            </div>
          ) : null}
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
            <div
              className={`grid gap-5 transition-opacity duration-150 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 ${
                fetching ? "opacity-65" : "opacity-100"
              }`}
            >
              {dishes.map((dish) => (
                <DishCard key={dish.id} dish={dish} />
              ))}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
