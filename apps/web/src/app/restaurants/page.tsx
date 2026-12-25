"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Clock, Loader2, MapPin, Search, ShieldAlert, Star, X } from "lucide-react";
import {
  apiRequest,
  type DishView,
  type RestaurantListResponse,
  type RestaurantView,
} from "@/lib/api";
import type { PaginationMeta } from "@twiggy/shared";
import { isolateUntrustedText, scanUntrustedText } from "@twiggy/security";
import { SUPPORTED_ALLERGENS, SUPPORTED_CITIES } from "@/lib/utils";
import { AppShell } from "@/components/AppShell";
import { DishCard } from "@/components/DishCard";
import { CuisineImage } from "@/components/FoodImage";
import { useAuth } from "@/components/providers";
import { TiltCard } from "@/components/TiltCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

const CUISINES = [
  "South Indian",
  "North Indian",
  "Chinese",
  "Biryani",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
];

function ExploreFoodContent() {
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const [tab, setTab] = useState<"restaurants" | "dishes">(
    searchParams.get("tab") === "dishes" || searchParams.get("minProtein") || searchParams.get("maxCalories")
      ? "dishes"
      : "restaurants",
  );

  // Shared search/filters
  const [q, setQ] = useState(searchParams.get("q") ?? "");
  const [city, setCity] = useState(searchParams.get("city") ?? "");
  const [cityInitializedForUser, setCityInitializedForUser] = useState(
    Boolean(searchParams.get("city")),
  );

  useEffect(() => {
    if (user && !cityInitializedForUser) {
      setCity(user.city);
      setCityInitializedForUser(true);
    }
  }, [user, cityInitializedForUser]);
  const [cuisine, setCuisine] = useState(searchParams.get("cuisine") ?? "");
  const [minRating, setMinRating] = useState(searchParams.get("minRating") ?? "");
  const [openOnly, setOpenOnly] = useState(searchParams.get("isOpen") === "true");

  // Dish & Nutrition filters
  const [vegType, setVegType] = useState(searchParams.get("vegType") ?? "");
  const [jainOnly, setJainOnly] = useState(searchParams.get("jainFriendly") === "true");
  const [maxPrice, setMaxPrice] = useState(searchParams.get("maxPrice") ?? "");
  const [maxSpice, setMaxSpice] = useState(searchParams.get("maxSpiceLevel") ?? "");
  const [minProtein, setMinProtein] = useState(searchParams.get("minProtein") ?? "");
  const [maxCalories, setMaxCalories] = useState(searchParams.get("maxCalories") ?? "");
  const [excludeAllergens, setExcludeAllergens] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState("rating");

  const [page, setPage] = useState(1);
  const [debouncedQ, setDebouncedQ] = useState(searchParams.get("q") ?? "");
  const [debouncedMaxPrice, setDebouncedMaxPrice] = useState(searchParams.get("maxPrice") ?? "");
  const [debouncedMinProtein, setDebouncedMinProtein] = useState(searchParams.get("minProtein") ?? "");
  const [debouncedMaxCalories, setDebouncedMaxCalories] = useState(searchParams.get("maxCalories") ?? "");
  const [restaurants, setRestaurants] = useState<RestaurantView[]>([]);
  const [dishes, setDishes] = useState<DishView[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q);
      setDebouncedMaxPrice(maxPrice);
      setDebouncedMinProtein(minProtein);
      setDebouncedMaxCalories(maxCalories);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q, maxPrice, minProtein, maxCalories]);

  useEffect(() => {
    let cancelled = false;
    if (!hasLoaded) setLoading(true);
    setFetching(true);
    setError(null);

    if (tab === "restaurants") {
      apiRequest<RestaurantListResponse>("/api/restaurants", {
        query: {
          q: debouncedQ.trim() || undefined,
          city: city || undefined,
          cuisine: cuisine || undefined,
          minRating: minRating || undefined,
          isOpen: openOnly ? true : undefined,
          page,
          limit: 12,
        },
      })
        .then((res) => {
          if (cancelled) return;
          setRestaurants(res.restaurants);
          setTotalPages(res.pagination.totalPages || 1);
          setTotal(res.pagination.total);
          setHasLoaded(true);
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load restaurants.");
        })
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
            setFetching(false);
          }
        });
    } else {
      apiRequest<{ dishes: DishView[]; pagination: PaginationMeta }>("/api/dishes", {
        query: {
          q: debouncedQ.trim() || undefined,
          vegType: vegType || undefined,
          jainFriendly: jainOnly ? true : undefined,
          maxPrice: debouncedMaxPrice || undefined,
          maxSpiceLevel: maxSpice || undefined,
          minProtein: debouncedMinProtein || undefined,
          maxCalories: debouncedMaxCalories || undefined,
          excludeAllergens: excludeAllergens.length > 0 ? excludeAllergens.join(",") : undefined,
          sortBy,
          page,
          limit: 12,
        },
      })
        .then((res) => {
          if (cancelled) return;
          setDishes(res.dishes);
          setTotalPages(res.pagination.totalPages || 1);
          setTotal(res.pagination.total);
          setHasLoaded(true);
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load dishes.");
        })
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
            setFetching(false);
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [
    tab,
    debouncedQ,
    city,
    cuisine,
    minRating,
    openOnly,
    vegType,
    jainOnly,
    debouncedMaxPrice,
    maxSpice,
    debouncedMinProtein,
    debouncedMaxCalories,
    excludeAllergens,
    sortBy,
    page,
  ]);

  const toggleAllergen = (value: string) => {
    setPage(1);
    setExcludeAllergens((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-lime-accent">
              Explore Food
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">
              {tab === "restaurants" ? "Restaurants" : "Dishes & Nutrition"}
            </h1>
            <p className="mt-1 text-sm text-muted">
              Showing {tab === "restaurants" ? restaurants.length : dishes.length} of {total}{" "}
              verified catalog {tab === "restaurants" ? "restaurants" : "dishes"}.
              {tab === "dishes" ? " Protein & calorie values are recipe-based estimates." : ""}
            </p>
            {user ? (
              <p className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 text-xs text-lime-accent">
                <MapPin className="h-3.5 w-3.5" />
                Orders locked to your profile city: <strong>{user.city}</strong>
                <Link href="/profile" className="ml-1 underline opacity-80 hover:opacity-100">
                  Change city
                </Link>
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant={tab === "restaurants" ? "default" : "secondary"}
              size="sm"
              onClick={() => {
                setTab("restaurants");
                setPage(1);
              }}
            >
              Restaurants (120)
            </Button>
            <Button
              variant={tab === "dishes" ? "default" : "secondary"}
              size="sm"
              onClick={() => {
                setTab("dishes");
                setPage(1);
              }}
            >
              Dishes &amp; Nutrition (3,000)
            </Button>
          </div>
        </div>

        {/* Filter Bar */}
        <Card className="glass-panel">
          <CardContent className="space-y-3 p-4">
            <div className="grid gap-3 md:grid-cols-5">
              <div className="relative md:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted" />
                <Input
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setPage(1);
                  }}
                  placeholder={
                    tab === "restaurants"
                      ? "Search restaurant name or cuisine..."
                      : "Search dishes (e.g. Paneer, Dosa, Biryani)..."
                  }
                  className="pl-9 pr-9"
                  aria-label="Search food"
                />
                {q ? (
                  <button
                    type="button"
                    onClick={() => {
                      setQ("");
                      setDebouncedQ("");
                      setPage(1);
                    }}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>

              {tab === "restaurants" ? (
                <>
                  <select
                    value={city}
                    onChange={(e) => {
                      setCity(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Filter by city"
                    className="h-10 rounded-sm border border-border bg-surface px-3 text-sm text-foreground"
                  >
                    <option value="">All cities</option>
                    {SUPPORTED_CITIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    value={cuisine}
                    onChange={(e) => {
                      setCuisine(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Filter by cuisine"
                    className="h-10 rounded-sm border border-border bg-surface px-3 text-sm text-foreground"
                  >
                    <option value="">All cuisines</option>
                    {CUISINES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <div className="flex items-center gap-2">
                    <select
                      value={minRating}
                      onChange={(e) => {
                        setMinRating(e.target.value);
                        setPage(1);
                      }}
                      aria-label="Minimum rating"
                      className="h-10 flex-1 rounded-sm border border-border bg-surface px-2 text-sm text-foreground"
                    >
                      <option value="">Any ★</option>
                      <option value="4.5">4.5+</option>
                      <option value="4">4.0+</option>
                      <option value="3.5">3.5+</option>
                    </select>
                    <Button
                      variant={openOnly ? "default" : "secondary"}
                      size="sm"
                      className="h-10"
                      onClick={() => {
                        setOpenOnly((v) => !v);
                        setPage(1);
                      }}
                      aria-pressed={openOnly}
                    >
                      Open
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <select
                    value={vegType}
                    onChange={(e) => {
                      setVegType(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Diet classification"
                    className="h-10 rounded-sm border border-border bg-surface px-3 text-sm text-foreground"
                  >
                    <option value="">All diets</option>
                    <option value="veg">Veg only</option>
                    <option value="egg">Eggetarian</option>
                    <option value="nonveg">Non-veg</option>
                  </select>
                  <Input
                    type="number"
                    min={50}
                    value={maxPrice}
                    onChange={(e) => {
                      setMaxPrice(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Max ₹ price"
                  />
                  <select
                    value={sortBy}
                    onChange={(e) => {
                      setSortBy(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Sort dishes"
                    className="h-10 rounded-sm border border-border bg-surface px-3 text-sm text-foreground"
                  >
                    <option value="rating">Top rated</option>
                    <option value="protein_desc">Highest protein (est.)</option>
                    <option value="calories_asc">Lowest calories (est.)</option>
                    <option value="price_asc">Price: low to high</option>
                    <option value="price_desc">Price: high to low</option>
                    <option value="prep_asc">Fastest prep</option>
                  </select>
                </>
              )}
            </div>

            {tab === "dishes" ? (
              <div className="space-y-3 border-t border-border pt-3">
                <div className="grid gap-3 sm:grid-cols-4">
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={minProtein}
                    onChange={(e) => {
                      setMinProtein(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Min protein (g est., e.g. 20)"
                  />
                  <Input
                    type="number"
                    min={100}
                    max={2000}
                    value={maxCalories}
                    onChange={(e) => {
                      setMaxCalories(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Max calories (kcal est.)"
                  />
                  <select
                    value={maxSpice}
                    onChange={(e) => {
                      setMaxSpice(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Max spice level"
                    className="h-10 rounded-sm border border-border bg-surface px-3 text-sm text-foreground"
                  >
                    <option value="">Any spice</option>
                    <option value="1">Mild (≤ 1)</option>
                    <option value="2">Medium (≤ 2)</option>
                    <option value="3">Warm (≤ 3)</option>
                  </select>
                  <Button
                    variant={jainOnly ? "default" : "secondary"}
                    className="h-10"
                    onClick={() => {
                      setJainOnly((v) => !v);
                      setPage(1);
                    }}
                  >
                    {jainOnly ? "✓ Jain Friendly" : "Jain Only"}
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] font-medium text-muted">Exclude allergens:</span>
                  {SUPPORTED_ALLERGENS.map((a) => {
                    const active = excludeAllergens.includes(a.value);
                    return (
                      <button
                        key={a.value}
                        type="button"
                        onClick={() => toggleAllergen(a.value)}
                        aria-pressed={active}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ${
                          active
                            ? "border-lime-accent bg-lime-soft text-lime-accent"
                            : "border-border bg-canvas/50 text-muted hover:text-foreground"
                        }`}
                      >
                        {a.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="relative min-h-[420px]">
          {fetching && hasLoaded ? (
            <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-lime-accent/35 bg-lime-soft px-3 py-1 text-xs font-medium text-lime-accent">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Updating results...
            </div>
          ) : null}

          {error ? (
            <Card className="border-red-500/40 bg-red-500/10 p-6 text-center text-sm text-red-400">
              {error}
            </Card>
          ) : loading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <Skeleton key={idx} className="h-64" />
              ))}
            </div>
          ) : tab === "restaurants" ? (
            restaurants.length === 0 ? (
              <Card className="p-10 text-center">
                <p className="text-base font-medium">No matching restaurants</p>
                <p className="mt-1 text-sm text-muted">Try widening your city, cuisine, or rating filters.</p>
              </Card>
            ) : (
              <div
                className={`grid gap-5 transition-opacity duration-150 sm:grid-cols-2 lg:grid-cols-3 ${
                  fetching ? "opacity-65" : "opacity-100"
                }`}
              >
                {restaurants.map((r) => {
                  const descScan = isolateUntrustedText(
                    r.description,
                    scanUntrustedText(r.description),
                  );
                  const otherCity = Boolean(
                    user && user.city.trim().toLowerCase() !== r.city.trim().toLowerCase(),
                  );
                  return (
                  <Link key={r.id} href={`/restaurants/${r.externalId}`} className="group block h-full">
                    <TiltCard maxTiltDeg={5} className="h-full">
                      <Card
                        className={`flex h-full flex-col overflow-hidden transition-colors group-hover:border-lime-accent/50 ${
                          otherCity ? "border-amber-500/35" : ""
                        }`}
                      >
                        <div className="relative h-32 w-full overflow-hidden bg-surface-hover">
                          <CuisineImage cuisine={r.cuisine} seedKey={r.externalId} />
                          <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/35 to-transparent" />
                          <div className="absolute right-3 top-3 flex items-center gap-1.5">
                            {otherCity ? (
                              <Badge variant="warning">View only</Badge>
                            ) : null}
                            <Badge variant={r.isOpen ? "success" : "danger"}>
                              {r.isOpen ? "Open" : "Closed"}
                            </Badge>
                          </div>
                        </div>
                        <CardContent className="flex flex-1 flex-col p-5">
                          <p className="font-mono text-[11px] text-muted">{r.externalId}</p>
                          <h2 className="mt-0.5 text-lg font-semibold leading-snug">{r.name}</h2>

                          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-muted">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5" /> {r.city}
                            </span>
                            <span>{r.cuisine}</span>
                            <span className="inline-flex items-center gap-1 font-medium text-foreground">
                              <Star className="h-3.5 w-3.5 fill-lime-accent text-lime-accent" />
                              {r.rating.toFixed(1)}
                            </span>
                          </div>

                          <p className="mt-3 line-clamp-2 flex-1 text-xs leading-relaxed text-muted">
                            {descScan.flagged
                              ? "Description isolated by TrustShield (embedded prompt-injection detected)."
                              : r.description}
                          </p>

                          <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-[11px] text-muted">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" /> {r.openHours}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 ${
                                descScan.flagged ? "font-medium text-amber-400" : ""
                              }`}
                            >
                              <ShieldAlert className="h-3 w-3" />
                              {descScan.flagged ? "Injection isolated" : "Untrusted data"}
                            </span>
                          </div>
                        </CardContent>
                      </Card>
                    </TiltCard>
                  </Link>
                  );
                })}
              </div>
            )
          ) : dishes.length === 0 ? (
            <Card className="p-10 text-center">
              <p className="text-base font-medium">No matching dishes</p>
              <p className="mt-1 text-sm text-muted">
                Try relaxing your protein, calorie, budget, or allergen filters.
              </p>
            </Card>
          ) : (
            <div
              className={`grid gap-5 transition-opacity duration-150 sm:grid-cols-2 lg:grid-cols-4 ${
                fetching ? "opacity-65" : "opacity-100"
              }`}
            >
              {dishes.map((dish) => (
                <DishCard key={dish.id} dish={dish} />
              ))}
            </div>
          )}
        </div>

        {totalPages > 1 ? (
          <div className="flex items-center justify-center gap-3 pt-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </Button>
            <span className="text-xs text-muted">
              Page {page} of {totalPages}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}

export default function RestaurantsPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-64" />
            ))}
          </div>
        </AppShell>
      }
    >
      <ExploreFoodContent />
    </Suspense>
  );
}
