"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Save } from "lucide-react";
import { apiRequest, type PublicUserProfile } from "@/lib/api";
import { SUPPORTED_ALLERGENS, SUPPORTED_CITIES, SUPPORTED_DIETS, cn } from "@/lib/utils";
import { useAuth, useCart, useToast } from "@/components/providers";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/skeleton";

export default function ProfilePage() {
  const { user, token, refreshProfile } = useAuth();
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

  if (!user) {
    return (
      <AppShell>
        <Card className="mx-auto max-w-md text-center">
          <CardHeader>
            <CardTitle>Log in to manage your profile</CardTitle>
          </CardHeader>
          <CardContent>
            <Link href="/login"><Button>Log in</Button></Link>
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
      pushToast({ tone: "success", title: "Profile updated", description: "TrustShield policies now use your updated settings." });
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

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl">
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">Profile & Preferences</CardTitle>
            <CardDescription>
              Updates apply immediately across Genie recommendations, cart checks, and checkout.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-name">Name</Label>
                  <Input id="prof-name" required value={name} onChange={(e) => setName(e.target.value)} />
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

              <Button type="submit" disabled={saving}>
                <Save className="h-4 w-4" />
                {saving ? "Saving..." : "Save changes"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
