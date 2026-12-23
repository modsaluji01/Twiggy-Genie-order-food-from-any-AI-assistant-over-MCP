"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "framer-motion";
import { Flame, ShieldCheck, Sparkles, Star } from "lucide-react";
import { FloatingBadge } from "./MotionPrimitives";

interface FeaturedPlate {
  id: string;
  label: string;
  tag: string;
  image: string;
  accent: string;
}

const FEATURED_PLATES: readonly FeaturedPlate[] = [
  {
    id: "biryani",
    label: "Hyderabadi Chicken Biryani",
    tag: "Biryani",
    image: "/images/dishes/hyderabadi-chicken-biryani.jpg",
    accent: "rgba(245, 158, 11, 0.34)",
  },
  {
    id: "dosa",
    label: "Mysore Masala Dosa",
    tag: "South Indian",
    image: "/images/dishes/mysore-masala-dosa.jpg",
    accent: "rgba(198, 245, 106, 0.32)",
  },
  {
    id: "paneer",
    label: "Paneer Butter Masala",
    tag: "North Indian",
    image: "/images/dishes/paneer-butter-masala.jpg",
    accent: "rgba(234, 88, 12, 0.34)",
  },
  {
    id: "prawn",
    label: "Coastal Prawn Curry",
    tag: "Seafood",
    image: "/images/dishes/prawn-curry.jpg",
    accent: "rgba(251, 146, 60, 0.32)",
  },
  {
    id: "rasmalai",
    label: "Saffron Rasmalai",
    tag: "Dessert",
    image: "/images/dishes/rasmalai.jpg",
    accent: "rgba(253, 224, 71, 0.30)",
  },
  {
    id: "gulab",
    label: "Warm Gulab Jamun",
    tag: "Dessert",
    image: "/images/dishes/gulab-jamun.jpg",
    accent: "rgba(249, 115, 22, 0.32)",
  },
];

const AUTO_CYCLE_MS = 4500;

/**
 * Interactive 3D floating food showcase using verified studio photography,
 * pointer-responsive perspective tilt, orbiting mini dish medallions,
 * rising steam wisps, and smooth spring transitions.
 */
export function GenieHero3D() {
  const prefersReduced = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 130, damping: 18, mass: 0.6 });
  const springY = useSpring(rawY, { stiffness: 130, damping: 18, mass: 0.6 });

  const tiltY = useTransform(springX, [-0.5, 0.5], [-16, 16]);
  const tiltX = useTransform(springY, [-0.5, 0.5], [14, -14]);
  const plateShiftX = useTransform(springX, [-0.5, 0.5], [-12, 12]);
  const plateShiftY = useTransform(springY, [-0.5, 0.5], [-10, 10]);
  const orbitShiftX = useTransform(springX, [-0.5, 0.5], [16, -16]);
  const orbitShiftY = useTransform(springY, [-0.5, 0.5], [12, -12]);

  useEffect(() => {
    if (paused || prefersReduced) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % FEATURED_PLATES.length);
    }, AUTO_CYCLE_MS);
    return () => window.clearInterval(timer);
  }, [paused, prefersReduced]);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (prefersReduced) return;
      const rect = e.currentTarget.getBoundingClientRect();
      rawX.set(Math.max(-0.5, Math.min(0.5, (e.clientX - rect.left) / rect.width - 0.5)));
      rawY.set(Math.max(-0.5, Math.min(0.5, (e.clientY - rect.top) / rect.height - 0.5)));
    },
    [prefersReduced, rawX, rawY],
  );

  const handlePointerLeave = useCallback(() => {
    rawX.set(0);
    rawY.set(0);
    setPaused(false);
  }, [rawX, rawY]);

  const active = FEATURED_PLATES[activeIndex] ?? FEATURED_PLATES[0]!;
  const satellites = [
    {
      plate: FEATURED_PLATES[(activeIndex + 1) % FEATURED_PLATES.length]!,
      idx: (activeIndex + 1) % FEATURED_PLATES.length,
      posClass: "left-[2%] bottom-[22%] h-20 w-20 sm:h-24 sm:w-24",
      floatDur: 4.9,
      floatDist: 7,
      delay: 0.2,
    },
    {
      plate: FEATURED_PLATES[(activeIndex + 2) % FEATURED_PLATES.length]!,
      idx: (activeIndex + 2) % FEATURED_PLATES.length,
      posClass: "right-[2%] top-[24%] h-16 w-16 sm:h-20 sm:w-20",
      floatDur: 5.4,
      floatDist: 8,
      delay: 0.6,
    },
    {
      plate: FEATURED_PLATES[(activeIndex + 3) % FEATURED_PLATES.length]!,
      idx: (activeIndex + 3) % FEATURED_PLATES.length,
      posClass: "right-[12%] bottom-[16%] h-14 w-14 sm:h-16 sm:w-16",
      floatDur: 4.4,
      floatDist: 6,
      delay: 1.0,
    },
  ];

  return (
    <div
      className="relative mx-auto flex aspect-square w-full max-w-[460px] items-center justify-center select-none"
      style={{ perspective: "1200px" }}
      onMouseEnter={() => setPaused(true)}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-label="Interactive 3D food showcase"
    >
      {/* Dynamic glowing warm + lime aura synced to active dish */}
      <motion.div
        aria-hidden="true"
        animate={{ background: `radial-gradient(circle, ${active.accent} 0%, rgba(198,245,106,0.14) 42%, transparent 72%)` }}
        transition={{ duration: 0.6 }}
        className="animate-pulse-aura pointer-events-none absolute inset-4 rounded-full blur-2xl"
      />

      {/* Counter-rotating 3D depth rings */}
      <motion.div
        style={prefersReduced ? undefined : { x: orbitShiftX, y: orbitShiftY }}
        aria-hidden="true"
        className="pointer-events-none absolute inset-5 flex items-center justify-center"
      >
        <div className="orbit-ring-spin h-full w-full rounded-full border border-dashed border-lime-accent/30" />
      </motion.div>
      <motion.div
        style={prefersReduced ? undefined : { x: orbitShiftX, y: orbitShiftY }}
        aria-hidden="true"
        className="pointer-events-none absolute inset-11 flex items-center justify-center"
      >
        <div
          className="orbit-ring-reverse h-full w-full rounded-full border border-amber-400/25"
          style={{ transform: "rotateX(62deg)" }}
        />
      </motion.div>

      {/* Subtle golden & lime floating spice sparkles */}
      {!prefersReduced ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {[
            { top: "18%", left: "22%", size: "h-2 w-2", color: "bg-lime-accent", dur: 4.1, delay: 0 },
            { top: "28%", right: "24%", size: "h-1.5 w-1.5", color: "bg-amber-400", dur: 4.8, delay: 0.5 },
            { bottom: "26%", left: "26%", size: "h-1.5 w-1.5", color: "bg-white/80", dur: 3.9, delay: 1.0 },
            { bottom: "32%", right: "26%", size: "h-2 w-2", color: "bg-orange-400", dur: 5.2, delay: 0.3 },
            { top: "48%", left: "8%", size: "h-1.5 w-1.5", color: "bg-amber-300", dur: 4.5, delay: 0.8 },
          ].map((dot, i) => (
            <motion.span
              key={i}
              animate={{ y: [-7, 8, -7], opacity: [0.35, 0.95, 0.35], scale: [0.85, 1.15, 0.85] }}
              transition={{ duration: dot.dur, delay: dot.delay, repeat: Infinity, ease: "easeInOut" }}
              style={{ top: dot.top, left: dot.left, right: dot.right, bottom: dot.bottom }}
              className={`absolute rounded-full shadow-[0_0_12px_rgba(198,245,106,0.7)] ${dot.size} ${dot.color}`}
            />
          ))}
        </div>
      ) : null}

      {/* Main 3D tilted floating dish stage */}
      <motion.div
        style={
          prefersReduced
            ? undefined
            : {
                rotateX: tiltX,
                rotateY: tiltY,
                x: plateShiftX,
                y: plateShiftY,
                transformStyle: "preserve-3d",
              }
        }
        className="relative flex h-[66%] w-[66%] items-center justify-center"
      >
        {/* Rising translucent steam wisps above the hot plate */}
        {!prefersReduced ? (
          <div aria-hidden="true" className="pointer-events-none absolute -top-12 inset-x-0 flex justify-center gap-6">
            {[0, 1, 2].map((i) => (
              <motion.span
                key={i}
                animate={{
                  y: [16, -34],
                  opacity: [0, 0.42, 0],
                  scaleX: [0.8, 1.35, 1.6],
                  x: [0, i === 1 ? 6 : -6, i === 1 ? -4 : 5],
                }}
                transition={{
                  duration: 3.4,
                  delay: i * 1.1,
                  repeat: Infinity,
                  ease: "easeOut",
                }}
                className="h-14 w-5 rounded-full bg-gradient-to-t from-white/35 via-white/15 to-transparent blur-md"
              />
            ))}
          </div>
        ) : null}

        {/* Ground contact shadow under levitating dish */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-7 left-[10%] h-7 w-[80%] rounded-full bg-black/65 blur-xl"
        />

        {/* Real 3D dish medallion — click to cycle to next dish */}
        <button
          type="button"
          onClick={() => setActiveIndex((prev) => (prev + 1) % FEATURED_PLATES.length)}
          title="Click to see next signature dish"
          aria-label={`Currently showing ${active.label}. Click for next dish.`}
          className="group relative h-full w-full cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-accent"
          style={{ transform: "translateZ(36px)" }}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={active.id}
              initial={{ opacity: 0, scale: 0.82, rotate: -10 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              exit={{ opacity: 0, scale: 0.84, rotate: 10 }}
              transition={{ type: "spring", stiffness: 210, damping: 22 }}
              className="relative h-full w-full"
            >
              <div className={prefersReduced ? "h-full w-full" : "animate-hero-float h-full w-full"}>
                {/* Outer ceramic rim + subtle lime specular ring */}
                <div className="relative h-full w-full rounded-full border-2 border-lime-accent/65 bg-[#0f1622] p-2 shadow-[0_32px_70px_rgba(0,0,0,0.75),0_0_46px_rgba(198,245,106,0.22)] transition-transform duration-300 group-hover:scale-[1.03]">
                  <div className="relative h-full w-full overflow-hidden rounded-full ring-1 ring-white/20">
                    <img
                      src={active.image}
                      alt={active.label}
                      loading="eager"
                      className="h-full w-full object-cover object-center transition-transform duration-700 group-hover:scale-110"
                    />
                    {/* Glossy studio lighting reflection */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-full"
                      style={{
                        background:
                          "linear-gradient(142deg, rgba(255,255,255,0.22) 0%, transparent 32%, rgba(0,0,0,0.24) 100%)",
                      }}
                    />
                  </div>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </button>

        {/* Active dish pill tucked smoothly below the plate */}
        <motion.div
          style={{ transform: "translateZ(54px)" }}
          className="glass-panel pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-lime-accent/35 px-3.5 py-1 text-center shadow-xl"
        >
          <span className="text-[11px] font-semibold text-foreground">{active.label}</span>
          <span className="mx-1.5 text-muted">·</span>
          <span className="text-[10px] font-medium uppercase tracking-wider text-lime-accent">
            {active.tag}
          </span>
        </motion.div>
      </motion.div>

      {/* Orbiting clickable mini 3D dish medallions */}
      {satellites.map((sat) => (
        <motion.button
          key={sat.plate.id}
          type="button"
          onClick={() => setActiveIndex(sat.idx)}
          title={`Spotlight ${sat.plate.label}`}
          aria-label={`Switch hero dish to ${sat.plate.label}`}
          style={prefersReduced ? undefined : { x: orbitShiftX, y: orbitShiftY }}
          animate={
            prefersReduced
              ? undefined
              : { y: [-sat.floatDist, sat.floatDist, -sat.floatDist] }
          }
          transition={{
            duration: sat.floatDur,
            delay: sat.delay,
            repeat: Infinity,
            ease: "easeInOut",
          }}
          whileHover={{ scale: 1.12 }}
          whileTap={{ scale: 0.94 }}
          className={`absolute z-20 cursor-pointer overflow-hidden rounded-full border-2 border-white/25 bg-[#0f1622] p-0.5 shadow-[0_14px_34px_rgba(0,0,0,0.65)] transition-colors hover:border-lime-accent ${sat.posClass}`}
        >
          <img
            src={sat.plate.image}
            alt={sat.plate.label}
            loading="lazy"
            className="h-full w-full rounded-full object-cover"
          />
        </motion.button>
      ))}

      {/* Preserved 4 floating glassmorphic status chips */}
      <FloatingBadge
        duration={4.8}
        distance={7}
        className="glass-panel pointer-events-none absolute left-0 top-6 z-30 hidden items-center gap-2 rounded-full px-3.5 py-2 text-[11px] font-medium shadow-xl sm:flex"
      >
        <ShieldCheck className="h-3.5 w-3.5 text-lime-accent" />
        <span>TrustShield Verified</span>
      </FloatingBadge>

      <FloatingBadge
        duration={5.4}
        distance={9}
        delay={0.8}
        className="glass-panel pointer-events-none absolute right-0 top-10 z-30 hidden items-center gap-2 rounded-full px-3.5 py-2 text-[11px] font-medium shadow-xl sm:flex"
      >
        <Star className="h-3.5 w-3.5 fill-lime-accent text-lime-accent" />
        <span>4.9 Top Rated Picks</span>
      </FloatingBadge>

      <FloatingBadge
        duration={5.0}
        distance={7}
        delay={0.4}
        className="glass-panel pointer-events-none absolute bottom-6 left-1 z-30 hidden items-center gap-2 rounded-full px-3.5 py-2 text-[11px] font-medium shadow-xl sm:flex"
      >
        <Flame className="h-3.5 w-3.5 text-orange-400" />
        <span>Live Macro Estimates</span>
      </FloatingBadge>

      <FloatingBadge
        duration={4.2}
        distance={8}
        delay={1.2}
        className="glass-panel pointer-events-none absolute bottom-3 right-0 z-30 hidden items-center gap-2 rounded-full px-3.5 py-2 text-[11px] font-medium shadow-xl sm:flex"
      >
        <Sparkles className="h-3.5 w-3.5 text-lime-accent" />
        <span>English · Hinglish AI</span>
      </FloatingBadge>
    </div>
  );
}
