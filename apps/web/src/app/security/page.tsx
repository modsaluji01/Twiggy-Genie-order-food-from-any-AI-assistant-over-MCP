"use client";

import { useRouter } from "next/navigation";
import { Lock, LogOut, Moon, ShieldCheck, Sun } from "lucide-react";
import { useAuth, useTheme, useToast } from "@/components/providers";
import { AppShell } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function SecurityPage() {
  const router = useRouter();
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { pushToast } = useToast();

  const handleLogout = async () => {
    await logout();
    pushToast({ tone: "info", title: "Signed out", description: "Your session has been revoked on the server." });
    router.push("/login");
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-lime-accent">
            TrustShield Security
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Security Settings</h1>
          <p className="mt-1 text-sm text-muted">
            Backend-enforced guardrails, session controls, and appearance preferences.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-lime-accent" />
              Active TrustShield Protections
            </CardTitle>
            <CardDescription>Always enforced server-side regardless of AI recommendations.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {[
              { label: "Fail-closed diet enforcement", detail: "veg, jain, eggetarian, nonveg" },
              { label: "Allergen protection", detail: "Checked on recommendation, cart, preview & placement" },
              { label: "High-value order gate", detail: "Renewed explicit approval required above ₹2,000" },
              { label: "Prompt-injection isolation", detail: "Restaurant descriptions treated strictly as untrusted data" },
              { label: "Confirmation handshake", detail: "SHA-256 hashed, single-use, 5-minute TTL" },
              { label: "Password & session security", detail: "Argon2id hashes + revocable JWT sessions" },
            ].map((item) => (
              <div key={item.label} className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border p-3">
                <div>
                  <p className="font-medium">{item.label}</p>
                  <p className="text-xs text-muted">{item.detail}</p>
                </div>
                <Badge variant="success">Active</Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Appearance</CardTitle>
            <CardDescription>Switch between dark charcoal/navy and light mode.</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-3">
            <Button
              variant={theme === "dark" ? "default" : "secondary"}
              onClick={() => setTheme("dark")}
            >
              <Moon className="h-4 w-4" /> Dark mode
            </Button>
            <Button
              variant={theme === "light" ? "default" : "secondary"}
              onClick={() => setTheme("light")}
            >
              <Sun className="h-4 w-4" /> Light mode
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-lime-accent" />
              Session Control
            </CardTitle>
            <CardDescription>
              {user
                ? `Signed in as ${user.email} (${user.role}). Logging out immediately revokes your server session.`
                : "Not currently signed in."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {user ? (
              <Button variant="danger" onClick={() => void handleLogout()}>
                <LogOut className="h-4 w-4" /> Sign out & revoke session
              </Button>
            ) : (
              <Button onClick={() => router.push("/login")}>Go to login</Button>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
