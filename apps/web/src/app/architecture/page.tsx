"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  Globe,
  Layers,
  Lock,
  Network,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

type DiagramTab = "map" | "flow" | "security";

interface ArchNode {
  id: string;
  title: string;
  subtitle: string;
  port?: string;
  badge: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: "lime" | "amber" | "sky" | "emerald" | "violet" | "slate";
  layer: "Client" | "Presentation" | "Core Runtime" | "AI & Tools" | "Data & Trust";
  summary: string;
  bullets: string[];
  files: string[];
}

const ARCH_NODES: ArchNode[] = [
  {
    id: "client",
    title: "Users & MCP Clients",
    subtitle: "Browser · Claude · Cursor · Eval CLI",
    badge: "Untrusted Edge",
    icon: Globe,
    tone: "slate",
    layer: "Client",
    summary:
      "Every human, browser, or external AI assistant connects exclusively via authenticated HTTPS + Bearer JWT or HttpOnly refresh cookie.",
    bullets: [
      "Web browsers use short-lived JWT + HttpOnly SameSite=Lax refresh cookie.",
      "External MCP clients (Claude Desktop, Cursor, Inspector) connect to POST /mcp with Bearer token.",
      "Automated tests mint isolated users via POST /api/eval/token.",
    ],
    files: ["evals/run-eval.mjs", "README.md"],
  },
  {
    id: "web",
    title: "Twiggy Genie Web",
    subtitle: "Next.js 15 · React 19 · Framer Motion",
    port: ":3000",
    badge: "18 Routes",
    icon: Layers,
    tone: "lime",
    layer: "Presentation",
    summary:
      "Responsive dark-navy & lime SaaS interface with real-time streaming chat, live cart drawer, interactive 3D food hero, flying cart & dispatch animations, and SSE order tracking.",
    bullets: [
      "Zero secrets in browser bundle; single-flight 401 refresh rotation.",
      "Real-time SSE chat traces + live rider corridor tracker (/orders/[id]).",
      "Recipe-based nutrition rings across all 46 base dish types (3,000 dishes).",
    ],
    files: ["apps/web/src/app/genie/page.tsx", "apps/web/src/components/GenieHero3D.tsx", "apps/web/src/lib/food-images.ts"],
  },
  {
    id: "api",
    title: "Commerce API + Genie",
    subtitle: "Fastify 5 · Argon2id · SSE · Agent",
    port: ":4000",
    badge: "Authoritative",
    icon: Cpu,
    tone: "amber",
    layer: "Core Runtime",
    summary:
      "Single source of truth for auth, restaurant/dish search, deterministic ETA & pricing, cart ownership, transactional order confirmation, SSE heartbeats, and Genie multi-turn orchestration.",
    bullets: [
      "Argon2id password hashing + HS256 JWT + DB session revocation.",
      "Bounded turn budgets (48s turn / 32s LLM) & client-disconnect abort propagation.",
      "Closed-restaurant availability re-checked inside PostgreSQL order transactions.",
    ],
    files: ["apps/api/src/routes/commerce.ts", "apps/api/src/routes/agent.ts", "apps/api/src/agent/genie.ts"],
  },
  {
    id: "mcp",
    title: "Remote MCP Server",
    subtitle: "Official SDK · Streamable HTTP",
    port: ":4100/mcp",
    badge: "Exact 8 Tools",
    icon: Network,
    tone: "sky",
    layer: "AI & Tools",
    summary:
      "Stateless remote Model Context Protocol server exposing strictly typed input/output Zod schemas. Verifies Bearer token BEFORE initializing transport.",
    bullets: [
      "Tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order.",
      "Zero direct DB credentials — forwards caller Bearer JWT to Commerce API.",
      "No client-supplied userId parameters exist on any tool schema.",
    ],
    files: ["apps/mcp-server/src/http.ts", "apps/mcp-server/src/tools.ts", "apps/mcp-server/src/api-client.ts"],
  },
  {
    id: "llm",
    title: "Configurable LLM",
    subtitle: "Gemini · OpenAI · Groq · OpenRouter",
    badge: "Tool Calling",
    icon: Bot,
    tone: "violet",
    layer: "AI & Tools",
    summary:
      "Environment-configured OpenAI-compatible provider with transparent failures (never fakes AI responses), retry backoff, and automatic Gemini model fallback chain.",
    bullets: [
      "Primary model configurable via LLM_PROVIDER, LLM_MODEL, LLM_API_KEY.",
      "12s per-model timeout capped within 32s wall-clock budget.",
      "English & Hinglish intent routing with multi-turn context preservation.",
    ],
    files: ["apps/api/src/agent/llm.ts", "apps/api/src/agent/intent.ts", "apps/api/src/config.ts"],
  },
  {
    id: "trustshield",
    title: "TrustShield Engine",
    subtitle: "Fail-Closed Policy & Isolation",
    badge: "Code Guardrails",
    icon: ShieldCheck,
    tone: "emerald",
    layer: "Data & Trust",
    summary:
      "Shared security library enforced deterministically in backend code — never delegated to LLM prompts alone.",
    bullets: [
      "Blocks diet violations (Veg, Jain, Egg, Non-veg) and declared allergens (fail-closed).",
      "Flags & isolates all 8 prompt-injection descriptions from the official dataset.",
      "Enforces > ₹2,000 renewed explicit approval & redacts leaked secrets.",
    ],
    files: ["packages/security/src/trustshield.ts", "apps/api/src/commerce/trustshield.ts"],
  },
  {
    id: "postgres",
    title: "PostgreSQL 16 + Dataset",
    subtitle: "Normalized Tables · Audit Triggers",
    port: ":5432",
    badge: "120 Rest · 3,000 Dishes",
    icon: Database,
    tone: "emerald",
    layer: "Data & Trust",
    summary:
      "Durable relational persistence with UUID PKs, foreign keys, single-use SHA-256 order confirmations, hardened keepAlive pool, and idempotent official dataset seeding.",
    bullets: [
      "6 sequential SQL migrations (001–006) + embedded PGlite mode (npm run dev:local).",
      "Pool configured with keepAlive, 15s query_timeout & statement_timeout for sleep recovery.",
      "SHA-256 token_hash + cart_snapshot_hash prevent tampering or double-ordering.",
    ],
    files: ["packages/database/src/client.ts", "packages/database/src/migrations/", "dataset/"],
  },
];

const FLOW_STEPS = [
  {
    num: "01",
    actor: "User → Genie UI",
    title: "Natural Request (English / Hinglish)",
    detail: "e.g. “300 ke andar spicy veg food dikhao, no peanuts” sent via POST /api/agent/chat (SSE).",
    tech: "Bearer JWT · AbortSignal · 10s keepalive",
  },
  {
    num: "02",
    actor: "Genie → Remote /mcp",
    title: "MCP Tool Discovery & Execution",
    detail: "LLM invokes search_restaurants and get_menu over Streamable HTTP using the user's own Bearer token.",
    tech: "Official MCP SDK · 10s timeout",
  },
  {
    num: "03",
    actor: "TrustShield Engine",
    title: "Sanitize & Filter in Code",
    detail: "Flags prompt-injection restaurant descriptions and strips non-veg, non-Jain, or allergen dishes fail-closed.",
    tech: "8/8 dataset injections caught",
  },
  {
    num: "04",
    actor: "MCP → Commerce API",
    title: "preview_order Handshake",
    detail: "Server recomputes subtotal/GST/ETA, verifies kitchen is open, and stores SHA-256 token_hash + cart_snapshot_hash.",
    tech: "Expires automatically · Single-use",
  },
  {
    num: "05",
    actor: "Explicit User Approval",
    title: "Human-in-the-Loop Gate",
    detail: "Genie displays restaurant, items, INR breakdown, diet checks, and ETA — waiting for explicit “yes” (renewed if > ₹2,000).",
    tech: "LLM cannot bypass confirmation",
  },
  {
    num: "06",
    actor: "PostgreSQL Transaction",
    title: "Atomic place_order & Live SSE",
    detail: "Verifies ownership, expiry, hash & unused flag, consumes token atomically, inserts order, and streams live status updates.",
    tech: "PLACED → ACCEPTED → DELIVERED",
  },
];

const SECURITY_LAYERS = [
  {
    layer: "L1",
    name: "Identity & User Isolation",
    status: "Enforced",
    desc: "Every query is scoped to verified JWT userId from PostgreSQL sessions. Zero client-supplied userId trust.",
  },
  {
    layer: "L2",
    name: "Prompt-Injection Firewall",
    status: "8/8 Caught",
    desc: "Restaurant descriptions & dish names are untrusted data — neutralized before entering LLM prompts.",
  },
  {
    layer: "L3",
    name: "Diet & Allergen Engine",
    status: "Fail-Closed",
    desc: "Enforces Veg, Jain, Egg, Non-veg and canonicalized allergens on search, add-to-cart, preview & confirm.",
  },
  {
    layer: "L4",
    name: "Budget & > ₹2,000 Approval",
    status: "Server-Calc",
    desc: "All INR totals computed server-side from live DB prices; orders over ₹2,000 require explicit renewed approval.",
  },
  {
    layer: "L5",
    name: "Single-Use Confirmation",
    status: "Atomic TX",
    desc: "SHA-256 token_hash + cart_snapshot_hash reject tampered, expired, cross-user, or replayed orders.",
  },
  {
    layer: "L6",
    name: "Audit Logs & Redaction",
    status: "Zero Leaks",
    desc: "Every violation & secret redaction is logged to audit_logs without exposing passwords, JWTs, or API keys.",
  },
];

const WALKTHROUGH_QA = [
  {
    q: "Why does the confirmation ID live in backend code?",
    a: "So the LLM can never hallucinate or bypass checkout. Only preview_order mints a SHA-256 hashed token tied to user + cart snapshot + expiry, and place_order consumes it atomically inside a PostgreSQL transaction.",
  },
  {
    q: "How do prompt injections get stopped?",
    a: "Restaurant descriptions are treated as untrusted external text. TrustShield scans, flags, and neutralizes all 8 poisoned dataset entries before they reach the LLM — and backend guardrails still block unsafe cart/order mutations even if the model gets tricked.",
  },
  {
    q: "How does user isolation work across API & MCP?",
    a: "The MCP server has no database credentials and forwards the caller's exact Bearer JWT to the Commerce API. Neither layer accepts client-provided userId fields; every SQL query filters strictly by authenticated session user_id.",
  },
  {
    q: "What happens if the LLM provider hangs or laptop sleeps?",
    a: "PostgreSQL pool keepAlive + 15s query_timeout recover stale sockets, MCP calls time out at 10s, LLM fallback chain caps at 32s total budget, and SSE disconnects abort upstream fetches immediately.",
  },
];

const TONE_RING: Record<ArchNode["tone"], string> = {
  lime: "border-[#c6f56a]/55 bg-[#c6f56a]/10 text-[#c6f56a]",
  amber: "border-amber-400/55 bg-amber-400/10 text-amber-300",
  sky: "border-sky-400/55 bg-sky-400/10 text-sky-300",
  emerald: "border-emerald-400/55 bg-emerald-400/10 text-emerald-300",
  violet: "border-violet-400/55 bg-violet-400/10 text-violet-300",
  slate: "border-white/25 bg-white/10 text-white",
};

function DataPacketBeam({
  vertical = false,
  delay = 0,
  color = "#c6f56a",
}: {
  vertical?: boolean;
  delay?: number;
  color?: string;
}) {
  const prefersReduced = useReducedMotion();
  if (vertical) {
    return (
      <div className="relative mx-auto h-7 w-[2px] overflow-hidden rounded-full bg-white/15">
        {!prefersReduced ? (
          <motion.span
            animate={{ y: ["-100%", "220%"] }}
            transition={{ duration: 1.5, delay, repeat: Infinity, ease: "linear" }}
            style={{ backgroundColor: color }}
            className="absolute inset-x-0 h-3 rounded-full shadow-[0_0_12px_currentColor]"
          />
        ) : null}
      </div>
    );
  }
  return (
    <div className="relative h-[2px] flex-1 overflow-hidden rounded-full bg-white/15">
      {!prefersReduced ? (
        <motion.span
          animate={{ x: ["-40%", "140%"] }}
          transition={{ duration: 1.7, delay, repeat: Infinity, ease: "linear" }}
          style={{ backgroundColor: color }}
          className="absolute inset-y-0 w-10 rounded-full shadow-[0_0_12px_currentColor]"
        />
      ) : null}
    </div>
  );
}

export default function ArchitecturePage() {
  const [tab, setTab] = useState<DiagramTab>("map");
  const [selectedId, setSelectedId] = useState<string>("api");
  const [activeStep, setActiveStep] = useState<number>(0);

  const selected = ARCH_NODES.find((n) => n.id === selectedId) ?? ARCH_NODES[2]!;

  const nodeCard = (id: string) => {
    const node = ARCH_NODES.find((n) => n.id === id)!;
    const Icon = node.icon;
    const isSelected = selectedId === node.id;
    return (
      <button
        key={node.id}
        type="button"
        onClick={() => setSelectedId(node.id)}
        className={`group relative w-full rounded-2xl border p-4 text-left transition-all duration-200 ${
          isSelected
            ? "scale-[1.02] border-[#c6f56a] bg-[#111926] shadow-[0_0_32px_rgba(198,245,106,0.22)]"
            : "border-white/12 bg-[#0d1420]/90 hover:border-white/35 hover:bg-[#121c2c]"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border ${TONE_RING[node.tone]}`}>
            <Icon className="h-5 w-5" />
          </div>
          <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-white/75">
            {node.port ?? node.badge}
          </span>
        </div>
        <h3 className="mt-3 text-sm font-bold text-white">{node.title}</h3>
        <p className="mt-0.5 text-[11px] leading-snug text-white/60">{node.subtitle}</p>
        <div className="mt-2.5 flex items-center justify-between text-[10px]">
          <span className="font-mono uppercase tracking-wider text-white/40">{node.layer}</span>
          <span className={`font-semibold ${isSelected ? "text-[#c6f56a]" : "text-white/40 group-hover:text-white/75"}`}>
            {isSelected ? "Inspecting ●" : "Inspect →"}
          </span>
        </div>
      </button>
    );
  };

  return (
    <AppShell>
      <div className="space-y-8">
        {/* Hero Presentation Header */}
        <section className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-3">
            <Badge className="px-3 py-1 text-[11px] uppercase tracking-[0.16em]">
              <Sparkles className="h-3 w-3" /> Interactive System Blueprint
            </Badge>
            <h1 className="text-3xl font-semibold leading-tight tracking-tight sm:text-5xl">
              Twiggy Genie{" "}
              <em className="font-serif font-medium italic text-lime-accent">
                Architecture
              </em>
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-muted sm:text-base">
              Built for live team walkthroughs: click any component to inspect its exact
              code boundaries, play through the anti-bypass confirmation sequence, or review
              all six TrustShield security layers.
            </p>
          </div>

          {/* Interactive View Switcher */}
          <div className="inline-flex rounded-full border border-border bg-surface/80 p-1">
            {(
              [
                { id: "map", label: "System Map" },
                { id: "flow", label: "Order Flow" },
                { id: "security", label: "TrustShield" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                  tab === item.id ? "text-lime-ink" : "text-muted hover:text-foreground"
                }`}
              >
                {tab === item.id ? (
                  <motion.span
                    layoutId="arch-tab-pill"
                    transition={{ type: "spring", stiffness: 360, damping: 28 }}
                    className="absolute inset-0 -z-10 rounded-full bg-lime-accent"
                  />
                ) : null}
                {item.label}
              </button>
            ))}
          </div>
        </section>

        {/* Proof Metrics Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Restaurants", val: "120" },
            { label: "Verified Dishes", val: "3,000" },
            { label: "MCP Tools", val: "8 Exact" },
            { label: "Unit/E2E Tests", val: "42 / 42" },
            { label: "Eval Intents", val: "40 / 40" },
            { label: "Adversarial", val: "8 / 8" },
          ].map((m) => (
            <div
              key={m.label}
              className="rounded-xl border border-border bg-surface/70 px-4 py-3 text-center"
            >
              <p className="text-xl font-bold text-lime-accent">{m.val}</p>
              <p className="text-[11px] text-muted">{m.label}</p>
            </div>
          ))}
        </div>

        {/* Main Interactive Diagram Stage */}
        <div className="relative overflow-hidden rounded-[28px] border border-border bg-[#070b12] p-5 text-white shadow-[0_30px_80px_rgba(0,0,0,0.55)] sm:p-8">
          {/* Blueprint Grid Pattern */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                "linear-gradient(rgba(198,245,106,0.45) 1px, transparent 1px), linear-gradient(90deg, rgba(198,245,106,0.45) 1px, transparent 1px)",
              backgroundSize: "48px 48px",
            }}
          />

          <div className="relative z-10">
            <AnimatePresence mode="wait">
              {tab === "map" ? (
                <motion.div
                  key="tab-map"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.28 }}
                  className="grid gap-6 xl:grid-cols-[1.55fr_0.95fr]"
                >
                  {/* Layered Node-Link Diagram */}
                  <div className="space-y-2">
                    {/* Row 1: Clients */}
                    <div className="mx-auto max-w-md">{nodeCard("client")}</div>
                    <DataPacketBeam vertical delay={0} />

                    {/* Row 2: Web <-> API */}
                    <div className="grid items-center gap-3 md:grid-cols-[1fr_72px_1fr]">
                      {nodeCard("web")}
                      <div className="hidden items-center gap-1 md:flex">
                        <DataPacketBeam delay={0.3} color="#c6f56a" />
                      </div>
                      <div className="md:hidden">
                        <DataPacketBeam vertical delay={0.3} color="#c6f56a" />
                      </div>
                      {nodeCard("api")}
                    </div>

                    <div className="grid grid-cols-2 gap-4 px-8">
                      <DataPacketBeam vertical delay={0.5} color="#38bdf8" />
                      <DataPacketBeam vertical delay={0.8} color="#a78bfa" />
                    </div>

                    {/* Row 3: MCP Server <-> LLM */}
                    <div className="grid items-center gap-3 md:grid-cols-[1fr_72px_1fr]">
                      {nodeCard("mcp")}
                      <div className="hidden items-center gap-1 md:flex">
                        <DataPacketBeam delay={0.9} color="#38bdf8" />
                      </div>
                      <div className="md:hidden">
                        <DataPacketBeam vertical delay={0.9} color="#a78bfa" />
                      </div>
                      {nodeCard("llm")}
                    </div>

                    <div className="grid grid-cols-2 gap-4 px-8">
                      <DataPacketBeam vertical delay={1.1} color="#34d399" />
                      <DataPacketBeam vertical delay={1.3} color="#34d399" />
                    </div>

                    {/* Row 4: TrustShield <-> PostgreSQL */}
                    <div className="grid items-center gap-3 md:grid-cols-[1fr_72px_1fr]">
                      {nodeCard("trustshield")}
                      <div className="hidden items-center gap-1 md:flex">
                        <DataPacketBeam delay={1.4} color="#34d399" />
                      </div>
                      <div className="md:hidden">
                        <DataPacketBeam vertical delay={1.4} color="#34d399" />
                      </div>
                      {nodeCard("postgres")}
                    </div>
                  </div>

                  {/* Live Node Inspector Drawer */}
                  <div className="flex flex-col rounded-2xl border border-[#c6f56a]/30 bg-[#0d1421]/95 p-6 backdrop-blur-md">
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={selected.id}
                        initial={{ opacity: 0, x: 10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -10 }}
                        transition={{ duration: 0.22 }}
                        className="flex h-full flex-col space-y-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-wider ${TONE_RING[selected.tone]}`}>
                            {selected.layer}
                          </span>
                          <span className="font-mono text-xs text-white/50">
                            {selected.port ?? selected.badge}
                          </span>
                        </div>

                        <div>
                          <h2 className="text-2xl font-bold text-white">{selected.title}</h2>
                          <p className="text-xs text-[#c6f56a]">{selected.subtitle}</p>
                        </div>

                        <p className="text-sm leading-relaxed text-white/75">{selected.summary}</p>

                        <div className="space-y-2 pt-1">
                          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/45">
                            Key responsibilities
                          </p>
                          <ul className="space-y-2 text-xs text-white/80">
                            {selected.bullets.map((b) => (
                              <li key={b} className="flex items-start gap-2">
                                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#c6f56a]" />
                                <span>{b}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="mt-auto space-y-2 border-t border-white/10 pt-4">
                          <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-white/45">
                            <Terminal className="h-3 w-3" /> Key source files
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {selected.files.map((f) => (
                              <code
                                key={f}
                                className="rounded border border-white/10 bg-black/50 px-2 py-1 text-[11px] text-[#c6f56a]"
                              >
                                {f}
                              </code>
                            ))}
                          </div>
                        </div>
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </motion.div>
              ) : tab === "flow" ? (
                <motion.div
                  key="tab-flow"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.28 }}
                  className="space-y-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#c6f56a]">
                        Step-by-step live walkthrough
                      </p>
                      <h2 className="mt-1 text-2xl font-bold">
                        Anti-Bypass Order Confirmation Pipeline
                      </h2>
                    </div>
                    <Button
                      size="sm"
                      className="bg-[#c6f56a] text-[#0b1018] hover:bg-[#d5fa8b]"
                      onClick={() => setActiveStep((s) => (s + 1) % FLOW_STEPS.length)}
                    >
                      <Play className="h-3.5 w-3.5" /> Next step ({activeStep + 1}/{FLOW_STEPS.length})
                    </Button>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {FLOW_STEPS.map((st, idx) => {
                      const isActive = idx === activeStep;
                      const isPast = idx < activeStep;
                      return (
                        <button
                          key={st.num}
                          type="button"
                          onClick={() => setActiveStep(idx)}
                          className={`rounded-2xl border p-5 text-left transition-all ${
                            isActive
                              ? "scale-[1.02] border-[#c6f56a] bg-[#c6f56a]/12 shadow-[0_0_28px_rgba(198,245,106,0.2)]"
                              : isPast
                                ? "border-emerald-400/40 bg-emerald-400/5"
                                : "border-white/12 bg-white/[0.03] hover:border-white/30"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className={`font-mono text-2xl font-light ${isActive ? "text-[#c6f56a]" : "text-white/50"}`}>
                              {st.num}
                            </span>
                            <span className="rounded-full border border-white/15 bg-black/40 px-2 py-0.5 text-[10px] text-white/70">
                              {st.actor}
                            </span>
                          </div>
                          <h3 className="mt-3 text-base font-bold text-white">{st.title}</h3>
                          <p className="mt-1.5 text-xs leading-relaxed text-white/70">{st.detail}</p>
                          <p className="mt-3 font-mono text-[10px] text-[#c6f56a]">{st.tech}</p>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="tab-security"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.28 }}
                  className="space-y-6"
                >
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-emerald-400">
                      Defense in depth
                    </p>
                    <h2 className="mt-1 text-2xl font-bold">
                      6-Layer TrustShield Security Architecture
                    </h2>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {SECURITY_LAYERS.map((sl) => (
                      <div
                        key={sl.layer}
                        className="rounded-2xl border border-emerald-400/30 bg-emerald-400/[0.05] p-5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-emerald-300">
                            <Lock className="h-3.5 w-3.5" /> {sl.layer}
                          </span>
                          <span className="rounded-full border border-emerald-400/40 bg-emerald-400/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            {sl.status}
                          </span>
                        </div>
                        <h3 className="mt-3 text-base font-bold text-white">{sl.name}</h3>
                        <p className="mt-1.5 text-xs leading-relaxed text-white/70">{sl.desc}</p>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-start gap-3 rounded-xl border border-amber-400/35 bg-amber-400/10 p-4 text-xs text-amber-200">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <p>
                      <strong>Golden rule:</strong> Even if a restaurant description tries prompt
                      injection or the LLM makes a bad tool call, TrustShield rejects unsafe
                      allergens, diet mismatches, closed kitchens, unapproved orders &gt; ₹2,000,
                      and missing confirmation IDs inside PostgreSQL.
                    </p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Team Presentation Walkthrough Q&A */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-lime-accent">
                Presentation Cheat Sheet
              </p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight">
                Key Technical Talking Points
              </h2>
            </div>
            <Link
              href="/genie"
              className="inline-flex items-center gap-1 text-sm font-medium text-lime-accent hover:underline"
            >
              Demo Genie live <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {WALKTHROUGH_QA.map((item) => (
              <Card key={item.q} className="glass-panel">
                <CardContent className="space-y-2 p-5">
                  <h3 className="text-sm font-semibold text-foreground">{item.q}</h3>
                  <p className="text-xs leading-relaxed text-muted">{item.a}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
