"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useScroll, useSpring } from "framer-motion";
import {
  Menu,
  Moon,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  User,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth, useCart, useTheme } from "./providers";
import { useOrderEffects } from "./OrderEffectsProvider";
import { LiveCartDrawer } from "./LiveCartDrawer";
import { Button } from "./ui/button";

const NAV_LINKS = [
  { href: "/restaurants", label: "Discover" },
  { href: "/recommendations", label: "For You" },
  { href: "/genie", label: "Genie AI" },
  { href: "/groups", label: "Groups" },
  { href: "/orders", label: "Orders" },
  { href: "/dashboard", label: "Dashboard" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const { user } = useAuth();
  const { cart, setDrawerOpen } = useCart();
  const { cartPulseTick } = useOrderEffects();
  const [mobileOpen, setMobileOpen] = useState(false);

  const { scrollYProgress } = useScroll();
  const smoothScroll = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 26,
    restDelta: 0.001,
  });

  const itemCount =
    cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip">
      <header className="sticky top-0 z-40 border-b border-border bg-navy/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-lime-accent font-serif text-lg font-bold text-lime-ink">
                G
              </span>
              <span>
                twiggy<span className="font-normal text-muted">genie</span>
              </span>
            </Link>

            <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
              {NAV_LINKS.map((link) => {
                const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={cn(
                      "relative rounded-sm px-3 py-1.5 text-sm font-medium transition-colors",
                      active
                        ? "text-lime-accent"
                        : "text-muted hover:text-foreground",
                    )}
                  >
                    {active ? (
                      <motion.span
                        layoutId="nav-active-pill"
                        transition={{ type: "spring", stiffness: 380, damping: 30 }}
                        className="absolute inset-0 -z-10 rounded-sm border border-lime-accent/35 bg-lime-soft shadow-[0_0_18px_rgba(198,245,106,0.18)]"
                      />
                    ) : null}
                    {link.href === "/genie" ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5" />
                        {link.label}
                      </span>
                    ) : (
                      link.label
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            <motion.div
              key={cartPulseTick}
              initial={cartPulseTick > 0 ? { scale: 1.24 } : false}
              animate={{ scale: 1 }}
              transition={{ type: "spring", stiffness: 360, damping: 16 }}
              className="relative"
            >
              {cartPulseTick > 0 ? (
                <motion.span
                  aria-hidden="true"
                  initial={{ scale: 0.85, opacity: 0.9 }}
                  animate={{ scale: 1.9, opacity: 0 }}
                  transition={{ duration: 0.55, ease: "easeOut" }}
                  className="pointer-events-none absolute inset-0 rounded-md border-2 border-lime-accent"
                />
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                data-cart-target="true"
                onClick={() => setDrawerOpen(true)}
                aria-label={`Open live cart (${itemCount} items)`}
              >
                <ShoppingBag className="h-4 w-4" />
                <span className="hidden sm:inline">Cart</span>
                {itemCount > 0 ? (
                  <motion.span
                    key={itemCount}
                    initial={{ scale: 0.5 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 420, damping: 18 }}
                    className="grid h-5 min-w-[20px] place-items-center rounded-full bg-lime-accent px-1.5 text-[11px] font-bold text-lime-ink"
                  >
                    {itemCount}
                  </motion.span>
                ) : null}
              </Button>
            </motion.div>

            {user ? (
              <div className="hidden items-center gap-1.5 sm:flex">
                <Link href="/profile">
                  <Button variant="ghost" size="sm">
                    <User className="h-4 w-4" />
                    <span className="max-w-[110px] truncate">{user.name}</span>
                  </Button>
                </Link>
                <Link href="/security" aria-label="Security settings">
                  <Button variant="ghost" size="icon">
                    <ShieldCheck className="h-4 w-4" />
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="hidden items-center gap-2 sm:flex">
                <Link href="/login">
                  <Button variant="ghost" size="sm">
                    Log in
                  </Button>
                </Link>
                <Link href="/signup">
                  <Button size="sm">Sign up</Button>
                </Link>
              </div>
            )}

            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
          </div>
        </div>

        {/* Accessible Mobile Navigation Drawer */}
        <AnimatePresence>
          {mobileOpen ? (
            <motion.nav
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden border-t border-border bg-navy md:hidden"
              aria-label="Mobile navigation"
            >
              <div className="flex flex-col gap-1 p-4">
                {NAV_LINKS.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={() => setMobileOpen(false)}
                    className="rounded-sm px-3 py-2 text-sm font-medium text-foreground hover:bg-surface-hover"
                  >
                    {link.label}
                  </Link>
                ))}
                <Link
                  href="/cart"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-sm px-3 py-2 text-sm font-medium text-foreground hover:bg-surface-hover"
                >
                  Shopping Cart ({itemCount})
                </Link>
                <Link
                  href="/profile"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-sm px-3 py-2 text-sm font-medium text-foreground hover:bg-surface-hover"
                >
                  Profile & Preferences
                </Link>
                <Link
                  href="/security"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-sm px-3 py-2 text-sm font-medium text-foreground hover:bg-surface-hover"
                >
                  Security Settings
                </Link>
                {!user ? (
                  <div className="mt-2 flex gap-2 border-t border-border pt-3">
                    <Link href="/login" className="flex-1" onClick={() => setMobileOpen(false)}>
                      <Button variant="secondary" className="w-full">
                        Log in
                      </Button>
                    </Link>
                    <Link href="/signup" className="flex-1" onClick={() => setMobileOpen(false)}>
                      <Button className="w-full">Sign up</Button>
                    </Link>
                  </div>
                ) : null}
              </div>
            </motion.nav>
          ) : null}
        </AnimatePresence>
        {/* Scroll progress hairline */}
        <motion.div
          aria-hidden="true"
          style={{ scaleX: smoothScroll, transformOrigin: "0% 50%" }}
          className="h-[2px] w-full bg-gradient-to-r from-lime-accent/60 via-lime-accent to-amber-400"
        />
      </header>

      <motion.main
        key={pathname}
        id="main-content"
        initial={{ opacity: 0, y: 16, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6"
      >
        {children}
      </motion.main>

      <footer className="border-t border-border bg-navy/50 py-10">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 text-xs text-muted sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-bold text-foreground">
              <span className="grid h-6 w-6 place-items-center rounded-md bg-lime-accent font-serif text-sm text-lime-ink">
                G
              </span>
              twiggy<span className="font-normal text-muted">genie</span>
            </div>
            <p className="leading-relaxed">
              Your cravings. Your rules. Your Genie. AI food commerce backed by
              fail-closed dietary &amp; confirmation security.
            </p>
          </div>
          <div className="space-y-2">
            <p className="font-semibold uppercase tracking-wider text-foreground">Explore</p>
            <div className="flex flex-col gap-1.5">
              <Link href="/restaurants" className="hover:text-foreground">Restaurants &amp; Dishes</Link>
              <Link href="/recommendations" className="hover:text-foreground">For You</Link>
              <Link href="/groups" className="hover:text-foreground">Group Orders</Link>
              <Link href="/architecture" className="hover:text-foreground">Architecture Diagram</Link>
            </div>
          </div>
          <div className="space-y-2">
            <p className="font-semibold uppercase tracking-wider text-foreground">Assistant</p>
            <div className="flex flex-col gap-1.5">
              <Link href="/genie" className="hover:text-foreground">Genie AI Chat</Link>
              <Link href="/orders" className="hover:text-foreground">Order Tracking</Link>
              <Link href="/profile" className="hover:text-foreground">Diet &amp; Allergens</Link>
            </div>
          </div>
          <div className="space-y-2">
            <p className="font-semibold uppercase tracking-wider text-foreground">Trust &amp; Safety</p>
            <p className="leading-relaxed">
              Fail-closed diet &amp; allergen checks · Single-use order confirmation ·
              Prompt-injection isolation on untrusted restaurant text.
            </p>
          </div>
        </div>
        <div className="mx-auto mt-8 flex max-w-7xl flex-col items-center justify-between gap-2 border-t border-border px-4 pt-5 text-[11px] text-muted sm:flex-row sm:px-6">
          <span>TWIGGY GENIE · TRUSTSHIELD ENABLED</span>
          <span>6 launch cities · 120 restaurants · 3,000 verified dishes</span>
        </div>
      </footer>

      <LiveCartDrawer />
    </div>
  );
}
