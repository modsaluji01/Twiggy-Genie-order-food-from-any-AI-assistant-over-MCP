"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Bike,
  CheckCircle2,
  ChefHat,
  Clock,
  Home,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";
import type { OrderView } from "@/lib/api";
import { formatInr } from "@/lib/utils";

interface FlyingItem {
  id: string;
  startX: number;
  startY: number;
  heroX: number;
  heroY: number;
  endX: number;
  endY: number;
  imageUrl: string | null;
  label: string;
}

interface OrderEffectsContextValue {
  cartPulseTick: number;
  flyToCart: (
    sourceEl: HTMLElement | null,
    imageUrl: string | null,
    label: string,
  ) => void;
  celebrateOrder: (order: OrderView) => void;
}

const OrderEffectsContext = createContext<OrderEffectsContextValue>({
  cartPulseTick: 0,
  flyToCart: () => {},
  celebrateOrder: () => {},
});

export function useOrderEffects() {
  return useContext(OrderEffectsContext);
}

const BURST_SPARKS = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * Math.PI * 2;
  const dist = 105 + (i % 3) * 32;
  const colors = ["#C6F56A", "#F59E0B", "#FFFFFF", "#34D399"];
  return {
    id: i,
    x: Math.cos(angle) * dist,
    y: Math.sin(angle) * dist,
    color: colors[i % colors.length] ?? "#C6F56A",
    size: i % 2 === 0 ? 8 : 5,
  };
});

const CONFETTI_SPARKS = Array.from({ length: 28 }, (_, i) => {
  const angle = (i / 28) * Math.PI * 2;
  const dist = 125 + (i % 4) * 46;
  const colors = ["#C6F56A", "#F59E0B", "#34D399", "#F5F7FA", "#FB923C", "#38BDF8"];
  return {
    id: i,
    x: Math.cos(angle) * dist,
    y: Math.sin(angle) * dist - 20,
    rotate: (i % 2 === 0 ? 1 : -1) * (140 + i * 20),
    color: colors[i % colors.length] ?? "#C6F56A",
    size: i % 3 === 0 ? 10 : 6,
    delay: (i % 5) * 0.03,
  };
});

/**
 * Global GPU-accelerated ordering animations:
 * 1. Two-phase HERO zoom-toward-viewer -> blazing arc swoosh straight into the Cart icon.
 * 2. Full-screen real-order dispatch celebration overlay with confetti, shockwaves & rider launch.
 */
export function OrderEffectsProvider({ children }: { children: React.ReactNode }) {
  const prefersReduced = useReducedMotion();
  const [flyers, setFlyers] = useState<FlyingItem[]>([]);
  const [cartPulseTick, setCartPulseTick] = useState(0);
  const [celebration, setCelebration] = useState<OrderView | null>(null);
  const dismissTimerRef = useRef<number | null>(null);

  const dismissCelebration = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    setCelebration(null);
  }, []);

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
      }
    };
  }, []);

  const flyToCart = useCallback(
    (sourceEl: HTMLElement | null, imageUrl: string | null, label: string) => {
      if (prefersReduced || typeof window === "undefined") {
        setCartPulseTick((t) => t + 1);
        return;
      }

      const targetEl = document.querySelector<HTMLElement>('[data-cart-target="true"]');
      const endRect = targetEl?.getBoundingClientRect();
      const endX = endRect ? endRect.left + endRect.width / 2 : window.innerWidth - 96;
      const endY = endRect ? endRect.top + endRect.height / 2 : 36;

      const startRect = sourceEl?.getBoundingClientRect();
      const startX = startRect ? startRect.left + startRect.width / 2 : window.innerWidth / 2;
      const startY = startRect ? startRect.top + startRect.height / 2 : window.innerHeight / 2;

      // Phase 1 pulls the dish right toward the center of the viewer's screen
      const heroX = window.innerWidth / 2;
      const heroY = window.innerHeight * 0.44;

      const id = `fly-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setFlyers((prev) => [
        ...prev.slice(-2),
        { id, startX, startY, heroX, heroY, endX, endY, imageUrl, label },
      ]);

      // Impact pulse right as the shrinking plate slams into the Cart icon
      window.setTimeout(() => {
        setCartPulseTick((t) => t + 1);
      }, 1050);

      window.setTimeout(() => {
        setFlyers((prev) => prev.filter((item) => item.id !== id));
      }, 1220);
    },
    [prefersReduced],
  );

  const celebrateOrder = useCallback((order: OrderView) => {
    setCelebration(order);
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
    }
    dismissTimerRef.current = window.setTimeout(() => {
      setCelebration(null);
      dismissTimerRef.current = null;
    }, 3400);
  }, []);

  return (
    <OrderEffectsContext.Provider value={{ cartPulseTick, flyToCart, celebrateOrder }}>
      {children}

      {/* Two-phase Hero Zoom-to-Viewer -> Rocket-to-Cart Sequence */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[85] overflow-hidden"
      >
        <AnimatePresence>
          {flyers.map((item) => (
            <React.Fragment key={item.id}>
              {/* Dramatic brief radial spotlight vignette while food hovers in front of you */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 0.72, 0.72, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 1.05, times: [0, 0.22, 0.56, 1], ease: "easeInOut" }}
                className="fixed inset-0"
                style={{
                  background:
                    "radial-gradient(circle at 50% 44%, rgba(198,245,106,0.22) 0%, rgba(5,8,13,0.68) 42%, rgba(5,8,13,0.35) 100%)",
                }}
              />

              {/* Radial golden & lime shockwave sparks right at the hero peak */}
              <div
                className="fixed"
                style={{ left: item.heroX, top: item.heroY, width: 0, height: 0 }}
              >
                <motion.span
                  initial={{ scale: 0.2, opacity: 0 }}
                  animate={{ scale: [0.2, 1.9, 2.3], opacity: [0, 0.95, 0] }}
                  transition={{ duration: 0.65, delay: 0.16, times: [0, 0.45, 1], ease: "easeOut" }}
                  className="absolute -left-24 -top-24 h-48 w-48 rounded-full border-2 border-[#c6f56a] shadow-[0_0_40px_rgba(198,245,106,0.75)]"
                />
                <motion.span
                  initial={{ scale: 0.2, opacity: 0 }}
                  animate={{ scale: [0.2, 1.45, 1.9], opacity: [0, 0.75, 0] }}
                  transition={{ duration: 0.6, delay: 0.22, times: [0, 0.45, 1], ease: "easeOut" }}
                  className="absolute -left-20 -top-20 h-40 w-40 rounded-full border border-amber-400"
                />
                {BURST_SPARKS.map((sp) => (
                  <motion.span
                    key={sp.id}
                    initial={{ x: 0, y: 0, scale: 0, opacity: 0 }}
                    animate={{
                      x: [0, sp.x * 0.85, sp.x * 1.15],
                      y: [0, sp.y * 0.85, sp.y * 1.15],
                      scale: [0, 1.25, 0],
                      opacity: [0, 1, 0],
                    }}
                    transition={{ duration: 0.62, delay: 0.2, ease: "easeOut" }}
                    style={{
                      width: sp.size,
                      height: sp.size,
                      backgroundColor: sp.color,
                      marginLeft: -sp.size / 2,
                      marginTop: -sp.size / 2,
                    }}
                    className="absolute rounded-full shadow-[0_0_14px_rgba(198,245,106,0.9)]"
                  />
                ))}
              </div>

              {/* Floating dish name banner beneath the zoomed plate */}
              <motion.div
                initial={{ opacity: 0, scale: 0.8, y: 26 }}
                animate={{ opacity: [0, 1, 1, 0], scale: [0.8, 1.05, 1, 0.75], y: [26, 0, 0, -28] }}
                transition={{ duration: 0.82, delay: 0.14, times: [0, 0.24, 0.62, 1], ease: [0.22, 1, 0.36, 1] }}
                style={{ left: item.heroX, top: item.heroY + 118 }}
                className="fixed -translate-x-1/2 whitespace-nowrap rounded-full border border-[#c6f56a]/65 bg-[#0b1018]/92 px-4 py-1.5 text-center shadow-[0_12px_36px_rgba(0,0,0,0.8)] backdrop-blur-md"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                  <Sparkles className="h-3.5 w-3.5 text-[#c6f56a]" />
                  {item.label}
                  <span className="rounded-full bg-[#c6f56a] px-1.5 py-0.5 text-[10px] font-extrabold text-[#0b1018]">
                    +1
                  </span>
                </span>
              </motion.div>

              {/* Main 3D Dish Projectile: launches -> ZOOMS HUGE toward viewer -> rockets to Cart */}
              <motion.div
                initial={{
                  x: item.startX - 96,
                  y: item.startY - 96,
                  scale: 0.28,
                  opacity: 0.9,
                  rotate: -18,
                }}
                animate={{
                  x: [
                    item.startX - 96,
                    item.heroX - 96,
                    item.heroX - 96,
                    item.endX - 96,
                  ],
                  y: [
                    item.startY - 96,
                    item.heroY - 96,
                    item.heroY - 102,
                    item.endY - 96,
                  ],
                  scale: [0.28, 1.16, 1.06, 0.16],
                  opacity: [0.95, 1, 1, 0.3],
                  rotate: [-18, 6, -4, 34],
                }}
                exit={{ opacity: 0, scale: 0.05 }}
                transition={{
                  duration: 1.08,
                  times: [0, 0.32, 0.62, 1],
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="fixed left-0 top-0 h-48 w-48 overflow-hidden rounded-full border-[3px] border-[#c6f56a] bg-[#0f1622] p-1.5 shadow-[0_0_65px_rgba(198,245,106,0.75),0_32px_90px_rgba(0,0,0,0.92)]"
              >
                <div className="relative h-full w-full overflow-hidden rounded-full">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.label}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="grid h-full w-full place-items-center bg-[#c6f56a]/20 text-[#c6f56a]">
                      <UtensilsCrossed className="h-14 w-14" />
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full"
                    style={{
                      background:
                        "linear-gradient(140deg, rgba(255,255,255,0.28) 0%, transparent 36%, rgba(0,0,0,0.2) 100%)",
                    }}
                  />
                </div>
              </motion.div>
            </React.Fragment>
          ))}
        </AnimatePresence>
      </div>

      {/* Epic Full-Screen Order Dispatch Celebration Overlay */}
      <AnimatePresence>
        {celebration ? (
          <motion.div
            key={celebration.id}
            role="status"
            aria-live="polite"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28 }}
            onClick={dismissCelebration}
            className="fixed inset-0 z-[90] flex cursor-pointer items-center justify-center bg-[#05080d]/82 px-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.82, y: 28, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.94, y: -14, opacity: 0 }}
              transition={{ type: "spring", stiffness: 240, damping: 20 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-md overflow-hidden rounded-3xl border border-[#c6f56a]/50 bg-[#0c121c] p-8 text-center text-white shadow-[0_36px_110px_rgba(0,0,0,0.9),0_0_90px_rgba(198,245,106,0.24)]"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full bg-[#c6f56a]/25 blur-3xl"
              />

              {!prefersReduced ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 top-24 h-0 w-0"
                >
                  {CONFETTI_SPARKS.map((sp) => (
                    <motion.span
                      key={sp.id}
                      initial={{ x: 0, y: 0, scale: 0, opacity: 1 }}
                      animate={{
                        x: sp.x,
                        y: sp.y,
                        rotate: sp.rotate,
                        scale: [0, 1.35, 0.45],
                        opacity: [1, 1, 0],
                      }}
                      transition={{
                        duration: 1.25,
                        delay: sp.delay,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      style={{
                        backgroundColor: sp.color,
                        width: sp.size,
                        height: sp.size,
                      }}
                      className="absolute rounded-full"
                    />
                  ))}
                </div>
              ) : null}

              <div className="relative mx-auto mb-5 grid h-24 w-24 place-items-center">
                {!prefersReduced ? (
                  <>
                    <motion.span
                      initial={{ scale: 0.7, opacity: 0.9 }}
                      animate={{ scale: 2.1, opacity: 0 }}
                      transition={{ duration: 1.2, repeat: Infinity, ease: "easeOut" }}
                      className="absolute inset-0 rounded-full border border-[#c6f56a]/70"
                    />
                    <motion.span
                      initial={{ scale: 0.7, opacity: 0.6 }}
                      animate={{ scale: 1.65, opacity: 0 }}
                      transition={{ duration: 1.2, delay: 0.4, repeat: Infinity, ease: "easeOut" }}
                      className="absolute inset-0 rounded-full border border-amber-400/60"
                    />
                  </>
                ) : null}
                <motion.div
                  initial={{ scale: 0, rotate: -32 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 280, damping: 14, delay: 0.08 }}
                  className="relative grid h-20 w-20 place-items-center rounded-full bg-gradient-to-br from-[#c6f56a] to-[#8fc22d] text-[#0b1018] shadow-[0_0_48px_rgba(198,245,106,0.65)]"
                >
                  <CheckCircle2 className="h-10 w-10 stroke-[2.5]" />
                </motion.div>
              </div>

              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#c6f56a]/30 bg-[#c6f56a]/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.2em] text-[#c6f56a]">
                <Sparkles className="h-3 w-3" /> Sent to kitchen
              </div>

              <h2 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
                Order <em className="font-serif italic text-[#c6f56a]">Confirmed!</em>
              </h2>
              <p className="mt-1.5 text-sm text-white/70">
                {celebration.restaurant.name} is firing up your feast.
              </p>

              <div className="relative my-6 flex items-center justify-between px-4">
                <div className="relative z-10 grid h-10 w-10 place-items-center rounded-full border border-[#c6f56a]/50 bg-[#131d2d] text-[#c6f56a]">
                  <ChefHat className="h-5 w-5" />
                </div>
                <div className="relative mx-2 h-1 flex-1 overflow-hidden rounded-full bg-white/10">
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 1.5, ease: [0.22, 1, 0.36, 1] }}
                    style={{ originX: 0 }}
                    className="h-full w-full rounded-full bg-gradient-to-r from-[#c6f56a] via-amber-300 to-[#c6f56a]"
                  />
                </div>
                <motion.div
                  initial={{ x: -120, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  transition={{ duration: 1.35, ease: [0.22, 1, 0.36, 1] }}
                  className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#c6f56a] bg-[#0b1018] p-2 text-[#c6f56a] shadow-[0_0_24px_rgba(198,245,106,0.75)]"
                >
                  <Bike className="h-4 w-4" />
                </motion.div>
                <div className="relative z-10 grid h-10 w-10 place-items-center rounded-full border border-white/20 bg-[#131d2d] text-white/80">
                  <Home className="h-4 w-4" />
                </div>
              </div>

              <div className="flex items-center justify-center gap-4 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-xs">
                <span className="inline-flex items-center gap-1.5 text-white/80">
                  <Clock className="h-3.5 w-3.5 text-[#c6f56a]" />
                  {celebration.etaMinutes ? `ETA ${celebration.etaMinutes} min` : "Live ETA"}
                </span>
                <span className="h-3 w-px bg-white/15" />
                <span className="font-semibold text-[#c6f56a]">
                  {formatInr(celebration.charges.totalAmount)}
                </span>
                <span className="h-3 w-px bg-white/15" />
                <span className="text-white/65">
                  {celebration.items.reduce((sum, i) => sum + i.quantity, 0)} item(s)
                </span>
              </div>

              <button
                type="button"
                onClick={dismissCelebration}
                className="mt-5 text-xs font-medium text-white/55 underline underline-offset-4 transition-colors hover:text-white"
              >
                Continue to live tracking
              </button>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </OrderEffectsContext.Provider>
  );
}
