import { Flame, Leaf, Utensils } from "lucide-react";
import { cn } from "@/lib/utils";

interface DishArtworkProps {
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly?: boolean;
  name: string;
  size?: "sm" | "md";
}

/**
 * Deterministic stylized dish artwork tile derived from real dataset diet metadata.
 * Never fabricates external photo URLs.
 */
export function DishArtwork({
  vegType,
  jainFriendly = false,
  name,
  size = "md",
}: DishArtworkProps) {
  const palette =
    vegType === "veg"
      ? jainFriendly
        ? "from-emerald-500/25 via-lime-500/15 to-slate-900/40 text-emerald-400"
        : "from-lime-500/25 via-emerald-600/10 to-slate-900/40 text-lime-accent"
      : vegType === "egg"
        ? "from-amber-500/25 via-orange-500/10 to-slate-900/40 text-amber-400"
        : "from-rose-500/25 via-red-600/10 to-slate-900/40 text-rose-400";

  const dotColor =
    vegType === "veg"
      ? "bg-emerald-500"
      : vegType === "egg"
        ? "bg-amber-500"
        : "bg-rose-500";

  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-sm border border-border bg-gradient-to-br",
        palette,
        size === "sm" ? "h-12 w-12" : "h-16 w-16",
      )}
      aria-label={`${vegType}${jainFriendly ? " jain-friendly" : ""} dish icon for ${name}`}
    >
      {vegType === "veg" ? (
        <Leaf className={size === "sm" ? "h-5 w-5" : "h-6 w-6"} />
      ) : vegType === "egg" ? (
        <Flame className={size === "sm" ? "h-5 w-5" : "h-6 w-6"} />
      ) : (
        <Utensils className={size === "sm" ? "h-5 w-5" : "h-6 w-6"} />
      )}
      <span
        className={cn(
          "absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-surface",
          dotColor,
        )}
        aria-hidden="true"
      />
    </div>
  );
}
