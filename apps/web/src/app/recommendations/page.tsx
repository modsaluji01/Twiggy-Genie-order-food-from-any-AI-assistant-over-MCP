"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CloudSun,
  Clock,
  Info,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { apiRequest } from "@/lib/api";
import { formatInr } from "@/lib/utils";
import { useAuth, useCart, useToast } from "@/components/providers";
import { AppShell } from "@/components/AppShell";
import { DishArtwork } from "@/components/DishArtwork";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

interface RecItem {
  dishExternalId: string;
  name: string;
  restaurantExternalId: string;
  restaurantName: string;
  cuisine: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  estimatedTotal: number;
  rating: number;
  score: number;
  reasons: string[];
  etaExplanation: string;
}

interface RecResponse {
  context: {
    city: string;
    timeWindow: string;
    hourIst: number;
    weather: { source: string; temperatureC?: number; note: string };
    pastOrderCuisines: string[];
    savedPreferencesCount: number;
  };
  constraintsApplied: string[];
  recommendations: RecItem[];
  rejectedAlternatives: Array<{
    dishExternalId: string;
    name: string;
    restaurantName: string;
    reasonCode: string;
    reason: string;
  }>;
}

interface PrefMemory {
  savedPreferences: Array<{ id: string; key: string; value: string; source: string }>;
  orderHistorySignals: {
    totalOrders: number;
    averageOrderValue: number | null;
    topCuisines: Array<{ cuisine: string; count: number }>;
    topDishes: Array<{ dishName: string; quantity: number }>;
  };
}

export default function RecommendationsPage() {
  const { user, token } = useAuth();
  const { addDish, setDrawerOpen } = useCart();
  const { pushToast } = useToast();

  const [recs, setRecs] = useState<RecResponse | null>(null);
  const [memory, setMemory] = useState<PrefMemory | null>(null);
  const [loading, setLoading] = useState(true);
  const [prefKey, setPrefKey] = useState("favorite_cuisine");
  const [prefValue, setPrefValue] = useState("");

  const loadAll = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [recRes, memRes] = await Promise.all([
        apiRequest<RecResponse>("/api/recommendations?limit=6", { token }),
        apiRequest<PrefMemory>("/api/preferences", { token }),
      ]);
      setRecs(recRes);
      setMemory(memRes);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSavePref = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !prefValue.trim()) return;
    try {
      const updated = await apiRequest<PrefMemory>("/api/preferences", {
        method: "PUT",
        token,
        body: { key: prefKey, value: prefValue.trim() },
      });
      setMemory(updated);
      setPrefValue("");
      pushToast({ tone: "success", title: "Preference saved" });
      await loadAll();
    } catch (err) {
      pushToast({ tone: "error", title: "Save failed", description: err instanceof Error ? err.message : undefined });
    }
  };

  const handleDeletePref = async (key: string) => {
    if (!token) return;
    const updated = await apiRequest<PrefMemory>(`/api/preferences/${encodeURIComponent(key)}`, {
      method: "DELETE",
      token,
    });
    setMemory(updated);
    pushToast({ tone: "info", title: `Removed ${key}` });
    await loadAll();
  };

  if (!user) {
    return (
      <AppShell>
        <Card className="mx-auto max-w-md text-center">
          <CardHeader><CardTitle>Log in for Smart Recommendations</CardTitle></CardHeader>
          <CardContent><Link href="/login"><Button>Log in</Button></Link></CardContent>
        </Card>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-lime-accent">
            Explainable AI Discovery
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Smart Picks For You</h1>
          <p className="mt-1 text-sm text-muted">
            Ranked transparently using time of day, live weather (Open-Meteo), order history, preference memory, and TrustShield constraints.
          </p>
        </div>

        {loading || !recs ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Badge variant="default">
                <Clock className="h-3 w-3" /> {recs.context.timeWindow.replace("_", " ")} ({recs.context.hourIst}:00 IST)
              </Badge>
              <Badge variant={recs.context.weather.source === "open-meteo" ? "success" : "neutral"}>
                <CloudSun className="h-3 w-3" /> {recs.context.weather.note}
              </Badge>
              {recs.constraintsApplied.map((c) => (
                <Badge key={c} variant="neutral">
                  <ShieldCheck className="h-3 w-3" /> {c}
                </Badge>
              ))}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {recs.recommendations.map((item) => (
                <Card key={item.dishExternalId}>
                  <CardContent className="space-y-3 p-5">
                    <div className="flex gap-3">
                      <DishArtwork vegType={item.vegType} jainFriendly={item.jainFriendly} name={item.name} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h2 className="text-base font-semibold">{item.name}</h2>
                            <p className="text-xs text-muted">{item.restaurantName} · {item.cuisine}</p>
                          </div>
                          <span className="text-base font-bold">{formatInr(item.price)}</span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          <Badge variant="success">Score {item.score}</Badge>
                          <Badge variant="neutral">Est. total {formatInr(item.estimatedTotal)}</Badge>
                          <Badge variant="neutral">Spice {item.spiceLevel}/5</Badge>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1 rounded-sm bg-surface-hover p-3 text-xs">
                      <p className="flex items-center gap-1 font-semibold text-lime-accent">
                        <Sparkles className="h-3.5 w-3.5" /> Why recommended
                      </p>
                      <ul className="list-disc space-y-0.5 pl-4 text-muted">
                        {item.reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                      <p className="flex items-start gap-1 pt-1 text-[11px] text-muted">
                        <Info className="mt-0.5 h-3 w-3 shrink-0" />
                        ETA: {item.etaExplanation}
                      </p>
                    </div>

                    <Button
                      size="sm"
                      onClick={async () => {
                        const ok = await addDish(item.dishExternalId, 1);
                        if (ok) setDrawerOpen(true);
                      }}
                    >
                      <Plus className="h-4 w-4" /> Add to cart
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>

            {recs.rejectedAlternatives.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldAlert className="h-4 w-4 text-amber-500" />
                    Why alternatives were filtered out
                  </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-2 text-xs sm:grid-cols-2">
                  {recs.rejectedAlternatives.map((rej) => (
                    <div key={`${rej.dishExternalId}-${rej.reasonCode}`} className="rounded-sm border border-border p-3">
                      <p className="font-semibold text-foreground">{rej.name} · {rej.restaurantName}</p>
                      <Badge variant="warning" className="my-1">{rej.reasonCode}</Badge>
                      <p className="text-muted">{rej.reason}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ) : null}

            {/* Preference Memory Manager */}
            <Card>
              <CardHeader>
                <CardTitle>Preference Memory</CardTitle>
                <CardDescription>
                  Inspect, edit, or delete saved preferences that shape recommendations.
                  {memory ? ` Past orders analyzed: ${memory.orderHistorySignals.totalOrders}.` : ""}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={(e) => void handleSavePref(e)} className="flex flex-wrap gap-2">
                  <select
                    value={prefKey}
                    onChange={(e) => setPrefKey(e.target.value)}
                    className="h-10 rounded-sm border border-border bg-surface px-3 text-sm text-foreground"
                  >
                    <option value="favorite_cuisine">favorite_cuisine</option>
                    <option value="max_spice_level">max_spice_level</option>
                    <option value="favorite_dish">favorite_dish</option>
                    <option value="preferred_meal_window">preferred_meal_window</option>
                  </select>
                  <Input
                    value={prefValue}
                    onChange={(e) => setPrefValue(e.target.value)}
                    placeholder="e.g. South Indian or 2"
                    className="max-w-xs"
                    required
                  />
                  <Button type="submit">Save preference</Button>
                </form>

                <div className="flex flex-wrap gap-2">
                  {memory?.savedPreferences.length ? (
                    memory.savedPreferences.map((pref) => (
                      <div key={pref.id} className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-hover px-3 py-1 text-xs">
                        <span className="font-mono text-muted">{pref.key}:</span>
                        <span className="font-semibold">{pref.value}</span>
                        <button
                          type="button"
                          onClick={() => void handleDeletePref(pref.key)}
                          className="text-muted hover:text-danger"
                          aria-label={`Delete ${pref.key}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-muted">No saved preferences yet.</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </AppShell>
  );
}
