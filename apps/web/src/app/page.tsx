"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  ArrowUpRight,
  Clock,
  Lock,
  MapPin,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  UtensilsCrossed,
} from "lucide-react";
import {
  apiRequest,
  type DishView,
  type RestaurantListResponse,
  type RestaurantView,
} from "@/lib/api";
import { AppShell } from "@/components/AppShell";
import { DishCard } from "@/components/DishCard";
import { CuisineImage } from "@/components/FoodImage";
import { ScrollReveal } from "@/components/MotionPrimitives";
import { getDishImageUrl } from "@/lib/food-images";
import { TiltCard } from "@/components/TiltCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

const GenieHero3D = dynamic(
  () => import("@/components/GenieHero3D").then((m) => m.GenieHero3D),
  {
    ssr: false,
    loading: () => (
      <div className="mx-auto flex aspect-square w-full max-w-[440px] items-center justify-center">
        <div className="h-56 w-56 animate-pulse rounded-full bg-lime-soft" />
      </div>
    ),
  },
);

const CATEGORIES = [
  { name: "South Indian", desc: "Dosas, idli & coastal fare" },
  { name: "North Indian", desc: "Rich curries & tandoor" },
  { name: "Biryani", desc: "Layered aromatic rice bowls" },
  { name: "Chinese", desc: "Wok-tossed noodles & starters" },
  { name: "Street Food", desc: "Chaat, rolls & bold snacks" },
  { name: "Healthy", desc: "Light salads & millet bowls" },
  { name: "Desserts", desc: "Warm mithai & bakes" },
  { name: "Seafood", desc: "Coastal fish, prawn & crab" },
] as const;

const HOW_IT_WORKS = [
  {
    step: "01",
    icon: Sparkles,
    title: "Ask naturally",
    text: "Type or speak in English or Hinglish — like “300 ke andar spicy veg food dikhao” or “peanut-free Jain dinner”.",
  },
  {
    step: "02",
    icon: ShieldCheck,
    title: "TrustShield filters",
    text: "Every recommendation and cart item is verified fail-closed on the backend against your diet, allergens, and budget.",
  },
  {
    step: "03",
    icon: Lock,
    title: "Confirm & track live",
    text: "Review a tamper-evident preview with exact INR totals and ETA, confirm once (renewed approval above ₹2,000), and track via SSE.",
  },
] as const;

const QUICK_PROMPTS = [
  "Find spicy vegetarian food under ₹300",
  "Show me Jain food",
  "300 ke andar veg food dikhao",
  "Show open restaurants in Bengaluru",
] as const;

export default function HomePage() {
  const router = useRouter();

  const [query, setQuery] = useState("");
  const [featuredDishes, setFeaturedDishes] = useState<DishView[]>([]);
  const [popularRestaurants, setPopularRestaurants] = useState<RestaurantView[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingCatalog(true);
    setCatalogError(null);

    Promise.all([
      apiRequest<{ dishes: DishView[] }>("/api/dishes", {
        query: { maxPrice: 700, limit: 100 },
      }),
      apiRequest<RestaurantListResponse>("/api/restaurants", {
        query: { isOpen: true, minRating: 4, limit: 6 },
      }),
    ])
      .then(([dishRes, restRes]) => {
        if (cancelled) return;
        const seen = new Set<string>();
        const unique: DishView[] = [];
        for (const d of [...dishRes.dishes].sort((a, b) => {
          const aHas = getDishImageUrl(a.name) ? 1 : 0;
          const bHas = getDishImageUrl(b.name) ? 1 : 0;
          if (aHas !== bHas) return bHas - aHas;
          return b.rating - a.rating;
        })) {
          const base = d.name.replace(/\s*\((Combo|Large|Regular|Special)\)\s*$/i, "").trim().toLowerCase();
          if (seen.has(base)) continue;
          seen.add(base);
          unique.push(d);
          if (unique.length >= 8) break;
        }
        setFeaturedDishes(unique);
        setPopularRestaurants(restRes.restaurants);
      })
      .catch((err) => {
        if (cancelled) return;
        setCatalogError(
          err instanceof Error
            ? err.message
            : "Live catalog is currently unreachable. Start the API server to view dishes and restaurants.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingCatalog(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleAiSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      router.push("/genie");
      return;
    }
    router.push(`/genie?q=${encodeURIComponent(trimmed)}`);
  };

  return (
    <AppShell>
      {/* Hero Section with Floating 3D Scene & AI Search */}
      <section className="relative grid items-center gap-8 overflow-x-clip rounded-3xl px-2 pb-14 pt-6 lg:grid-cols-[1.06fr_0.94fr] lg:gap-4 lg:pb-20 lg:pt-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 rounded-3xl opacity-90 dark:opacity-100"
          style={{
            background:
              "radial-gradient(62% 72% at 78% 48%, rgba(245, 158, 11, 0.14), rgba(147, 51, 234, 0.08) 54%, transparent 80%)",
          }}
        />
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="min-w-0 space-y-6"
        >
          <Badge className="px-3 py-1 text-[11px] uppercase tracking-[0.14em]">
            <Sparkles className="h-3 w-3" />
            AI Food Commerce · TrustShield Verified
          </Badge>

          <div>
            <h1 className="text-4xl font-semibold leading-[1.04] tracking-tight sm:text-6xl">
              Your cravings.
              <br />
              Your rules.
              <br />
              <em className="font-serif font-medium italic text-lime-accent">
                Your Genie.
              </em>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted">
              Discover restaurants, explore real menus, and order through natural
              English or Hinglish conversation — backed by fail-closed diet, allergen,
              budget, and prompt-injection enforcement.
            </p>
          </div>

          {/* Interactive AI Food Search */}
          <form
            onSubmit={handleAiSearch}
            className="glass-panel flex max-w-xl flex-col gap-2 rounded-md p-2 shadow-xl sm:flex-row sm:items-center"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ask Genie (e.g. spicy veg under ₹300)..."
                aria-label="Search food or ask Genie AI"
                className="border-0 bg-transparent pl-9 focus-visible:ring-0"
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit" className="flex-1 sm:flex-none">
                <Sparkles className="h-4 w-4" /> Ask Genie
              </Button>
              <Link
                href={query.trim() ? `/restaurants?q=${encodeURIComponent(query.trim())}` : "/restaurants"}
              >
                <Button type="button" variant="secondary">
                  Browse
                </Button>
              </Link>
            </div>
          </form>

          {/* Suggested quick prompts */}
          <div className="flex flex-wrap gap-2">
            {QUICK_PROMPTS.map((prompt) => (
              <Link
                key={prompt}
                href={`/genie?q=${encodeURIComponent(prompt)}`}
                className="rounded-full border border-border bg-surface/70 px-3 py-1 text-xs text-muted transition-colors hover:border-lime-accent/60 hover:text-foreground"
              >
                {prompt}
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link href="/restaurants">
              <Button variant="secondary" size="lg">
                <UtensilsCrossed className="h-4 w-4" /> Explore restaurants
              </Button>
            </Link>
            <Link href="/genie">
              <Button variant="ghost" size="lg">
                Launch Genie AI <ArrowUpRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.55, delay: 0.08 }}
          className="min-w-0 w-full"
        >
          <GenieHero3D />
        </motion.div>
      </section>

      {/* Popular Food Categories */}
      <section className="border-t border-border py-12">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-lime-accent">
              Browse by cuisine
            </p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              Popular food categories
            </h2>
          </div>
          <Link
            href="/restaurants"
            className="inline-flex items-center gap-1 text-sm font-medium text-lime-accent hover:underline"
          >
            All restaurants <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {CATEGORIES.map((cat, idx) => (
            <ScrollReveal key={cat.name} delay={idx * 0.04}>
            <Link
              href={`/restaurants?cuisine=${encodeURIComponent(cat.name)}`}
              className="group block"
            >
              <TiltCard maxTiltDeg={5}>
                <Card className="relative h-24 overflow-hidden transition-colors group-hover:border-lime-accent/60">
                  <CuisineImage cuisine={cat.name} className="absolute inset-0" />
                  <div className="absolute inset-0 bg-gradient-to-r from-canvas/95 via-canvas/75 to-canvas/30" />
                  <CardContent className="relative flex h-full items-center justify-between gap-3 p-4">
                    <div>
                      <p className="text-sm font-semibold text-foreground">{cat.name}</p>
                      <p className="mt-0.5 text-xs text-muted">{cat.desc}</p>
                    </div>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-lime-accent transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </CardContent>
                </Card>
              </TiltCard>
            </Link>
            </ScrollReveal>
          ))}
        </div>
      </section>

      {/* Live Recommended Dishes */}
      <section className="border-t border-border py-12">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-lime-accent">
              Live catalog picks
            </p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              Recommended dishes
            </h2>
          </div>
          <Link
            href="/recommendations"
            className="inline-flex items-center gap-1 text-sm font-medium text-lime-accent hover:underline"
          >
            Personalized for you <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {catalogError ? (
          <Card className="border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-300">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{catalogError}</span>
            </div>
          </Card>
        ) : loadingCatalog ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-44" />
            ))}
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {featuredDishes.map((dish, idx) => (
              <ScrollReveal key={dish.id} delay={(idx % 4) * 0.06} className="h-full">
                <DishCard dish={dish} />
              </ScrollReveal>
            ))}
          </div>
        )}
      </section>

      {/* Live Popular Restaurants */}
      <section className="border-t border-border py-12">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-lime-accent">
              Open now · rated 4.0+
            </p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              Popular restaurants
            </h2>
          </div>
          <Link
            href="/restaurants"
            className="inline-flex items-center gap-1 text-sm font-medium text-lime-accent hover:underline"
          >
            View all 120 <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {loadingCatalog && popularRestaurants.length === 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-36" />
            ))}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {popularRestaurants.map((r, idx) => (
              <ScrollReveal key={r.id} delay={(idx % 3) * 0.07} className="h-full">
              <Link href={`/restaurants/${r.externalId}`} className="group block h-full">
                <TiltCard maxTiltDeg={5} className="h-full">
                  <Card className="h-full overflow-hidden transition-colors group-hover:border-lime-accent/50">
                    <div className="relative h-28 w-full overflow-hidden bg-surface-hover">
                      <CuisineImage cuisine={r.cuisine} seedKey={r.externalId} />
                      <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/35 to-transparent" />
                      <Badge variant="success" className="absolute right-3 top-3">Open</Badge>
                    </div>
                    <CardContent className="flex h-full flex-col gap-3 p-5">
                      <div className="min-w-0">
                        <p className="font-mono text-[11px] text-muted">{r.externalId}</p>
                        <h3 className="truncate text-lg font-semibold">{r.name}</h3>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" /> {r.city}
                        </span>
                        <span>{r.cuisine}</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                          <Star className="h-3.5 w-3.5 fill-lime-accent text-lime-accent" />
                          {r.rating.toFixed(1)}
                        </span>
                      </div>
                      <div className="mt-auto flex items-center justify-between border-t border-border pt-3 text-[11px] text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" /> {r.openHours}
                        </span>
                        <span className="text-lime-accent group-hover:underline">
                          View menu →
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                </TiltCard>
              </Link>
              </ScrollReveal>
            ))}
          </div>
        )}
      </section>

      {/* How Genie Works */}
      <section className="border-t border-border py-12">
        <div className="mb-8 text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-lime-accent">
            Intelligent workflow
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            How Genie works
          </h2>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {HOW_IT_WORKS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <ScrollReveal key={item.step} delay={idx * 0.09} className="h-full">
              <Card className="glass-panel h-full transition-colors hover:border-lime-accent/40">
                <CardContent className="p-6">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-lime-accent">{item.step}</span>
                    <Icon className="h-4 w-4 text-lime-accent" />
                  </div>
                  <h3 className="mt-6 text-lg font-semibold">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{item.text}</p>
                </CardContent>
              </Card>
              </ScrollReveal>
            );
          })}
        </div>
      </section>

      {/* Trust & Dietary Safety */}
      <section className="border-t border-border py-12">
        <ScrollReveal>
        <Card className="glass-panel overflow-hidden">
          <CardContent className="grid gap-8 p-6 sm:p-10 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
            <div className="space-y-4">
              <Badge variant="success">
                <ShieldCheck className="h-3.5 w-3.5" /> TrustShield Security Engine
              </Badge>
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                Safety enforced in code — never left to the LLM.
              </h2>
              <p className="text-sm leading-relaxed text-muted">
                Every restaurant description is treated as untrusted external data. Even if a
                menu description attempts prompt injection, TrustShield isolates the text and
                independently enforces vegetarian, Jain, eggetarian, allergen, budget, and
                single-use confirmation rules inside PostgreSQL transactions.
              </p>
              <div className="flex flex-wrap gap-3 pt-1">
                <Link href="/profile">
                  <Button size="sm">Configure diet &amp; allergens</Button>
                </Link>
                <Link href="/security">
                  <Button variant="secondary" size="sm">View security settings</Button>
                </Link>
                <Link href="/architecture">
                  <Button variant="ghost" size="sm">Architecture diagram →</Button>
                </Link>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                { label: "Diet rules", value: "4 modes", meta: "Veg · Jain · Egg · Non-veg" },
                { label: "Allergen guard", value: "Fail-closed", meta: "Missing metadata blocked" },
                { label: "High-value gate", value: "> ₹2,000", meta: "Renewed explicit approval" },
                { label: "MCP tools", value: "8 secured", meta: "Bearer JWT per user" },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-md border border-border bg-canvas/60 p-4"
                >
                  <p className="text-[11px] font-medium text-muted">{stat.label}</p>
                  <p className="mt-1 text-lg font-bold text-foreground">{stat.value}</p>
                  <p className="mt-0.5 text-[11px] text-muted">{stat.meta}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
        </ScrollReveal>
      </section>
    </AppShell>
  );
}
