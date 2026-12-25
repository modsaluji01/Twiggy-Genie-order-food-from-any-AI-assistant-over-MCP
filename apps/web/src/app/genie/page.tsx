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
import {
  derivePickupCode,
  useOrderCountdown,
} from "@/components/OrderPickupQrPanel";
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

function prepareTextForSpeech(text: string, lang: "en-IN" | "hi-IN"): string {
  return text
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/[*_`#>~]+/g, "")
    .replace(/₹\s*(\d[\d,]*)/g, lang === "hi-IN" ? "$1 rupaye" : "$1 rupees")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 420);
}

function ChatLiveOrderCard({
  order,
  sending,
  token,
  onOrderUpdated,
  onCancelInChat,
  pushToast,
}: {
  order: OrderView;
  sending: boolean;
  token: string | null;
  onOrderUpdated: (updated: OrderView) => void;
  onCancelInChat: (orderId: string) => void;
  pushToast: (t: { tone: "success" | "error" | "info"; title: string; description?: string }) => void;
}) {
  const countdown = useOrderCountdown(order);
  const pickupCode = derivePickupCode(order.id);
  const [scanning, setScanning] = useState(false);

  const canScan =
    order.status === "PLACED" ||
    order.status === "ACCEPTED" ||
    order.status === "PREPARING";
  const isLive = order.status !== "DELIVERED" && order.status !== "CANCELLED";

  const handleScanQr = async () => {
    if (!token || scanning) return;
    setScanning(true);
    try {
      const res = await apiRequest<{ order: OrderView }>(`/api/orders/${order.id}/scan-dispatch`, {
        method: "POST",
        token,
        body: { pickupCode },
      });
      onOrderUpdated(res.order);
      pushToast({
        tone: "success",
        title: "QR Verified — Rider nikal gaya!",
        description: `${pickupCode} scanned. Live countdown running.`,
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Scan failed",
        description: err instanceof Error ? err.message : "Could not dispatch order.",
      });
    } finally {
      setScanning(false);
    }
  };

  return (
    <Card className="w-full max-w-md border-lime-accent/45 bg-lime-soft/60 shadow-lg">
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-lime-accent">
              <PackageCheck className="h-3.5 w-3.5" />
              {order.status === "OUT_FOR_DELIVERY" ? "Rider Nikal Gaya" : "Order Update"}
              {isLive ? (
                <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-400">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  LIVE
                </span>
              ) : null}
            </p>
            <p className="mt-1 truncate text-sm font-semibold text-foreground">
              {order.restaurant.name}
            </p>
            <p className="font-mono text-[10px] text-muted">
              Pickup Code: <span className="text-lime-accent">{pickupCode}</span>
            </p>
          </div>

          <div className="text-right">
            <Badge
              variant={
                order.status === "CANCELLED"
                  ? "danger"
                  : order.status === "DELIVERED"
                    ? "success"
                    : "default"
              }
            >
              {order.status}
            </Badge>
            <p className="mt-1.5 font-mono text-base font-bold leading-none text-lime-accent">
              {countdown.label}
            </p>
            <p className="mt-0.5 text-[9px] text-muted">{countdown.sub}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
          <span className="font-semibold text-foreground">
            {formatInr(order.charges.totalAmount)}
          </span>
          {order.etaMinutes ? (
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 text-lime-accent" />
              Total ETA {order.etaMinutes} min
            </span>
          ) : null}
          <span>{order.items.length} item(s)</span>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link href={`/orders/${order.id}`}>
            <Button size="sm">Track Full Map →</Button>
          </Link>
          {canScan ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={scanning}
              onClick={() => void handleScanQr()}
            >
              {scanning ? "Scanning..." : "Scan QR · Rider Nikal Gaya"}
            </Button>
          ) : null}
          {order.status === "PLACED" || order.status === "ACCEPTED" ? (
            <Button
              variant="danger"
              size="sm"
              disabled={sending}
              onClick={() => onCancelInChat(order.id)}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

const FOLLOW_UP_SUGGESTIONS = [
  "Find spicy vegetarian food under ₹300",
  "Kuch spicy khana hai",
  "300 ke andar veg food dikhao",
  "Mera order kahan hai? Kitna time bacha hai?",
  "Show my cart",
  "Preview my order",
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
  const [voicePaused, setVoicePaused] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [autoSendVoice, setAutoSendVoice] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [ttsPaused, setTtsPaused] = useState(false);
  const [voiceLang, setVoiceLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const inFlightRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const ttsStateRef = useRef<{ fullText: string; baseOffset: number; lastCharIndex: number }>({
    fullText: "",
    baseOffset: 0,
    lastCharIndex: 0,
  });
  const ttsManualPauseRef = useRef(false);
  const inputValueRef = useRef(input);
  useEffect(() => {
    inputValueRef.current = input;
  }, [input]);

  const stopSpeaking = useCallback(() => {
    ttsManualPauseRef.current = false;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    ttsStateRef.current = { fullText: "", baseOffset: 0, lastCharIndex: 0 };
    setSpeaking(false);
    setTtsPaused(false);
  }, []);

  const startUtteranceFrom = useCallback(
    (fullText: string, offset: number) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
      // Snap back slightly to word boundary so resumed speech never cuts mid-word
      let safeOffset = Math.max(0, Math.min(offset, fullText.length));
      while (safeOffset > 0 && fullText[safeOffset - 1] !== " " && fullText[safeOffset] !== " ") {
        safeOffset -= 1;
      }
      const slice = fullText.slice(safeOffset).trimStart();
      if (!slice) {
        stopSpeaking();
        return;
      }
      const actualBase = fullText.length - slice.length;
      ttsStateRef.current = {
        fullText,
        baseOffset: actualBase,
        lastCharIndex: actualBase,
      };
      ttsManualPauseRef.current = false;

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(slice);
      utterance.lang = voiceLang;
      utterance.rate = 1.02;
      const voices = window.speechSynthesis.getVoices();
      const match =
        voices.find((v) => v.lang.toLowerCase() === voiceLang.toLowerCase()) ??
        voices.find((v) => v.lang.toLowerCase().startsWith(voiceLang.slice(0, 2).toLowerCase()));
      if (match) utterance.voice = match;

      utterance.onstart = () => {
        setSpeaking(true);
        setTtsPaused(false);
      };
      utterance.onboundary = (event) => {
        if (typeof event.charIndex === "number" && event.charIndex >= 0) {
          ttsStateRef.current.lastCharIndex = actualBase + event.charIndex;
        }
      };
      utterance.onend = () => {
        if (ttsManualPauseRef.current) return;
        setSpeaking(false);
        setTtsPaused(false);
        ttsStateRef.current = { fullText: "", baseOffset: 0, lastCharIndex: 0 };
      };
      utterance.onerror = () => {
        if (ttsManualPauseRef.current) return;
        setSpeaking(false);
        setTtsPaused(false);
      };
      window.speechSynthesis.speak(utterance);
    },
    [voiceLang, stopSpeaking],
  );

  const pauseSpeaking = useCallback(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    ttsManualPauseRef.current = true;
    try {
      window.speechSynthesis.pause();
    } catch {
      // fallback handled by resumeSpeaking via lastCharIndex
    }
    setTtsPaused(true);
    setSpeaking(true);
  }, []);

  const resumeSpeaking = useCallback(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    ttsManualPauseRef.current = false;
    const saved = ttsStateRef.current;
    // Prefer native resume when browser kept the paused utterance; fallback to exact charIndex slice
    if (window.speechSynthesis.paused && window.speechSynthesis.speaking) {
      window.speechSynthesis.resume();
      setTtsPaused(false);
      setSpeaking(true);
      return;
    }
    if (saved.fullText && saved.lastCharIndex < saved.fullText.length) {
      startUtteranceFrom(saved.fullText, saved.lastCharIndex);
    } else {
      stopSpeaking();
    }
  }, [startUtteranceFrom, stopSpeaking]);

  const speakText = useCallback(
    (text: string) => {
      if (!ttsEnabled) return;
      const clean = prepareTextForSpeech(text, voiceLang);
      if (!clean) return;
      startUtteranceFrom(clean, 0);
    },
    [ttsEnabled, voiceLang, startUtteranceFrom],
  );

  const toggleVoiceInput = () => {
    if (typeof window === "undefined") return;
    if (listening) {
      // Pause listening WITHOUT clearing captured text — tapping Resume continues from here
      recognitionRef.current?.stop();
      setListening(false);
      setVoicePaused(true);
      setInterimTranscript("");
      return;
    }

    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      pushToast({
        tone: "info",
        title: "Voice input unavailable",
        description: "Use Chrome or Edge for accurate EN-IN / HI-IN voice ordering.",
      });
      return;
    }

    const recognition = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      continuous: boolean;
      maxAlternatives: number;
      start: () => void;
      stop: () => void;
      onresult: (event: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void;
      onerror: (event: { error?: string }) => void;
      onend: () => void;
    };
    recognition.lang = voiceLang;
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    // Preserve whatever is already in the box so resumed speech appends cleanly!
    const basePrefix = inputValueRef.current.trim();
    let sessionFinal = "";
    let manualPaused = false;
    const prevStop = recognition.stop.bind(recognition);
    recognition.stop = () => {
      manualPaused = true;
      prevStop();
    };

    setInterimTranscript("");
    setVoicePaused(false);
    setListening(true);

    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res?.[0]?.transcript ?? "";
        if (res?.isFinal) sessionFinal += `${text} `;
        else interim += text;
      }
      const combined = [basePrefix, sessionFinal.trim(), interim.trim()]
        .filter(Boolean)
        .join(" ")
        .trim();
      setInterimTranscript(combined);
      if (sessionFinal.trim()) {
        const nextVal = [basePrefix, sessionFinal.trim()].filter(Boolean).join(" ").trim();
        setInput(nextVal);
      }
    };

    recognition.onerror = (event) => {
      setListening(false);
      setInterimTranscript("");
      const code = event?.error ?? "unknown";
      const message =
        code === "not-allowed"
          ? "Microphone permission denied. Allow mic access in browser settings."
          : code === "no-speech"
            ? "No speech detected — tap Resume mic to keep speaking."
            : code === "audio-capture"
              ? "No microphone detected on this device."
              : code === "network"
                ? "Speech recognition network error. Check internet connection."
                : "Could not capture voice. Please try again.";
      if (code !== "aborted") {
        setVoicePaused(Boolean(inputValueRef.current.trim()));
        pushToast({ tone: "error", title: "Voice input paused", description: message });
      }
    };

    recognition.onend = () => {
      setListening(false);
      setInterimTranscript("");
      recognitionRef.current = null;
      const merged = [basePrefix, sessionFinal.trim()].filter(Boolean).join(" ").trim();
      if (merged) {
        setInput(merged);
      }
      if (manualPaused) {
        setVoicePaused(Boolean(merged));
        return;
      }
      if (merged && autoSendVoice && !inFlightRef.current) {
        setVoicePaused(false);
        void sendMessage(merged);
      } else if (merged) {
        setVoicePaused(true);
      }
    };

    try {
      recognition.start();
    } catch {
      setListening(false);
      pushToast({ tone: "error", title: "Microphone busy", description: "Try tapping the mic again." });
    }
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
    const container = chatScrollRef.current;
    if (!container) return;
    if (messages.length === 0 && !streamingText && liveTraces.length === 0) return;
    // Scroll only inside the chat pane so typing/streaming never drags the outer window down.
    container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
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

          <div ref={chatScrollRef} className="flex-1 space-y-4 overflow-y-auto p-5" aria-live="polite">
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

                {/* Live clickable Order Status Card with real MM:SS countdown & QR pickup scan */}
                {msg.role === "assistant" && msg.order ? (
                  <ChatLiveOrderCard
                    order={msg.order}
                    sending={sending}
                    token={token}
                    pushToast={pushToast}
                    onOrderUpdated={(updated) => {
                      setMessages((prev) =>
                        prev.map((m) => (m.order?.id === updated.id ? { ...m, order: updated } : m)),
                      );
                    }}
                    onCancelInChat={(orderId) => void sendMessage(`Cancel my order ${orderId}`)}
                  />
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

          {/* Live voice waveform, pause & resume bar (TTS + STT continue from exact spot!) */}
          {listening || voicePaused || speaking ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-lime-accent/30 bg-lime-soft/45 px-5 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex items-center gap-0.5" aria-hidden="true">
                  {[0, 1, 2, 3].map((i) => (
                    <span
                      key={i}
                      style={{ animationDelay: `${i * 120}ms` }}
                      className={`h-3.5 w-1 rounded-full bg-lime-accent ${
                        (listening && !voicePaused) || (speaking && !ttsPaused)
                          ? "animate-pulse"
                          : "opacity-35"
                      }`}
                    />
                  ))}
                </div>
                <span className="truncate font-medium text-foreground">
                  {listening
                    ? interimTranscript || input || `Listening (${voiceLang})... speak now`
                    : speaking
                      ? ttsPaused
                        ? "Voice paused — tap Resume to continue from here"
                        : "Genie is speaking aloud..."
                      : "Mic paused — tap Resume mic to keep speaking"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {speaking ? (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={ttsPaused ? resumeSpeaking : pauseSpeaking}
                    >
                      {ttsPaused ? "Resume" : "Pause"}
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={stopSpeaking}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant={listening ? "danger" : "secondary"}
                      size="sm"
                      onClick={toggleVoiceInput}
                    >
                      {listening ? "Pause mic" : "Resume mic"}
                    </Button>
                    {voicePaused && !listening ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setVoicePaused(false);
                          setInput("");
                        }}
                      >
                        Clear
                      </Button>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (listening) {
                recognitionRef.current?.stop();
                setListening(false);
              }
              setVoicePaused(false);
              void sendMessage();
            }}
            className="flex flex-wrap items-center gap-2 p-4"
          >
            <Button
              type="button"
              variant={listening ? "danger" : voicePaused ? "default" : "secondary"}
              size="icon"
              onClick={toggleVoiceInput}
              aria-label={
                listening
                  ? "Pause voice input"
                  : voicePaused
                    ? "Resume voice input"
                    : "Start voice ordering"
              }
              aria-pressed={listening}
              title={
                listening
                  ? "Pause mic (keeps your words)"
                  : voicePaused
                    ? "Resume mic from where you paused"
                    : `Voice input (${voiceLang})`
              }
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </Button>
            <Button
              type="button"
              variant={ttsEnabled ? "default" : "ghost"}
              size="icon"
              onClick={() => {
                if (ttsEnabled) stopSpeaking();
                setTtsEnabled((v) => !v);
              }}
              aria-label="Toggle text-to-speech replies"
              aria-pressed={ttsEnabled}
              title="Read Genie replies aloud (clean Indian voice)"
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
            <label
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] text-muted hover:text-foreground"
              title="Automatically send voice transcript when you finish speaking"
            >
              <input
                type="checkbox"
                checked={autoSendVoice}
                onChange={(e) => setAutoSendVoice(e.target.checked)}
                className="h-3.5 w-3.5 accent-lime-accent"
              />
              Auto-send
            </label>
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask in English or Hinglish (e.g. 'Mera order kahan hai? Kitna time bacha?')..."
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
