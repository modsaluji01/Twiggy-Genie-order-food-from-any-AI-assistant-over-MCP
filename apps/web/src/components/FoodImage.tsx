"use client";

import { useState } from "react";
import { CakeSlice, Fish, Flame, Leaf, Sparkles, Utensils } from "lucide-react";
import { cn } from "@/lib/utils";
import { getCuisineImageUrl, getDishImageUrl } from "@/lib/food-images";
import { DishArtwork } from "./DishArtwork";

interface FoodImageProps {
  dishName: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly?: boolean;
  className?: string;
  imgClassName?: string;
  size?: "sm" | "md" | "card" | "hero";
  priority?: boolean;
}

/**
 * Consistent, lazy-loaded dish photograph renderer.
 * Always maps dish variants to the same real dish photo; renders a rich, intentional
 * styled editorial placeholder when a dish's dedicated photo is pending (never shows
 * a blank box or an unrelated dish photo).
 */
export function FoodImage({
  dishName,
  vegType,
  jainFriendly = false,
  className,
  imgClassName,
  size = "card",
  priority = false,
}: FoodImageProps) {
  const url = getDishImageUrl(dishName);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const showFallback = !url || failedUrl === url;

  const sizeClass =
    size === "sm"
      ? "h-14 w-14 rounded-sm"
      : size === "md"
        ? "h-20 w-24 rounded-sm"
        : size === "hero"
          ? "aspect-[4/3] w-full rounded-md"
          : "aspect-[4/3] w-full rounded-t-md";

  const dotColor =
    vegType === "veg"
      ? "bg-emerald-500"
      : vegType === "egg"
        ? "bg-amber-500"
        : "bg-rose-500";

  if (showFallback) {
    if (size === "sm" || size === "md") {
      return (
        <DishArtwork
          vegType={vegType}
          jainFriendly={jainFriendly}
          name={dishName}
          size="sm"
        />
      );
    }

    const themeGradient =
      vegType === "veg"
        ? jainFriendly
          ? "from-emerald-900/60 via-[#152221] to-[#0B1018]"
          : "from-lime-900/45 via-[#172128] to-[#0B1018]"
        : vegType === "egg"
          ? "from-amber-900/55 via-[#1E1C22] to-[#0B1018]"
          : "from-rose-950/60 via-[#1E1824] to-[#0B1018]";

    const ringBorder =
      vegType === "veg"
        ? "border-lime-accent/30 text-lime-accent"
        : vegType === "egg"
          ? "border-amber-400/35 text-amber-400"
          : "border-rose-400/35 text-rose-400";

    const cleanTitle = dishName.replace(/\s*\((Combo|Large|Regular|Special)\)\s*$/i, "").trim();
    const Icon = vegType === "veg" ? Leaf : vegType === "egg" ? Flame : Utensils;

    return (
      <div
        className={cn(
          "relative flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br p-5 text-center",
          themeGradient,
          sizeClass,
          className,
        )}
        aria-label={`Styled card for ${dishName}`}
      >
        {/* Subtle decorative concentric culinary rings */}
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(198,245,106,0.12),transparent_62%)]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute h-40 w-40 rounded-full border border-white/5"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute h-28 w-28 rounded-full border border-dashed border-white/10"
          aria-hidden="true"
        />

        <span
          className={cn(
            "relative grid h-12 w-12 place-items-center rounded-2xl border bg-canvas/70 shadow-lg backdrop-blur-sm",
            ringBorder,
          )}
        >
          <Icon className="h-6 w-6" />
        </span>
        <p className="relative mt-3 max-w-[85%] truncate text-xs font-semibold tracking-wide text-foreground/90">
          {cleanTitle}
        </p>
        <span className="relative mt-1 inline-flex items-center gap-1 rounded-full border border-white/10 bg-canvas/60 px-2 py-0.5 text-[10px] font-medium text-muted">
          <Sparkles className="h-2.5 w-2.5 text-lime-accent" />
          Photo queued
        </span>

        {/* Dietary indicator dot */}
        <span
          className={cn(
            "absolute right-2 top-2 grid h-4 w-4 place-items-center rounded-sm border bg-canvas/85 backdrop-blur-sm",
            vegType === "veg"
              ? "border-emerald-500/70"
              : vegType === "egg"
                ? "border-amber-500/70"
                : "border-rose-500/70",
          )}
        >
          <span className={cn("h-2 w-2 rounded-full", dotColor)} />
        </span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden bg-surface-hover",
        sizeClass,
        className,
      )}
    >
      <img
        src={url}
        alt={dishName}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        onError={() => setFailedUrl(url)}
        className={cn(
          "h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105",
          imgClassName,
        )}
      />
      <span
        className={cn(
          "absolute right-2 top-2 grid h-4 w-4 place-items-center rounded-sm border bg-canvas/85 backdrop-blur-sm",
          vegType === "veg"
            ? "border-emerald-500/70"
            : vegType === "egg"
              ? "border-amber-500/70"
              : "border-rose-500/70",
        )}
        title={
          vegType === "veg"
            ? jainFriendly
              ? "Jain Vegetarian"
              : "Vegetarian"
            : vegType === "egg"
              ? "Eggetarian"
              : "Non-Vegetarian"
        }
      >
        <span className={cn("h-2 w-2 rounded-full", dotColor)} />
      </span>
    </div>
  );
}

interface CuisineImageProps {
  cuisine: string;
  /** Optional stable seed (e.g. restaurant externalId) so sibling restaurants rotate distinct photos. */
  seedKey?: string;
  alt?: string;
  className?: string;
  showLabelOnFallback?: boolean;
}

const CUISINE_AMBIENT_STYLES: Readonly<
  Record<string, { gradient: string; accent: string; kind: "desserts" | "seafood" | "default" }>
> = {
  desserts: {
    gradient: "from-amber-900/65 via-[#2a1d28] to-[#0B1018]",
    accent: "text-amber-300 border-amber-400/35",
    kind: "desserts",
  },
  seafood: {
    gradient: "from-cyan-950/80 via-[#0f2434] to-[#0B1018]",
    accent: "text-cyan-300 border-cyan-400/35",
    kind: "seafood",
  },
};

export function CuisineImage({
  cuisine,
  seedKey,
  alt,
  className,
  showLabelOnFallback = true,
}: CuisineImageProps) {
  const url = getCuisineImageUrl(cuisine, seedKey);
  const [failed, setFailed] = useState(false);

  if (!url || failed) {
    const key = cuisine.trim().toLowerCase();
    const style = CUISINE_AMBIENT_STYLES[key] ?? {
      gradient: "from-[#1b2838] via-[#151D28] to-[#0B1018]",
      accent: "text-lime-accent border-lime-accent/30",
      kind: "default" as const,
    };
    const Icon =
      style.kind === "desserts" ? CakeSlice : style.kind === "seafood" ? Fish : Utensils;
    return (
      <div
        className={cn(
          "relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br",
          style.gradient,
          className,
        )}
        aria-label={`${cuisine} styled banner`}
      >
        <div
          className="pointer-events-none absolute -right-6 -top-6 h-32 w-32 rounded-full border border-white/10"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -left-8 bottom-0 h-28 w-28 rounded-full border border-dashed border-white/10"
          aria-hidden="true"
        />
        {showLabelOnFallback ? (
          <div className="relative flex items-center gap-2 rounded-full border border-white/10 bg-canvas/55 px-3 py-1.5 backdrop-blur-sm">
            <span className={cn("grid h-6 w-6 place-items-center rounded-full border", style.accent)}>
              <Icon className="h-3.5 w-3.5" />
            </span>
            <span className="text-[11px] font-semibold tracking-wide text-foreground/90">
              {cuisine}
            </span>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={alt ?? `${cuisine} cuisine`}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn(
        "h-full w-full object-cover transition-transform duration-500 group-hover:scale-105",
        className,
      )}
    />
  );
}
