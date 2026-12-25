"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Leaf,
  Mail,
  MapPin,
  Package,
  Save,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { apiRequest, type PublicUserProfile } from "@/lib/api";
import {
  SUPPORTED_ALLERGENS,
  SUPPORTED_CITIES,
  SUPPORTED_DIETS,
  cn,
  formatInr,
} from "@/lib/utils";
import { useAuth, useCart, useToast } from "@/components/providers";
import { AppShell } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label, Skeleton } from "@/components/ui/skeleton";

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "TG";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

const DIET_DESCRIPTIONS: Record<string, string> = {
  veg: "Vegetarian only — blocks meat, seafood, and egg dishes",
  jain: "Strict Jain — blocks non-veg, eggs, and non-Jain items",
  eggetarian: "Veg + egg — blocks meat and seafood dishes",
  nonveg: "All categories allowed — allergen checks still enforced",
};

export default function ProfilePage() {
  const { user, token, loading, refreshProfile } = useAuth();
  const { refreshCart } = useCart();
  const { pushToast } = useToast();

  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState("veg");
  const [budget, setBudget] = useState("500");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    setName(user.name);
    setCity(user.city);
    setAddress(user.address?.addressLine ?? "");
    setDiet(user.diet);
    setBudget(String(user.budget));
    setAllergens(user.allergens);
  }, [user]);

  if (loading) {
    return (
      <AppShell>
        <div className="mx-auto max-w-4xl space-y-5">
          <Skeleton className="h-44" />
          <Skeleton className="h-96" />
        </div>
      </AppShell>
    );
  }

  if (!user) {
    return (
      <AppShell>
        <Card className="mx-auto max-w-md text-center">
          <CardHeader>
            <CardTitle>Log in to manage your profile</CardTitle>
            <CardDescription>
              View your account identity, saved delivery city, budget, and TrustShield rules.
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

  const toggleAllergen = (value: string) => {
    setAllergens((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSaving(true);
    try {
      await apiRequest<{ user: PublicUserProfile }>("/api/profile", {
        method: "PATCH",
        token,
        body: {
          name: name.trim(),
          city,
          address: address.trim() || undefined,
          diet,
          allergens,
          budget: Math.round(Number(budget)),
        },
      });
      await refreshProfile();
      await refreshCart();
      pushToast({
        tone: "success",
        title: "Profile updated",
        description: "TrustShield policies now use your updated settings.",
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Update failed",
        description: err instanceof Error ? err.message : "Could not save profile.",
      });
    } finally {
      setSaving(false);
    }
  };

  const currentDietLabel =
    SUPPORTED_DIETS.find((d) => d.value === user.diet)?.label ?? user.diet;
  const initials = getInitials(user.name);
  const memberSince = user.createdAt
    ? new Date(user.createdAt).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Profile Overview Hero */}
        <Card className="glass-panel overflow-hidden">
          <div className="h-2 w-full bg-gradient-to-r from-lime-accent/70 via-lime-accent to-emerald-400/70" />
          <CardContent className="p-6 sm:p-7">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <div
                  aria-hidden="true"
                  className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl border-2 border-lime-accent/60 bg-lime-soft text-xl font-bold tracking-tight text-lime-accent shadow-[0_0_24px_rgba(198,245,106,0.18)]"
                >
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="truncate text-2xl font-semibold tracking-tight text-foreground">
                      {user.name}
                    </h1>
                    <Badge variant="success">
                      <ShieldCheck className="h-3 w-3" /> TrustShield Active
                    </Badge>
                    <Badge variant="neutral" className="uppercase">
                      {user.role}
                    </Badge>
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 truncate text-sm text-muted">
                    <Mail className="h-3.5 w-3.5 shrink-0" />
                    {user.email}
                  </p>
                  {memberSince ? (
                    <p className="mt-0.5 text-[11px] text-muted">
                      Member since {memberSince} · Isolated UUID account
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Link href="/orders">
                  <Button variant="secondary" size="sm">
                    <Package className="h-4 w-4" /> Orders
                  </Button>
                </Link>
                <Link href="/security">
                  <Button variant="secondary" size="sm">
                    <ShieldCheck className="h-4 w-4" /> Security
                  </Button>
                </Link>
              </div>
            </div>

            {/* Live Account Summary Tiles */}
            <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-md border border-border bg-canvas/60 p-3.5">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
                  <Leaf className="h-3.5 w-3.5 text-lime-accent" /> Diet Mode
                </p>
                <p className="mt-1 text-base font-semibold text-foreground">{currentDietLabel}</p>
                <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-muted">
                  {DIET_DESCRIPTIONS[user.diet] ?? "Verified server-side"}
                </p>
              </div>

              <div className="rounded-md border border-border bg-canvas/60 p-3.5">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
                  <Wallet className="h-3.5 w-3.5 text-lime-accent" /> Default Budget
                </p>
                <p className="mt-1 text-base font-semibold text-foreground">
                  {formatInr(user.budget)}
                </p>
                <p className="mt-0.5 text-[10px] text-muted">
                  Orders &gt; ₹2,000 require extra approval
                </p>
              </div>

              <div className="rounded-md border border-border bg-canvas/60 p-3.5">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
                  <MapPin className="h-3.5 w-3.5 text-lime-accent" /> Saved Location
                </p>
                <p className="mt-1 truncate text-base font-semibold text-foreground">{user.city}</p>
                <p className="mt-0.5 truncate text-[10px] text-muted">
                  {user.address?.addressLine ?? "No street address added yet"}
                </p>
              </div>

              <div className="rounded-md border border-border bg-canvas/60 p-3.5">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
                  <ShieldAlert className="h-3.5 w-3.5 text-lime-accent" /> Blocked Allergens
                </p>
                <p className="mt-1 text-base font-semibold text-foreground">
                  {user.allergens.length > 0 ? `${user.allergens.length} active` : "None set"}
                </p>
                <p className="mt-0.5 truncate text-[10px] text-muted">
                  {user.allergens.length > 0
                    ? user.allergens.join(", ")
                    : "Fail-closed when added"}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Editable Preferences Form */}
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Edit Profile &amp; Preferences</CardTitle>
            <CardDescription>
              Updates apply immediately across Genie recommendations, cart checks, and checkout.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-name">Name</Label>
                  <Input
                    id="prof-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-email">Email (read-only)</Label>
                  <Input id="prof-email" value={user.email} disabled />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-city">City</Label>
                  <select
                    id="prof-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="flex h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-foreground"
                  >
                    {SUPPORTED_CITIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-diet">Diet</Label>
                  <select
                    id="prof-diet"
                    value={diet}
                    onChange={(e) => setDiet(e.target.value)}
                    className="flex h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-foreground"
                  >
                    {SUPPORTED_DIETS.map((d) => (
                      <option key={d.value} value={d.value}>{d.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-address">Default delivery address</Label>
                  <Input
                    id="prof-address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, area, landmark"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-budget">Default budget (INR)</Label>
                  <Input
                    id="prof-budget"
                    type="number"
                    min={50}
                    max={100000}
                    required
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                  />
                </div>
              </div>

              <fieldset className="space-y-2">
                <legend className="text-xs font-medium text-foreground">Allergens</legend>
                <div className="flex flex-wrap gap-2">
                  {SUPPORTED_ALLERGENS.map((item) => {
                    const active = allergens.includes(item.value);
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => toggleAllergen(item.value)}
                        aria-pressed={active}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                          active
                            ? "border-lime-accent bg-lime-soft text-lime-accent"
                            : "border-border bg-surface text-muted hover:text-foreground",
                        )}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button type="submit" disabled={saving}>
                  <Save className="h-4 w-4" />
                  {saving ? "Saving..." : "Save changes"}
                </Button>
                <Link href="/dashboard">
                  <Button type="button" variant="ghost">
                    Back to dashboard
                  </Button>
                </Link>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
