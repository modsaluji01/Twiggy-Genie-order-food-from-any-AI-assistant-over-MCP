"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { apiRequest, type AuthResponse } from "@/lib/api";
import { SUPPORTED_ALLERGENS, SUPPORTED_CITIES, SUPPORTED_DIETS, cn } from "@/lib/utils";
import { useAuth, useToast } from "@/components/providers";
import { AppShell } from "@/components/AppShell";
import {
  PasswordStrengthInput,
  evaluatePasswordStrength,
} from "@/components/PasswordStrengthInput";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/skeleton";

export default function SignupPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const { pushToast } = useToast();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState("veg");
  const [budget, setBudget] = useState("600");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (value: string) => {
    setAllergens((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const strength = evaluatePasswordStrength(password);
    if (!strength.isStrong) {
      setError(`Choose a stronger password: include ${strength.missing.join(", ")}.`);
      return;
    }
    const numericBudget = Number(budget);
    if (!Number.isFinite(numericBudget) || numericBudget <= 0) {
      setError("Enter a valid positive default budget.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<AuthResponse>("/api/auth/register", {
        method: "POST",
        body: {
          name: name.trim(),
          email: email.trim(),
          password,
          city,
          address: address.trim() || undefined,
          diet,
          allergens,
          budget: Math.round(numericBudget),
        },
      });
      setSession(res);
      pushToast({ tone: "success", title: "Account created", description: `Welcome, ${res.user.name}!` });
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-xl py-4">
        <Card>
          <CardHeader>
            <div className="mb-1 flex items-center gap-2 text-xs font-medium text-lime-accent">
              <ShieldCheck className="h-4 w-4" />
              TrustShield-protected account
            </div>
            <CardTitle className="text-2xl">Create your Twiggy Genie profile</CardTitle>
            <CardDescription>
              Your diet, allergen, and budget rules are enforced on the backend for every order.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {error ? (
                <div role="alert" className="rounded-sm border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
                  {error}
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="signup-name">Full name</Label>
                  <Input
                    id="signup-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aarav Mehta"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="signup-email">Email</Label>
                  <Input
                    id="signup-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="aarav@example.com"
                  />
                </div>
              </div>

              <PasswordStrengthInput
                id="signup-password"
                label="Password"
                value={password}
                onChange={setPassword}
                placeholder="Create a strong password"
                minLength={8}
                autoComplete="new-password"
                showStrength
                showGenerator
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="signup-city">City</Label>
                  <select
                    id="signup-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="flex h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-foreground"
                  >
                    {SUPPORTED_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="signup-budget">Default budget (INR)</Label>
                  <Input
                    id="signup-budget"
                    type="number"
                    min={50}
                    max={100000}
                    required
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="signup-diet">Dietary preference</Label>
                  <select
                    id="signup-diet"
                    value={diet}
                    onChange={(e) => setDiet(e.target.value)}
                    className="flex h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-foreground"
                  >
                    {SUPPORTED_DIETS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="signup-address">Delivery address (optional)</Label>
                  <Input
                    id="signup-address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="12 MG Road, Indiranagar"
                  />
                </div>
              </div>

              <fieldset className="space-y-2">
                <legend className="text-xs font-medium tracking-wide text-foreground">
                  Declared allergens (fail-closed blocked)
                </legend>
                <div className="flex flex-wrap gap-2">
                  {SUPPORTED_ALLERGENS.map((item) => {
                    const selected = allergens.includes(item.value);
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => toggleAllergen(item.value)}
                        aria-pressed={selected}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                          selected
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

              <Button type="submit" className="w-full" size="lg" disabled={submitting}>
                {submitting ? "Creating account..." : "Create account"}
              </Button>

              <p className="text-center text-xs text-muted">
                Already registered?{" "}
                <Link href="/login" className="font-medium text-lime-accent hover:underline">
                  Log in
                </Link>
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
