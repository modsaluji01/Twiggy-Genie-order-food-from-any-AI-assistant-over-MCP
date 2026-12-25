"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { Clock, Flame, Plus, Star } from "lucide-react";
import { evaluateDishSafety } from "@twiggy/security";
import type { DishView } from "@/lib/api";
import { formatInr } from "@/lib/utils";
import { getDishImageUrl } from "@/lib/food-images";
import { useAuth, useCart } from "./providers";
import { useOrderEffects } from "./OrderEffectsProvider";
import { FoodImage } from "./FoodImage";
import { TiltCard } from "./TiltCard";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent } from "./ui/card";

interface DishCardProps {
  dish: DishView;
  onAdded?: () => void;
}

/**
 * Premium 3D-tilting food card displaying matched photography, verified dietary
 * metadata, optional recipe-estimated protein/calories, View Details, and Add to Cart.
 */
export function DishCard({ dish, onAdded }: DishCardProps) {
  const { user } = useAuth();
  const { addDish, addingDishId, setDrawerOpen } = useCart();
  const { flyToCart } = useOrderEffects();

  const cityMismatch = Boolean(
    user &&
      dish.restaurantCity &&
      user.city.trim().toLowerCase() !== dish.restaurantCity.trim().toLowerCase(),
  );

  const safety = user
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

  const blockedReason = cityMismatch
    ? `Orders locked to ${user?.city}. This dish is in ${dish.restaurantCity}.`
    : !safety.allowed
      ? safety.reason
      : null;

  const nutrition = dish.nutrition;

  const handleAdd = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const sourceBtn = e.currentTarget;
    const ok = await addDish(dish.externalId, 1);
    if (ok) {
      flyToCart(sourceBtn, getDishImageUrl(dish.name), dish.name);
      if (onAdded) {
        onAdded();
      } else {
        window.setTimeout(() => setDrawerOpen(true), 1160);
      }
    }
  };

  return (
    <TiltCard maxTiltDeg={5} className="h-full">
      <Card
        className={`group flex h-full flex-col overflow-hidden transition-all duration-200 hover:border-lime-accent/50 hover:shadow-[0_18px_40px_rgba(0,0,0,0.42)] ${
          !safety.allowed ? "border-red-500/35 opacity-85" : cityMismatch ? "border-amber-500/35 opacity-90" : ""
        }`}
      >
        <Link href={`/dishes/${dish.externalId}`} className="block overflow-hidden">
          <FoodImage
            dishName={dish.name}
            vegType={dish.vegType}
            jainFriendly={dish.jainFriendly}
            size="card"
          />
        </Link>

        <CardContent className="flex flex-1 flex-col gap-2.5 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <Link
                href={`/restaurants/${dish.restaurantExternalId}`}
                className="block truncate text-[11px] font-medium text-muted hover:text-lime-accent"
              >
                {dish.restaurantName}
                {dish.restaurantCity ? ` · ${dish.restaurantCity}` : ""}
              </Link>
              <Link href={`/dishes/${dish.externalId}`}>
                <h3 className="mt-0.5 line-clamp-1 text-base font-semibold leading-snug hover:text-lime-accent">
                  {dish.name}
                </h3>
              </Link>
            </div>
            <span className="shrink-0 text-base font-bold text-lime-accent">
              {formatInr(dish.price)}
            </span>
          </div>

          {nutrition?.description ? (
            <p className="line-clamp-2 text-xs leading-relaxed text-muted">
              {nutrition.description}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="neutral">
              {dish.vegType === "veg" ? "Veg" : dish.vegType === "egg" ? "Egg" : "Non-veg"}
            </Badge>
            {dish.jainFriendly ? <Badge variant="success">Jain</Badge> : null}
            <Badge variant="neutral">
              <Star className="h-3 w-3 fill-lime-accent text-lime-accent" />
              {dish.rating.toFixed(1)}
            </Badge>
            <Badge variant="neutral">
              <Flame className="h-3 w-3" /> {dish.spiceLevel}/5
            </Badge>
            <Badge variant="neutral">
              <Clock className="h-3 w-3" /> {dish.prepMinutes}m
            </Badge>
          </div>

          {/* Recipe-estimated macro snapshot (clearly marked est.) */}
          {nutrition ? (
            <div className="flex items-center gap-3 rounded-sm border border-border bg-canvas/55 px-2.5 py-1.5 text-[11px]">
              <span className="font-semibold text-foreground">
                ~{nutrition.nutrition.proteinG}g protein
              </span>
              <span className="text-muted">·</span>
              <span className="text-muted">
                ~{nutrition.nutrition.calories} kcal
              </span>
              <span className="ml-auto font-mono text-[9px] uppercase tracking-wider text-muted">
                est.
              </span>
            </div>
          ) : null}

          {blockedReason ? (
            <p
              className={`line-clamp-2 text-[11px] ${
                cityMismatch && safety.allowed ? "text-amber-400" : "text-red-400"
              }`}
            >
              {blockedReason}
            </p>
          ) : null}

          <div className="mt-auto flex items-center gap-2 pt-2">
            <Link href={`/dishes/${dish.externalId}`} className="flex-1">
              <Button variant="secondary" size="sm" className="w-full">
                View Details
              </Button>
            </Link>
            <motion.div whileTap={{ scale: 0.94 }} className="flex-1">
              <Button
                size="sm"
                className="w-full"
                disabled={
                  !dish.available ||
                  !safety.allowed ||
                  cityMismatch ||
                  addingDishId === dish.externalId
                }
                onClick={(e) => void handleAdd(e)}
              >
                <Plus className="h-3.5 w-3.5" />
                {!safety.allowed
                  ? "Blocked"
                  : cityMismatch
                    ? "Other city"
                    : !dish.available
                      ? "Closed"
                      : addingDishId === dish.externalId
                        ? "Adding..."
                        : "Add"}
              </Button>
            </motion.div>
          </div>
        </CardContent>
      </Card>
    </TiltCard>
  );
}
