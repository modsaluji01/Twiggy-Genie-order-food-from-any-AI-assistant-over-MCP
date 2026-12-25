"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogIn } from "lucide-react";
import { apiRequest, type AuthResponse } from "@/lib/api";
import { useAuth, useToast } from "@/components/providers";
import { AppShell } from "@/components/AppShell";
import { PasswordStrengthInput } from "@/components/PasswordStrengthInput";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/skeleton";

export default function LoginPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const { pushToast } = useToast();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<AuthResponse>("/api/auth/login", {
        method: "POST",
        body: { email: email.trim(), password },
      });
      setSession(res);
      pushToast({ tone: "success", title: "Welcome back", description: res.user.name });
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid email or password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-md py-8">
        <Card>
          <CardHeader>
            <div className="mb-1 flex items-center gap-2 text-xs font-medium text-lime-accent">
              <LogIn className="h-4 w-4" />
              Secure Argon2id + JWT sign-in
            </div>
            <CardTitle className="text-2xl">Log in to Twiggy Genie</CardTitle>
            <CardDescription>Access your saved preferences, cart, orders, and Genie AI.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {error ? (
                <div role="alert" className="rounded-sm border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
                  {error}
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="login-email">Email</Label>
                <Input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>

              <PasswordStrengthInput
                id="login-password"
                label="Password"
                value={password}
                onChange={setPassword}
                placeholder="Enter your password"
                autoComplete="current-password"
              />

              <Button type="submit" className="w-full" size="lg" disabled={submitting}>
                {submitting ? "Signing in..." : "Log in"}
              </Button>

              <p className="text-center text-xs text-muted">
                New to Twiggy Genie?{" "}
                <Link href="/signup" className="font-medium text-lime-accent hover:underline">
                  Create an account
                </Link>
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
