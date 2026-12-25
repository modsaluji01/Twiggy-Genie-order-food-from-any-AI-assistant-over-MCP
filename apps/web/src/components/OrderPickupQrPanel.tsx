"use client";

import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Bike,
  CheckCircle2,
  Clock,
  QrCode,
  ScanLine,
  ShieldCheck,
} from "lucide-react";
import type { OrderView } from "@/lib/api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export function derivePickupCode(orderId: string): string {
  const clean = orderId.replace(/[^a-f0-9]/gi, "").toUpperCase();
  return `TWG-${clean.slice(-6).padStart(6, "0")}`;
}

const COURIER_NAMES = [
  "Aarav Sharma",
  "Rohan Verma",
  "Vikram Nair",
  "Kabir Mehta",
  "Arjun Rao",
  "Siddharth Joshi",
];

function deriveCourierMeta(orderId: string) {
  let hash = 0;
  for (let i = 0; i < orderId.length; i++) {
    hash = (hash * 31 + orderId.charCodeAt(i)) >>> 0;
  }
  const name = COURIER_NAMES[hash % COURIER_NAMES.length] ?? "Aarav Sharma";
  const plateNum = 1000 + (hash % 8999);
  return {
    name,
    vehicle: `EV Bike · TG-${plateNum}`,
    rating: (4.7 + ((hash % 3) * 0.1)).toFixed(1),
  };
}

/**
 * Crisp deterministic SVG matrix styled like a scannable pickup QR code (zero external APIs).
 */
function PickupQrMatrix({ seed }: { seed: string }) {
  const size = 15;
  const cells = useMemo(() => {
    const grid: boolean[] = [];
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        // Finder patterns in 3 corners
        const inTopLeft = r < 4 && c < 4;
        const inTopRight = r < 4 && c >= size - 4;
        const inBottomLeft = r >= size - 4 && c < 4;
        if (inTopLeft || inTopRight || inBottomLeft) {
          const lr = r >= size - 4 ? r - (size - 4) : r;
          const lc = c >= size - 4 ? c - (size - 4) : c;
          const isBorder = lr === 0 || lr === 3 || lc === 0 || lc === 3;
          const isCore = lr >= 1 && lr <= 2 && lc >= 1 && lc <= 2;
          grid.push(isBorder || (isCore && (lr === 1 || lc === 1)));
        } else {
          h = Math.imul(h ^ (r * 31 + c * 17), 16777619);
          grid.push((h & 3) !== 0 && (h & 1) === 1);
        }
      }
    }
    return grid;
  }, [seed]);

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="h-24 w-24 rounded-md bg-white p-1.5 shadow-inner"
      role="img"
      aria-label={`Order pickup QR code for ${seed}`}
    >
      {cells.map((filled, idx) => {
        if (!filled) return null;
        const x = idx % size;
        const y = Math.floor(idx / size);
        return <rect key={idx} x={x} y={y} width={0.94} height={0.94} rx={0.14} fill="#0b1018" />;
      })}
    </svg>
  );
}

/**
 * Real-time MM:SS remaining countdown calculated strictly from PostgreSQL order.createdAt + order.etaMinutes.
 */
export function useOrderCountdown(order: Pick<OrderView, "createdAt" | "etaMinutes" | "status">) {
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
    return { label: "Arriving now", sub: `Est. ${etaMin} min elapsed`, secondsLeft: 0, overdue: true };
  }
  return {
    label: formatted,
    sub:
      order.status === "OUT_FOR_DELIVERY"
        ? "Rider nikal gaya · remaining"
        : "Estimated time remaining",
    secondsLeft: diffSec,
    overdue: false,
  };
}

interface OrderPickupQrPanelProps {
  order: OrderView;
  busy?: boolean;
  onScanDispatch: (pickupCode: string) => Promise<void>;
  onMarkDelivered: () => Promise<void>;
}

export function OrderPickupQrPanel({
  order,
  busy = false,
  onScanDispatch,
  onMarkDelivered,
}: OrderPickupQrPanelProps) {
  const pickupCode = derivePickupCode(order.id);
  const courier = useMemo(() => deriveCourierMeta(order.id), [order.id]);
  const countdown = useOrderCountdown(order);
  const [manualCode, setManualCode] = useState(pickupCode);
  const [scanning, setScanning] = useState(false);

  const canScan =
    order.status === "PLACED" ||
    order.status === "ACCEPTED" ||
    order.status === "PREPARING";
  const isOut = order.status === "OUT_FOR_DELIVERY";

  const triggerScan = async () => {
    setScanning(true);
    try {
      await onScanDispatch(manualCode.trim() || pickupCode);
    } finally {
      window.setTimeout(() => setScanning(false), 600);
    }
  };

  return (
    <div className="grid gap-4 rounded-xl border border-border bg-surface-hover/55 p-4 sm:grid-cols-[auto_1fr] sm:items-center">
      {/* Live QR Matrix with Scan Laser */}
      <div className="relative mx-auto overflow-hidden rounded-lg border border-lime-accent/35 p-1.5 sm:mx-0">
        <PickupQrMatrix seed={`${order.id}:${pickupCode}`} />
        {scanning ? (
          <motion.div
            initial={{ top: "0%" }}
            animate={{ top: "95%" }}
            transition={{ duration: 0.55, repeat: 1, repeatType: "reverse", ease: "easeInOut" }}
            className="pointer-events-none absolute inset-x-1 h-1 rounded-full bg-lime-accent shadow-[0_0_16px_rgba(198,245,106,0.95)]"
          />
        ) : null}
        <p className="mt-1.5 text-center font-mono text-[11px] font-bold tracking-wider text-lime-accent">
          {pickupCode}
        </p>
      </div>

      {/* Countdown + Courier + Scan Action */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-lime-accent">
              <QrCode className="h-3.5 w-3.5" />
              {isOut
                ? "Pickup Verified · Rider On The Way"
                : order.status === "DELIVERED"
                  ? "Order Completed"
                  : order.status === "CANCELLED"
                    ? "Order Cancelled"
                    : "Kitchen Handover QR Verification"}
            </p>
            <div className="mt-1 flex items-center gap-2 text-xs text-muted">
              <Bike className="h-3.5 w-3.5 text-lime-accent" />
              <span className="font-semibold text-foreground">{courier.name}</span>
              <span>· {courier.vehicle}</span>
              <span>· ★ {courier.rating}</span>
            </div>
            <p className="mt-0.5 text-[10px] text-muted">
              Demo courier simulator · real backend order state &amp; PostgreSQL SSE events
            </p>
          </div>

          {/* Real Ticking Countdown Clock */}
          <div className="rounded-lg border border-lime-accent/35 bg-lime-soft/70 px-3 py-1.5 text-right">
            <p className="flex items-center justify-end gap-1 font-mono text-lg font-bold leading-none text-lime-accent">
              <Clock className="h-3.5 w-3.5" />
              {countdown.label}
            </p>
            <p className="mt-0.5 text-[10px] text-muted">{countdown.sub}</p>
          </div>
        </div>

        {canScan ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Input
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              aria-label="Pickup verification code"
              className="h-9 max-w-[155px] font-mono text-xs uppercase"
              placeholder={pickupCode}
            />
            <Button
              size="sm"
              disabled={busy || scanning}
              onClick={() => void triggerScan()}
            >
              <ScanLine className="h-3.5 w-3.5" />
              {scanning ? "Scanning QR..." : "Scan Pickup QR (Rider Nikal Gaya)"}
            </Button>
          </div>
        ) : isOut ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              QR Verified — rider nikal gaya!
            </span>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void onMarkDelivered()}>
              <CheckCircle2 className="h-3.5 w-3.5" /> Mark Delivered (Demo)
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
