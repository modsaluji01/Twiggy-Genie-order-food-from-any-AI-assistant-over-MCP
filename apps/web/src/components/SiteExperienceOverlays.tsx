"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Sparkles } from "lucide-react";

const INTRO_SESSION_KEY = "twiggy_intro_played_v1";

function routeLabel(pathname: string): string {
  if (pathname === "/") return "Home";
  if (pathname.startsWith("/restaurants/")) return "Kitchen Menu";
  if (pathname.startsWith("/restaurants")) return "Discover";
  if (pathname.startsWith("/dishes/")) return "Dish Details";
  if (pathname.startsWith("/recommendations")) return "For You";
  if (pathname.startsWith("/genie")) return "Genie AI";
  if (pathname.startsWith("/groups")) return "Group Orders";
  if (pathname.startsWith("/orders/")) return "Live Tracking";
  if (pathname.startsWith("/orders")) return "Orders";
  if (pathname.startsWith("/dashboard")) return "Dashboard";
  if (pathname.startsWith("/cart")) return "Your Cart";
  if (pathname.startsWith("/preview")) return "Order Preview";
  if (pathname.startsWith("/profile")) return "Profile";
  if (pathname.startsWith("/security")) return "TrustShield";
  if (pathname.startsWith("/login")) return "Log in";
  if (pathname.startsWith("/signup")) return "Sign up";
  return "Twiggy Genie";
}

/**
 * 1. Cinematic opening splash (plays once per browser session, click to skip).
 * 2. Kinetic route-transition laser sweep + floating destination pill on nav clicks.
 * 3. Subtle GPU-accelerated cursor ambient lime glow on desktop pointers.
 */
export function SiteExperienceOverlays() {
  const pathname = usePathname();
  const prefersReduced = useReducedMotion();

  const [showIntro, setShowIntro] = useState(false);
  const [navPulse, setNavPulse] = useState<{ key: number; label: string } | null>(null);
  const prevPathRef = useRef<string | null>(null);
  const cursorRef = useRef<HTMLDivElement | null>(null);

  // Opening cinematic splash — once per session
  useEffect(() => {
    if (prefersReduced || typeof window === "undefined") return;
    if (window.sessionStorage.getItem(INTRO_SESSION_KEY)) return;
    window.sessionStorage.setItem(INTRO_SESSION_KEY, "1");
    setShowIntro(true);
    const timer = window.setTimeout(() => setShowIntro(false), 1650);
    return () => window.clearTimeout(timer);
  }, [prefersReduced]);

  // Kinetic transition pulse every time user clicks Discover, For You, Genie AI, etc.
  useEffect(() => {
    if (prefersReduced) return;
    if (prevPathRef.current === null) {
      prevPathRef.current = pathname;
      return;
    }
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      const key = Date.now();
      setNavPulse({ key, label: routeLabel(pathname) });
      const timer = window.setTimeout(() => {
        setNavPulse((curr) => (curr?.key === key ? null : curr));
      }, 640);
      return () => window.clearTimeout(timer);
    }
  }, [pathname, prefersReduced]);

  // Subtle zero-rerender mouse ambient lime glow on desktop
  useEffect(() => {
    if (prefersReduced || typeof window === "undefined") return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    const onMove = (e: PointerEvent) => {
      if (!cursorRef.current) return;
      cursorRef.current.style.transform = `translate3d(${e.clientX - 220}px, ${e.clientY - 220}px, 0)`;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [prefersReduced]);

  return (
    <>
      {/* Ambient cursor spotlight (desktop dark mode sheen) */}
      {!prefersReduced ? (
        <div
          ref={cursorRef}
          aria-hidden="true"
          className="pointer-events-none fixed left-0 top-0 z-0 hidden h-[440px] w-[440px] rounded-full opacity-25 blur-3xl transition-transform duration-150 ease-out dark:block"
          style={{
            background:
              "radial-gradient(circle, rgba(198,245,106,0.28) 0%, rgba(245,158,11,0.08) 40%, transparent 72%)",
            willChange: "transform",
          }}
        />
      ) : null}

      {/* Cinematic Opening Split-Curtain Intro */}
      <AnimatePresence>
        {showIntro ? (
          <motion.div
            key="twiggy-intro"
            role="presentation"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.35, delay: 0.1 } }}
            onClick={() => setShowIntro(false)}
            className="fixed inset-0 z-[100] flex cursor-pointer items-center justify-center overflow-hidden"
          >
            {/* Top & bottom cinematic shutter curtains */}
            <motion.div
              initial={{ y: "0%" }}
              exit={{ y: "-100%" }}
              transition={{ duration: 0.48, ease: [0.76, 0, 0.24, 1] }}
              className="absolute inset-x-0 top-0 h-1/2 bg-[#070b12]"
            />
            <motion.div
              initial={{ y: "0%" }}
              exit={{ y: "100%" }}
              transition={{ duration: 0.48, ease: [0.76, 0, 0.24, 1] }}
              className="absolute inset-x-0 bottom-0 h-1/2 bg-[#070b12]"
            />

            {/* Glowing emblem + tagline */}
            <motion.div
              initial={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.18 }}
              transition={{ duration: 0.32 }}
              className="relative z-10 flex flex-col items-center gap-4 px-6 text-center"
            >
              <div className="relative grid h-24 w-24 place-items-center">
                <motion.span
                  initial={{ scale: 0.5, opacity: 0 }}
                  animate={{ scale: [0.5, 1.85], opacity: [0.85, 0] }}
                  transition={{ duration: 1.15, ease: "easeOut" }}
                  className="absolute inset-0 rounded-full border-2 border-[#c6f56a]"
                />
                <motion.span
                  initial={{ scale: 0.5, opacity: 0 }}
                  animate={{ scale: [0.5, 1.45], opacity: [0.65, 0] }}
                  transition={{ duration: 1.15, delay: 0.18, ease: "easeOut" }}
                  className="absolute inset-0 rounded-full border border-amber-400"
                />
                <motion.div
                  initial={{ scale: 0, rotate: -140 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 220, damping: 16 }}
                  className="grid h-20 w-20 place-items-center rounded-2xl bg-[#c6f56a] font-serif text-4xl font-bold text-[#0b1018] shadow-[0_0_60px_rgba(198,245,106,0.75)]"
                >
                  G
                </motion.div>
              </div>

              <motion.h1
                initial={{ opacity: 0, y: 18, letterSpacing: "0.28em" }}
                animate={{ opacity: 1, y: 0, letterSpacing: "0.06em" }}
                transition={{ duration: 0.5, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
                className="text-3xl font-bold text-white sm:text-5xl"
              >
                twiggy<span className="font-light text-[#c6f56a]">genie</span>
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.48 }}
                className="font-serif text-sm italic tracking-wide text-white/70 sm:text-base"
              >
                Your cravings. Your rules. Your Genie.
              </motion.p>

              {/* Loading sweep hairline */}
              <div className="mt-2 h-0.5 w-40 overflow-hidden rounded-full bg-white/15">
                <motion.div
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 1.25, ease: [0.22, 1, 0.36, 1] }}
                  style={{ originX: 0 }}
                  className="h-full w-full bg-gradient-to-r from-[#c6f56a] to-amber-400"
                />
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Route Navigation Kinetic Laser Sweep + Floating Destination Pill */}
      <AnimatePresence>
        {navPulse ? (
          <React.Fragment key={navPulse.key}>
            <motion.div
              aria-hidden="true"
              initial={{ x: "-100%", opacity: 1 }}
              animate={{ x: "100%", opacity: [1, 1, 0] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.56, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-none fixed inset-x-0 top-0 z-[75] h-[3px] bg-gradient-to-r from-transparent via-[#c6f56a] to-amber-400 shadow-[0_0_22px_rgba(198,245,106,0.95)]"
            />
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0, y: -16, scale: 0.86 }}
              animate={{ opacity: [0, 1, 1, 0], y: [-16, 0, 0, -10], scale: [0.86, 1.04, 1, 0.92] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.62, times: [0, 0.25, 0.65, 1], ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-none fixed left-1/2 top-20 z-[75] -translate-x-1/2 rounded-full border border-[#c6f56a]/50 bg-[#0b1018]/90 px-4 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-[#c6f56a] shadow-[0_12px_36px_rgba(0,0,0,0.65)] backdrop-blur-md"
            >
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3 w-3" />
                {navPulse.label}
              </span>
            </motion.div>
          </React.Fragment>
        ) : null}
      </AnimatePresence>
    </>
  );
}
