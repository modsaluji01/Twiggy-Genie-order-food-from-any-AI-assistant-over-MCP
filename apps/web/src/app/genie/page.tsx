"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  MessageSquarePlus,
  Mic,
  MicOff,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Trash2,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import type { ToolTrace } from "@twiggy/shared";
import {
  apiRequest,
  streamAgentChat,
  subscribeOrderStream,
  type AgentConversationView,
  type DishView,
  type OrderView,
  type RestaurantView,
} from "@/lib/api";
import { formatInr } from "@/lib/utils";
import { useAuth, useCart, useToast } from "@/components/providers";
import { useOrderEffects } from "@/components/OrderEffectsProvider";
import { AppShell } from "@/components/AppShell";
import { DishCard } from "@/components/DishCard";
import { CuisineImage } from "@/components/FoodImage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface ConversationSummary {
  id: string;
  title: string | null;
  hasPendingConfirmation: boolean;
  updatedAt: string;
}

interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  intent?: string | null;
  toolTraces?: ToolTrace[] | null;
  dishes?: DishView[];
  restaurants?: RestaurantView[];
  order?: OrderView | null;
  error?: boolean;
  retryPrompt?: string;
}

/**
 * Lightweight, XSS-safe inline formatter turning **bold** and *italic* markdown
 * from LLM replies into crisp React typography without dangerouslySetInnerHTML.
 */
function FormattedMessageText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return (
    <span className="whitespace-pre-line">
      {parts.map((part, idx) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return (
            <strong key={idx} className="font-semibold text-foreground">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
          return (
            <em key={idx} className="italic text-muted">
              {part.slice(1, -1)}
            </em>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </span>
  );
}

const FOLLOW_UP_SUGGESTIONS = [
  "Find spicy vegetarian food under ₹300",
  "Kuch spicy khana hai",
  "300 ke andar veg food dikhao",
  "Show my cart",
  "Preview my order",
  "Track my order",
  "Make it less spicy",
] as const;

function GenieChatContent() {
  const searchParams = useSearchParams();
  const { user, token } = useAuth();
  const { refreshCart } = useCart();
  const { pushToast } = useToast();
  const { celebrateOrder } = useOrderEffects();

  const [providerStatus, setProviderStatus] = useState<{
    provider: string;
    model: string | null;
    configured: boolean;
  } | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [liveTraces, setLiveTraces] = useState<ToolTrace[]>([]);
  const [streamingText, setStreamingText] = useState("");
  const [pendingPreview, setPendingPreview] = useState<{
    restaurant: { name: string };
    charges: { totalAmount: number };
    eta: { etaMinutes: number };
  } | null>(null);

  const [input, setInput] = useState(searchParams.get("q") ?? "");
  const [sending, setSending] = useState(false);
  const [checkingProvider, setCheckingProvider] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inFlightRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const speakText = useCallback(
    (text: string) => {
      if (!ttsEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = voiceLang;
      window.speechSynthesis.speak(utterance);
    },
    [ttsEnabled, voiceLang],
  );

  const startVoiceInput = () => {
    if (typeof window === "undefined") return;
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      pushToast({
        tone: "info",
        title: "Voice input unavailable",
        description: "Your browser does not support Web Speech API. Please type your message instead.",
      });
      return;
    }

    const recognition = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      start: () => void;
      onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
    };
    recognition.lang = voiceLang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      if (transcript) setInput(transcript);
    };
    recognition.onerror = () => {
      setListening(false);
      pushToast({ tone: "error", title: "Voice capture failed" });
    };
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  const loadConversations = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiRequest<{ conversations: ConversationSummary[] }>(
        "/api/agent/conversations",
        { token },
      );
      setConversations(res.conversations);
    } catch {
      // ignore transient error
    }
  }, [token]);

  const checkProviderStatus = useCallback(async () => {
    if (!token) return;
    setCheckingProvider(true);
    try {
      const res = await apiRequest<{ provider: string; model: string | null; configured: boolean }>(
        "/api/agent/status",
        { token },
      );
      setProviderStatus(res);
    } catch {
      setProviderStatus(null);
    } finally {
      setCheckingProvider(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    void checkProviderStatus();
    void loadConversations();
  }, [token, checkProviderStatus, loadConversations]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText, liveTraces]);

  // G3: Live SSE order tracking pushed directly into the latest active order card in chat
  const latestActiveOrderId = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const ord = messages[i]?.order;
      if (ord && ord.status !== "DELIVERED" && ord.status !== "CANCELLED") {
        return ord.id;
      }
    }
    return null;
  })();

  useEffect(() => {
    if (!token || !latestActiveOrderId) return;
    const controller = new AbortController();
    void subscribeOrderStream(
      token,
      latestActiveOrderId,
      (updatedOrder) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.order?.id === updatedOrder.id ? { ...m, order: updatedOrder } : m,
          ),
        );
      },
      controller.signal,
    );
    return () => controller.abort();
  }, [token, latestActiveOrderId]);

  const openConversation = async (id: string) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ conversation: AgentConversationView }>(
        `/api/agent/conversations/${id}`,
        { token },
      );
      setActiveId(res.conversation.id);
      setMessages(
        res.conversation.messages
          .filter((m) => m.role === "user" || m.role === "assistant")
          .map((m) => ({
            id: m.id,
            role: m.role as "user" | "assistant",
            content: m.content,
            intent: m.intent,
            toolTraces: m.toolTraces,
            dishes: m.dishes,
            restaurants: m.restaurants,
            order: m.order,
          })),
      );
      setPendingPreview(res.conversation.context.pendingConfirmation);
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Could not load chat",
        description: err instanceof Error ? err.message : "Failed to fetch conversation.",
      });
    }
  };

  const deleteConversation = async (id: string) => {
    if (!token) return;
    try {
      await apiRequest(`/api/agent/conversations/${id}`, { method: "DELETE", token });
      if (activeId === id) {
        setActiveId(null);
        setMessages([]);
        setPendingPreview(null);
      }
      await loadConversations();
    } catch {
      pushToast({ tone: "error", title: "Delete failed" });
    }
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
  };

  const sendMessage = async (textToSend?: string) => {
    const content = (textToSend ?? input).trim();
    if (!content || !token || inFlightRef.current) return;

    inFlightRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;

    if (!textToSend) setInput("");
    setSending(true);
    setLiveTraces([]);
    setStreamingText("");

    const userMsg: ChatMessageItem = {
      id: `u-${Date.now()}`,
      role: "user",
      content,
    };
    setMessages((prev) => [...prev, userMsg]);

    let accumulated = "";
    const turnTraces: ToolTrace[] = [];

    try {
      await streamAgentChat(
        token,
        {
          conversationId: activeId ?? undefined,
          message: content,
        },
        {
          onMeta: (meta) => {
            if (!activeId) {
              void loadConversations();
            }
            setActiveId(meta.conversationId);
          },
          onTrace: (trace) => {
            const idx = turnTraces.findIndex((t) => t.id === trace.id);
            if (idx >= 0) turnTraces[idx] = trace;
            else turnTraces.push(trace);
            setLiveTraces([...turnTraces]);
          },
          onConfirmation: (conf) => {
            setPendingPreview({
              restaurant: conf.restaurant,
              charges: conf.charges,
              eta: conf.eta,
            });
          },
          onDelta: (delta) => {
            accumulated += delta;
            setStreamingText(accumulated);
          },
          onDone: (result) => {
            setMessages((prev) => [
              ...prev,
              {
                id: `a-${Date.now()}`,
                role: "assistant",
                content: result.message,
                intent: result.intent,
                toolTraces: result.toolTraces,
                dishes: result.dishes,
                restaurants: result.restaurants,
                order: result.order ?? null,
              },
            ]);
            setPendingPreview(result.pendingConfirmation);
            setStreamingText("");
            setLiveTraces([]);
            if (
              result.order &&
              result.toolTraces.some((t) => t.tool === "place_order" && t.status === "succeeded")
            ) {
              celebrateOrder(result.order);
            }
            speakText(result.message);
            void refreshCart();
            void loadConversations();
          },
          onError: (err) => {
            const recoverable = err.code !== "LLM_PROVIDER_NOT_CONFIGURED";
            setMessages((prev) => [
              ...prev,
              {
                id: `e-${Date.now()}`,
                role: "assistant",
                content: `${err.code}: ${err.message}`,
                error: true,
                retryPrompt: recoverable ? content : undefined,
              },
            ]);
            setStreamingText("");
            setLiveTraces([]);
            if (err.code !== "ABORTED") {
              void loadConversations();
              if (
                err.code === "NETWORK_ERROR" ||
                err.code === "REQUEST_TIMEOUT" ||
                err.code === "MCP_SERVER_UNAVAILABLE" ||
                err.code === "STREAM_INTERRUPTED" ||
                err.code === "LLM_PROVIDER_TIMEOUT"
              ) {
                void checkProviderStatus();
              }
              pushToast({
                tone: "error",
                title: err.code === "LLM_PROVIDER_NOT_CONFIGURED" ? "AI provider not configured" : "Genie error",
                description: err.message,
              });
            }
          },
        },
        { signal: controller.signal, timeoutMs: 65_000 },
      );
    } catch (error) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: error instanceof Error ? error.message : "Unexpected streaming error.",
          error: true,
          retryPrompt: content,
        },
      ]);
      setStreamingText("");
      setLiveTraces([]);
    } finally {
      abortRef.current = null;
      inFlightRef.current = false;
      setSending(false);
    }
  };

  if (!user) {
    return (
      <AppShell>
        <Card className="mx-auto max-w-md text-center">
          <CardHeader>
            <CardTitle>Sign in to chat with Genie</CardTitle>
            <CardDescription>
              Conversations, carts, and tool calls are strictly authenticated per user.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center gap-3">
            <Link href="/login"><Button>Log in</Button></Link>
            <Link href="/signup"><Button variant="secondary">Sign up</Button></Link>
          </CardContent>
        </Card>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        {/* Conversation History Sidebar */}
        <aside className="space-y-3">
          <Button
            className="w-full"
            onClick={() => {
              setActiveId(null);
              setMessages([]);
              setPendingPreview(null);
            }}
          >
            <MessageSquarePlus className="h-4 w-4" /> New chat
          </Button>

          <Card>
            <CardHeader className="p-3 pb-2">
              <CardTitle className="text-xs uppercase tracking-wider text-muted">
                History
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 p-2">
              {conversations.length === 0 ? (
                <p className="px-2 py-4 text-center text-xs text-muted">
                  No conversations yet
                </p>
              ) : (
                conversations.map((conv) => (
                  <div
                    key={conv.id}
                    className={`group flex items-center justify-between gap-2 rounded-sm px-2.5 py-2 text-xs transition-colors ${
                      activeId === conv.id
                        ? "bg-lime-soft text-lime-accent"
                        : "hover:bg-surface-hover"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void openConversation(conv.id)}
                      className="min-w-0 flex-1 truncate text-left font-medium"
                    >
                      {conv.title || "Untitled conversation"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteConversation(conv.id)}
                      className="opacity-60 hover:text-danger hover:opacity-100"
                      aria-label="Delete conversation"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </aside>

        {/* Main Chat Surface */}
        <Card className="flex min-h-[600px] flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-lime-soft text-lime-accent">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <h1 className="text-sm font-semibold">Genie AI Assistant</h1>
                <p className="text-[11px] text-muted">
                  {providerStatus
                    ? providerStatus.configured
                      ? `${providerStatus.provider} · ${providerStatus.model}`
                      : `${providerStatus.provider} (LLM_API_KEY not configured)`
                    : "Connecting..."}
                </p>
              </div>
            </div>
            <Badge variant="success">
              <ShieldCheck className="h-3 w-3" /> TrustShield + MCP
            </Badge>
          </div>

          {providerStatus && !providerStatus.configured ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-5 py-2.5 text-xs text-amber-400">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>
                  No LLM provider key is configured yet. Genie will return a transparent 503 error instead of faking responses. Set <code>LLM_API_KEY</code> in <code>.env</code> and restart the API.
                </span>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={checkingProvider}
                onClick={() => void checkProviderStatus()}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingProvider ? "animate-spin" : ""}`} />
                Recheck
              </Button>
            </div>
          ) : null}

          <div className="flex-1 space-y-4 overflow-y-auto p-5" aria-live="polite">
            {messages.length === 0 && !sending ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 py-16 text-center">
                <Sparkles className="h-10 w-10 text-lime-accent" />
                <p className="text-lg font-semibold">What are you craving in {user.city}?</p>
                <p className="max-w-md text-xs text-muted">
                  Genie automatically respects your {user.diet} diet,{" "}
                  {user.allergens.length > 0 ? user.allergens.join(", ") : "allergen"} rules, and{" "}
                  {formatInr(user.budget)} budget via secured MCP tools.
                </p>
              </div>
            ) : null}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col gap-1.5 ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-md px-4 py-2.5 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "bg-lime-accent font-medium text-lime-ink"
                      : msg.error
                        ? "border border-red-500/40 bg-red-500/10 text-red-400"
                        : "border border-border bg-surface-hover text-foreground"
                  }`}
                >
                  {msg.role === "assistant" && !msg.error ? (
                    <FormattedMessageText text={msg.content} />
                  ) : (
                    msg.content
                  )}
                  {msg.error && msg.retryPrompt ? (
                    <div className="mt-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={sending}
                        onClick={() => void sendMessage(msg.retryPrompt)}
                      >
                        <RotateCcw className="h-3 w-3" /> Retry
                      </Button>
                    </div>
                  ) : null}
                </div>

                {/* Real clickable dish cards returned by get_menu MCP tool */}
                {msg.role === "assistant" && msg.dishes && msg.dishes.length > 0 ? (
                  <div className="w-full max-w-4xl pt-1.5">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-lime-accent">
                      Matching Dishes ({msg.dishes.length}) · Click to inspect or add
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {msg.dishes.slice(0, 6).map((dish) => (
                        <DishCard key={dish.id} dish={dish} />
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Real clickable restaurant cards returned by search_restaurants MCP tool */}
                {msg.role === "assistant" &&
                msg.restaurants &&
                msg.restaurants.length > 0 &&
                (!msg.dishes || msg.dishes.length === 0) ? (
                  <div className="w-full max-w-4xl pt-1.5">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-lime-accent">
                      Matching Restaurants ({msg.restaurants.length})
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {msg.restaurants.slice(0, 6).map((r) => (
                        <Link
                          key={r.id}
                          href={`/restaurants/${r.externalId}`}
                          className="group block"
                        >
                          <Card className="h-full overflow-hidden transition-colors group-hover:border-lime-accent/60">
                            <div className="relative h-24 w-full overflow-hidden bg-surface-hover">
                              <CuisineImage cuisine={r.cuisine} seedKey={r.externalId} />
                              <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/35 to-transparent" />
                              <Badge
                                variant={r.isOpen ? "success" : "danger"}
                                className="absolute right-2 top-2"
                              >
                                {r.isOpen ? "Open" : "Closed"}
                              </Badge>
                            </div>
                            <CardContent className="p-3">
                              <h3 className="truncate text-sm font-semibold group-hover:text-lime-accent">
                                {r.name}
                              </h3>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                                <span className="inline-flex items-center gap-0.5">
                                  <MapPin className="h-3 w-3" /> {r.city}
                                </span>
                                <span>{r.cuisine}</span>
                                <span className="inline-flex items-center gap-0.5 font-medium text-foreground">
                                  <Star className="h-3 w-3 fill-lime-accent text-lime-accent" />
                                  {r.rating.toFixed(1)}
                                </span>
                              </div>
                            </CardContent>
                          </Card>
                        </Link>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Subtle clickable restaurant pill when dishes are already shown */}
                {msg.role === "assistant" &&
                msg.dishes &&
                msg.dishes.length > 0 &&
                msg.restaurants &&
                msg.restaurants.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {msg.restaurants.slice(0, 4).map((r) => (
                      <Link
                        key={r.id}
                        href={`/restaurants/${r.externalId}`}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] text-muted transition-colors hover:border-lime-accent hover:text-lime-accent"
                      >
                        <MapPin className="h-3 w-3" /> {r.name} · View menu →
                      </Link>
                    ))}
                  </div>
                ) : null}

                {/* Live clickable Order Status Card returned by place_order / track_order / cancel_order */}
                {msg.role === "assistant" && msg.order ? (
                  <Card className="w-full max-w-md border-lime-accent/40 bg-lime-soft/60">
                    <CardContent className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-lime-accent">
                            <PackageCheck className="h-3.5 w-3.5" /> Order Update
                            {msg.order.status !== "DELIVERED" && msg.order.status !== "CANCELLED" ? (
                              <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-400">
                                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                                LIVE
                              </span>
                            ) : null}
                          </p>
                          <p className="mt-1 text-sm font-semibold text-foreground">
                            {msg.order.restaurant.name}
                          </p>
                          <p className="font-mono text-[10px] text-muted">{msg.order.id}</p>
                        </div>
                        <Badge
                          variant={
                            msg.order.status === "CANCELLED"
                              ? "danger"
                              : msg.order.status === "DELIVERED"
                                ? "success"
                                : "default"
                          }
                        >
                          {msg.order.status}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
                        <span className="font-semibold text-foreground">
                          {formatInr(msg.order.charges.totalAmount)}
                        </span>
                        {msg.order.etaMinutes ? (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 text-lime-accent" />
                            ETA {msg.order.etaMinutes} min
                          </span>
                        ) : null}
                        <span>{msg.order.items.length} item(s)</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Link href={`/orders/${msg.order.id}`}>
                          <Button size="sm">Track Live →</Button>
                        </Link>
                        {(msg.order.status === "PLACED" || msg.order.status === "ACCEPTED") ? (
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={sending}
                            onClick={() => void sendMessage(`Cancel my order ${msg.order!.id}`)}
                          >
                            Cancel in chat
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                ) : null}

                {msg.toolTraces && msg.toolTraces.length > 0 ? (
                  <div className="flex max-w-[85%] flex-wrap gap-1.5">
                    {msg.toolTraces.map((tr) => (
                      <span
                        key={tr.id}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-0.5 font-mono text-[10px] text-muted"
                      >
                        {tr.status === "succeeded" ? (
                          <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <AlertCircle className="h-3 w-3 text-danger" />
                        )}
                        {tr.tool} ({tr.durationMs ?? 0}ms)
                      </span>
                    ))}
                  </div>
                ) : null}

                {msg.intent ? (
                  <span className="font-mono text-[10px] text-muted">intent: {msg.intent}</span>
                ) : null}
              </div>
            ))}

            {/* Live streaming tool execution timeline & typing indicator */}
            <AnimatePresence>
              {sending ? (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-2"
                >
                  {liveTraces.length > 0 ? (
                    <div className="max-w-[85%] space-y-1 rounded-md border border-border bg-surface p-3">
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-lime-accent">
                        <Wrench className="h-3.5 w-3.5" /> Tool Execution Timeline
                      </p>
                      {liveTraces.map((tr) => (
                        <div key={tr.id} className="flex items-center gap-2 text-xs text-muted">
                          {tr.status === "running" ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-lime-accent" />
                          ) : tr.status === "succeeded" ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <AlertCircle className="h-3.5 w-3.5 text-danger" />
                          )}
                          <span className="font-mono text-foreground">{tr.tool}</span>
                          <span className="truncate">{tr.summary}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {streamingText ? (
                    <div className="max-w-[85%] rounded-md border border-border bg-surface-hover px-4 py-2.5 text-sm">
                      {streamingText}
                      <span className="ml-1 inline-block h-3.5 w-1.5 animate-pulse bg-lime-accent align-middle" />
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-hover px-3 py-2 text-xs text-muted">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-lime-accent" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-lime-accent [animation-delay:120ms]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-lime-accent [animation-delay:240ms]" />
                      Genie is thinking...
                    </div>
                  )}
                </motion.div>
              ) : null}
            </AnimatePresence>

            {pendingPreview ? (
              <div className="max-w-md rounded-md border border-lime-accent/40 bg-lime-soft p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-lime-accent">
                  Pending Confirmation
                </p>
                <p className="mt-1 text-sm font-semibold">{pendingPreview.restaurant.name}</p>
                <p className="text-xs text-muted">
                  Total {formatInr(pendingPreview.charges.totalAmount)} · ETA {pendingPreview.eta.etaMinutes} min
                </p>
                <div className="mt-3 flex gap-2">
                  <Link href="/preview">
                    <Button size="sm">Review & confirm</Button>
                  </Link>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={sending}
                    onClick={() =>
                      void sendMessage(
                        pendingPreview.charges.totalAmount > 2000
                          ? "Yes, I approve this high-value order above 2000 and confirm placement"
                          : "Yes, confirm and place the order",
                      )
                    }
                  >
                    {pendingPreview.charges.totalAmount > 2000
                      ? "Approve > ₹2,000 & confirm"
                      : "Confirm in chat"}
                  </Button>
                </div>
              </div>
            ) : null}

            <div ref={endRef} />
          </div>

          {/* Follow-up suggestions */}
          <div className="flex flex-wrap gap-1.5 border-t border-border px-5 pt-3">
            {FOLLOW_UP_SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                disabled={sending}
                onClick={() => void sendMessage(suggestion)}
                className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted transition-colors hover:border-lime-accent hover:text-foreground disabled:opacity-50"
              >
                {suggestion}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="flex flex-wrap items-center gap-2 p-4"
          >
            <Button
              type="button"
              variant={listening ? "danger" : "secondary"}
              size="icon"
              onClick={startVoiceInput}
              aria-label={listening ? "Listening for voice input" : "Start voice ordering"}
              aria-pressed={listening}
              title={`Voice input (${voiceLang})`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </Button>
            <Button
              type="button"
              variant={ttsEnabled ? "default" : "ghost"}
              size="icon"
              onClick={() => setTtsEnabled((v) => !v)}
              aria-label="Toggle text-to-speech replies"
              aria-pressed={ttsEnabled}
              title="Read Genie replies aloud"
            >
              {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </Button>
            <select
              value={voiceLang}
              onChange={(e) => setVoiceLang(e.target.value as "en-IN" | "hi-IN")}
              aria-label="Voice language"
              className="h-10 rounded-sm border border-border bg-surface px-2 text-xs text-foreground"
            >
              <option value="en-IN">EN-IN</option>
              <option value="hi-IN">HI-IN</option>
            </select>
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask in English or Hinglish (e.g. '300 ke andar veg food dikhao')..."
              aria-label="Chat message"
              disabled={sending}
              className="min-w-[200px] flex-1"
            />
            {sending ? (
              <Button type="button" variant="danger" onClick={stopGeneration}>
                <Square className="h-3.5 w-3.5" /> Stop
              </Button>
            ) : (
              <Button type="submit" disabled={!input.trim()}>
                <Send className="h-4 w-4" /> Send
              </Button>
            )}
          </form>
        </Card>
      </div>
    </AppShell>
  );
}

export default function GenieChatPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <Card className="mx-auto max-w-md p-8 text-center text-sm text-muted">
            Loading Genie AI...
          </Card>
        </AppShell>
      }
    >
      <GenieChatContent />
    </Suspense>
  );
}
