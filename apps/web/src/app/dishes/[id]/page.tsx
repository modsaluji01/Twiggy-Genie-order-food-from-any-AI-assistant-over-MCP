"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Flame,
  Info,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  Star,
  Utensils,
} from "lucide-react";
import { evaluateDishSafety } from "@twiggy/security";
import type { EtaBreakdown } from "@twiggy/shared";
import { apiRequest, type DishView, type RestaurantView } from "@/lib/api";
import { formatInr } from "@/lib/utils";
import { getDishImageUrl } from "@/lib/food-images";
import { useAuth, useCart } from "@/components/providers";
import { useOrderEffects } from "@/components/OrderEffectsProvider";
import { AppShell } from "@/components/AppShell";
import { FoodImage } from "@/components/FoodImage";
import { NutritionRings } from "@/components/NutritionRings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface DishDetailPayload {
  dish: DishView;
  restaurant: RestaurantView;
  eta: EtaBreakdown;
}

export default function DishDetailsPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const { user } = useAuth();
  const { addDish, addingDishId, setDrawerOpen } = useCart();
  const { flyToCart } = useOrderEffects();

  const [data, setData] = useState<DishDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qty, setQty] = useState(1);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiRequest<DishDetailPayload>(`/api/dishes/${encodeURIComponent(id)}`)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Dish not found.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const dish = data?.dish ?? null;
  const restaurant = data?.restaurant ?? null;
  const eta = data?.eta ?? null;
  const nutrition = dish?.nutrition ?? null;

  const safety =
    dish && user
      ? evaluateDishSafety(
          { diet: user.diet, allergens: user.allergens },
          {
            name: dish.name,
            vegType: dish.vegType,
            jainFriendly: dish.jainFriendly,
            allergens: dish.allergens,
          },
        )
      : { allowed: true, reason: null };

  const handleAdd = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!dish) return;
    const sourceBtn = e.currentTarget;
    const ok = await addDish(dish.externalId, qty);
    if (ok) {
      flyToCart(sourceBtn, getDishImageUrl(dish.name), dish.name);
      window.setTimeout(() => setDrawerOpen(true), 1160);
    }
  };

  // Macro energy split for animated visualization
  const macroBars = nutrition
    ? [
        { label: "Calories", value: `${nutrition.nutrition.calories}`, unit: "kcal", pct: Math.min(100, (nutrition.nutrition.calories / 800) * 100), color: "bg-lime-accent" },
        { label: "Protein", value: `${nutrition.nutrition.proteinG}`, unit: "g", pct: Math.min(100, (nutrition.nutrition.proteinG / 50) * 100), color: "bg-emerald-400" },
        { label: "Carbs", value: `${nutrition.nutrition.carbsG}`, unit: "g", pct: Math.min(100, (nutrition.nutrition.carbsG / 100) * 100), color: "bg-amber-400" },
        { label: "Total fat", value: `${nutrition.nutrition.fatG}`, unit: "g", pct: Math.min(100, (nutrition.nutrition.fatG / 50) * 100), color: "bg-orange-400" },
      ]
    : [];
  void macroBars;

  return (
    <AppShell>
      <div className="space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href={restaurant ? `/restaurants/${restaurant.externalId}` : "/restaurants"}
            className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            {restaurant ? `Back to ${restaurant.name}` : "Back to Explore Food"}
          </Link>
          {dish ? (
            <span className="font-mono text-xs text-muted">{dish.externalId}</span>
          ) : null}
        </div>

        {loading ? (
          <div className="grid gap-8 lg:grid-cols-2">
            <Skeleton className="aspect-[4/3] w-full rounded-md" />
            <Skeleton className="h-80 w-full rounded-md" />
          </div>
        ) : error || !dish || !restaurant ? (
          <Card className="border-red-500/40 bg-red-500/10 p-6 text-sm text-red-400">
            {error ?? "Dish unavailable."}
          </Card>
        ) : (
          <>
            {/* Hero Product Split */}
            <motion.section
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="grid gap-8 lg:grid-cols-[1.08fr_0.92fr] lg:items-start"
            >
              <div className="group overflow-hidden rounded-lg border border-border bg-surface shadow-2xl">
                <FoodImage
                  dishName={dish.name}
                  vegType={dish.vegType}
                  jainFriendly={dish.jainFriendly}
                  size="hero"
                  priority
                  className="rounded-none"
                />
              </div>

              <Card className="glass-panel">
                <CardContent className="space-y-5 p-6 sm:p-8">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="neutral">
                        {dish.vegType === "veg"
                          ? "Vegetarian"
                          : dish.vegType === "egg"
                            ? "Eggetarian"
                            : "Non-Vegetarian"}
                      </Badge>
                      {dish.jainFriendly ? <Badge variant="success">Jain Friendly</Badge> : null}
                      {nutrition?.isHigherProtein ? (
                        <Badge variant="default">Higher-Protein (~{nutrition.nutrition.proteinG}g est.)</Badge>
                      ) : null}
                      <Badge variant={restaurant.isOpen ? "success" : "danger"}>
                        {restaurant.isOpen ? "Open now" : "Restaurant closed"}
                      </Badge>
                    </div>

                    <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                      {dish.name}
                    </h1>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
                      <Link
                        href={`/restaurants/${restaurant.externalId}`}
                        className="font-medium text-lime-accent hover:underline"
                      >
                        {restaurant.name}
                      </Link>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" /> {restaurant.city}
                      </span>
                      <span>·</span>
                      <span>{restaurant.cuisine}</span>
                    </div>
                  </div>

                  <div className="flex items-baseline gap-3">
                    <span className="text-3xl font-bold text-lime-accent">
                      {formatInr(dish.price)}
                    </span>
                    {nutrition ? (
                      <span className="text-xs text-muted">
                        {nutrition.servingSizeLabel} · ~{nutrition.servingGrams}g est.
                      </span>
                    ) : null}
                  </div>

                  <p className="text-sm leading-relaxed text-muted">
                    {nutrition
                      ? nutrition.description
                      : "Official catalog description is not available for this dish."}
                  </p>

                  <div className="grid grid-cols-3 gap-2.5 text-center text-xs">
                    <div className="rounded-sm border border-border bg-canvas/60 p-2.5">
                      <Star className="mx-auto mb-1 h-4 w-4 fill-lime-accent text-lime-accent" />
                      <p className="font-semibold">{dish.rating.toFixed(1)} / 5</p>
                      <p className="text-[10px] text-muted">Catalog rating</p>
                    </div>
                    <div className="rounded-sm border border-border bg-canvas/60 p-2.5">
                      <Flame className="mx-auto mb-1 h-4 w-4 text-orange-400" />
                      <p className="font-semibold">{dish.spiceLevel} / 5</p>
                      <p className="text-[10px] text-muted">Spice level</p>
                    </div>
                    <div className="rounded-sm border border-border bg-canvas/60 p-2.5">
                      <Clock className="mx-auto mb-1 h-4 w-4 text-lime-accent" />
                      <p className="font-semibold">{eta?.etaMinutes ?? dish.prepMinutes} min</p>
                      <p className="text-[10px] text-muted">Est. delivery</p>
                    </div>
                  </div>

                  {/* TrustShield check */}
                  {!safety.allowed ? (
                    <div className="flex items-start gap-2 rounded-sm border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{safety.reason}</span>
                    </div>
                  ) : user ? (
                    <div className="flex items-center gap-2 rounded-sm border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-500">
                      <ShieldCheck className="h-4 w-4 shrink-0" />
                      <span>Passes TrustShield checks for your {user.diet} profile</span>
                    </div>
                  ) : null}

                  {/* Quantity + Add to cart */}
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <div className="inline-flex items-center rounded-sm border border-border bg-canvas/60">
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.max(1, q - 1))}
                        className="p-2.5 text-muted hover:text-foreground"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="min-w-[32px] text-center text-sm font-semibold">{qty}</span>
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.min(20, q + 1))}
                        className="p-2.5 text-muted hover:text-foreground"
                        aria-label="Increase quantity"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                    <Button
                      size="lg"
                      className="flex-1"
                      disabled={
                        !dish.available ||
                        !safety.allowed ||
                        addingDishId === dish.externalId
                      }
                      onClick={(e) => void handleAdd(e)}
                    >
                      <Plus className="h-4 w-4" />
                      {!safety.allowed
                        ? "Blocked by TrustShield"
                        : !dish.available
                          ? "Restaurant closed"
                          : addingDishId === dish.externalId
                            ? "Adding..."
                            : `Add ${qty} · ${formatInr(dish.price * qty)}`}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </motion.section>

            {/* Nutrition Breakdown Section */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-widest text-lime-accent">
                    Nutrition Intelligence
                  </p>
                  <h2 className="mt-1 text-2xl font-semibold tracking-tight">
                    Nutritional Profile
                  </h2>
                </div>
                {nutrition ? (
                  <Badge variant="warning">
                    <Info className="h-3 w-3" /> Estimated (recipe-based)
                  </Badge>
                ) : null}
              </div>

              {!nutrition ? (
                <Card className="p-6 text-sm text-muted">
                  Nutrition information unavailable.
                </Card>
              ) : (
                <>
                  <NutritionRings nutrition={nutrition.nutrition} />

                  <div className="grid gap-4 md:grid-cols-2">
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                          <Utensils className="h-4 w-4 text-lime-accent" />
                          Preparation &amp; Ingredients (Est.)
                        </CardTitle>
                        <CardDescription>{nutrition.preparationStyle}</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4 text-sm">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Protein Source
                          </p>
                          <p className="mt-1 font-medium text-foreground">
                            {nutrition.proteinSource}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Main Reference Ingredients
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {nutrition.mainIngredients.map((ing) => (
                              <Badge key={ing} variant="neutral">{ing}</Badge>
                            ))}
                          </div>
                        </div>
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                          <ShieldCheck className="h-4 w-4 text-lime-accent" />
                          Allergens &amp; Highlights
                        </CardTitle>
                        <CardDescription>
                          Allergens come from the official dish catalog (fail-closed).
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4 text-sm">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Declared Catalog Allergens
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {dish.allergens.length > 0 ? (
                              dish.allergens.map((a) => (
                                <Badge key={a} variant="warning">{a}</Badge>
                              ))
                            ) : (
                              <Badge variant="success">No allergens declared in catalog</Badge>
                            )}
                          </div>
                        </div>
                        {nutrition.highlights.length > 0 ? (
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                              Factual Notes
                            </p>
                            <ul className="mt-1.5 list-inside list-disc space-y-1 text-xs text-muted">
                              {nutrition.highlights.map((h) => (
                                <li key={h}>{h}</li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        <p className="rounded-sm border border-border bg-canvas/55 p-2.5 text-[11px] leading-relaxed text-muted">
                          {nutrition.disclaimer}
                        </p>
                      </CardContent>
                    </Card>
                  </div>
                </>
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
