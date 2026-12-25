"use client";

import { useEffect, useState } from "react";
import type { OrderView } from "./api";

/**
 * Real-time MM:SS remaining countdown calculated strictly from
 * PostgreSQL order.createdAt + order.etaMinutes.
 */
export function useOrderCountdown(
  order: Pick<OrderView, "createdAt" | "etaMinutes" | "status">,
) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (order.status === "DELIVERED" || order.status === "CANCELLED") return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [order.status]);

  if (order.status === "DELIVERED") {
    return { label: "Delivered!", sub: "Enjoy your meal", secondsLeft: 0, overdue: false };
  }
  if (order.status === "CANCELLED") {
    return { label: "Cancelled", sub: "No delivery scheduled", secondsLeft: 0, overdue: false };
  }
  const etaMin = order.etaMinutes ?? 0;
  if (etaMin <= 0) {
    return { label: "Calculating", sub: "Waiting on ETA", secondsLeft: 0, overdue: false };
  }

  const targetMs = Date.parse(order.createdAt) + etaMin * 60_000;
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  if (diffSec === 0) {
    return {
      label: "Arriving now",
      sub: `Est. ${etaMin} min elapsed`,
      secondsLeft: 0,
      overdue: true,
    };
  }

  return {
    label: formatted,
    sub:
      order.status === "OUT_FOR_DELIVERY"
        ? "On the way · remaining"
        : "Estimated time remaining",
    secondsLeft: diffSec,
    overdue: false,
  };
}
