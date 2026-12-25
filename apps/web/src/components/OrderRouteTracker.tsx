"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Bike, CheckCircle2, ChefHat, Flame, Home, Store } from "lucide-react";
import type { OrderStatus } from "@twiggy/shared";

interface OrderRouteTrackerProps {
  status: OrderStatus;
  restaurantName: string;
  etaMinutes?: number | null;
  distanceKm?: number | null;
}

const STATUS_META: Record<
  Exclude<OrderStatus, "CANCELLED">,
  { pct: number; headline: string; sub: string }
> = {
  PLACED: {
    pct: 10,
    headline: "Order received by restaurant",
    sub: "Waiting for restaurant confirmation",
  },
  ACCEPTED: {
    pct: 30,
    headline: "Restaurant confirmed your order",
    sub: "All TrustShield safety checks passed",
  },
  PREPARING: {
    pct: 55,
    headline: "Preparing your order",
    sub: "Freshly cooked and packed for you",
  },
  OUT_FOR_DELIVERY: {
    pct: 82,
    headline: "On the way to your doorstep",
    sub: "Your order has left the restaurant",
  },
  DELIVERED: {
    pct: 100,
    headline: "Delivered — enjoy your meal!",
    sub: "Bon appétit from Twiggy Genie",
  },
};

/**
 * Animated SVG live delivery corridor driven strictly by real backend OrderStatus updates.
 */
export function OrderRouteTracker({
  status,
  restaurantName,
  etaMinutes,
  distanceKm,
}: OrderRouteTrackerProps) {
  const prefersReduced = useReducedMotion();
  if (status === "CANCELLED") return null;

  const meta = STATUS_META[status];
  const isMoving = status === "OUT_FOR_DELIVERY" || status === "PREPARING";

  const nodes = [
    { x: "6%", label: "Kitchen", icon: Store, done: meta.pct >= 10 },
    { x: "35%", label: "Cooking", icon: ChefHat, done: meta.pct >= 30 },
    { x: "66%", label: "On the way", icon: Flame, done: meta.pct >= 55 },
    { x: "94%", label: "Doorstep", icon: Home, done: meta.pct >= 100 },
  ];

  // Rider X position along the corridor (6% -> 94%)
  const riderPct = 6 + ((meta.pct - 10) / 90) * 88;
  const clampedRider = Math.max(6, Math.min(94, riderPct));

  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-[#070c14] p-5 text-white shadow-inner sm:p-6">
      {/* Ambient corridor glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(480px 180px at 50% 0%, rgba(198,245,106,0.13), transparent 70%)",
        }}
      />

      <div className="relative flex flex-wrap items-center justify-between gap-2 pb-5">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#c6f56a]">
            Live delivery corridor
          </p>
          <p className="mt-0.5 text-base font-semibold sm:text-lg">{meta.headline}</p>
          <p className="text-xs text-white/60">
            {restaurantName} · {meta.sub}
          </p>
        </div>
        {etaMinutes ? (
          <div className="rounded-xl border border-[#c6f56a]/30 bg-[#c6f56a]/10 px-3 py-1.5 text-right">
            <p className="font-mono text-lg font-bold leading-none text-[#c6f56a]">
              {etaMinutes} min
            </p>
            <p className="mt-0.5 text-[10px] text-white/65">
              {distanceKm ? `${distanceKm} km away` : "Estimated ETA"}
            </p>
          </div>
        ) : null}
      </div>

      {/* Animated Track & Gliding Rider */}
      <div className="relative mx-2 pb-8 pt-6">
        {/* Base dim track */}
        <div className="h-1.5 w-full rounded-full bg-white/10" />

        {/* Filled glowing lime progress bar */}
        <motion.div
          initial={false}
          animate={{ width: `${clampedRider}%` }}
          transition={{ type: "spring", stiffness: 70, damping: 18 }}
          className="absolute left-0 top-6 h-1.5 rounded-full bg-gradient-to-r from-emerald-400 via-[#c6f56a] to-amber-300 shadow-[0_0_16px_rgba(198,245,106,0.75)]"
        />

        {/* Animated dashed shimmer when active */}
        {isMoving && !prefersReduced ? (
          <motion.div
            aria-hidden="true"
            animate={{ backgroundPositionX: ["0px", "32px"] }}
            transition={{ duration: 0.9, repeat: Infinity, ease: "linear" }}
            className="pointer-events-none absolute left-0 top-6 h-1.5 w-full rounded-full opacity-40"
            style={{
              backgroundImage:
                "repeating-linear-gradient(90deg, rgba(255,255,255,0.6) 0 8px, transparent 8px 16px)",
            }}
          />
        ) : null}

        {/* Station dots */}
        {nodes.map((node) => {
          const Icon = node.icon;
          return (
            <div
              key={node.label}
              style={{ left: node.x }}
              className="absolute top-2.5 -translate-x-1/2 text-center"
            >
              <div
                className={`mx-auto grid h-8 w-8 place-items-center rounded-full border transition-colors ${
                  node.done
                    ? "border-[#c6f56a]/60 bg-[#131d2d] text-[#c6f56a]"
                    : "border-white/15 bg-[#0e1522] text-white/35"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </div>
              <span
                className={`mt-1.5 block whitespace-nowrap text-[10px] font-medium ${
                  node.done ? "text-white/85" : "text-white/40"
                }`}
              >
                {node.label}
              </span>
            </div>
          );
        })}

        {/* Gliding live scooter / delivered badge */}
        <motion.div
          initial={false}
          animate={{ left: `${clampedRider}%` }}
          transition={{ type: "spring", stiffness: 65, damping: 16 }}
          className="pointer-events-none absolute -top-2 z-20 -translate-x-1/2"
        >
          <div className="relative">
            {!prefersReduced && status !== "DELIVERED" ? (
              <motion.span
                animate={{ scale: [0.9, 1.85], opacity: [0.75, 0] }}
                transition={{ duration: 1.4, repeat: Infinity, ease: "easeOut" }}
                className="absolute inset-0 rounded-full border border-[#c6f56a]"
              />
            ) : null}
            <motion.div
              animate={
                !prefersReduced && status === "OUT_FOR_DELIVERY"
                  ? { y: [0, -3, 0], rotate: [-3, 3, -3] }
                  : undefined
              }
              transition={{ duration: 0.7, repeat: Infinity, ease: "easeInOut" }}
              className="grid h-10 w-10 place-items-center rounded-full border-2 border-[#c6f56a] bg-[#0b1018] text-[#c6f56a] shadow-[0_0_24px_rgba(198,245,106,0.8)]"
            >
              {status === "DELIVERED" ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <Bike className="h-5 w-5" />
              )}
            </motion.div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
