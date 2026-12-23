"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { apiRequest } from "@/lib/api";
import { formatInr } from "@/lib/utils";
import { useAuth, useToast } from "@/components/providers";
import { AppShell } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

interface GroupView {
  id: string;
  title: string;
  inviteCode: string;
  hostUserId: string;
  status: string;
  finalOrderId: string | null;
  restaurant: { externalId: string; name: string; city: string; isOpen: boolean } | null;
  members: Array<{
    userId: string;
    name: string;
    role: string;
    diet: string;
    allergens: string[];
    subtotal: number;
    dietCompliant: boolean;
    complianceIssues: string[];
  }>;
  items: Array<{
    id: string;
    memberName: string;
    dishExternalId: string;
    name: string;
    quantity: number;
    lineTotal: number;
    dietCompliant: boolean;
  }>;
  charges: { subtotal: number; deliveryFee: number; platformFee: number; taxAmount: number; totalAmount: number };
  eta: { etaMinutes: number } | null;
  requiresHighValueApproval: boolean;
  allMembersCompliant: boolean;
}

export default function GroupsPage() {
  const router = useRouter();
  const { user, token } = useAuth();
  const { pushToast } = useToast();

  const [groups, setGroups] = useState<GroupView[]>([]);
  const [loading, setLoading] = useState(true);
  const [newTitle, setNewTitle] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [dishInputs, setDishInputs] = useState<Record<string, string>>({});
  const [highValueMap, setHighValueMap] = useState<Record<string, boolean>>({});

  const loadGroups = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<{ groups: GroupView[] }>("/api/groups", { token });
      setGroups(res.groups);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !newTitle.trim()) return;
    try {
      await apiRequest("/api/groups", { method: "POST", token, body: { title: newTitle.trim() } });
      setNewTitle("");
      pushToast({ tone: "success", title: "Group order created" });
      await loadGroups();
    } catch (err) {
      pushToast({ tone: "error", title: "Create failed", description: err instanceof Error ? err.message : undefined });
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !inviteCode.trim()) return;
    try {
      await apiRequest("/api/groups/join", { method: "POST", token, body: { inviteCode: inviteCode.trim() } });
      setInviteCode("");
      pushToast({ tone: "success", title: "Joined group order" });
      await loadGroups();
    } catch (err) {
      pushToast({ tone: "error", title: "Join failed", description: err instanceof Error ? err.message : undefined });
    }
  };

  const handleAddItem = async (groupId: string) => {
    const dishId = (dishInputs[groupId] ?? "").trim();
    if (!token || !dishId) return;
    try {
      await apiRequest(`/api/groups/${groupId}/items`, {
        method: "POST",
        token,
        body: { dishId, quantity: 1 },
      });
      setDishInputs((prev) => ({ ...prev, [groupId]: "" }));
      pushToast({ tone: "success", title: `Added ${dishId}` });
      await loadGroups();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "TrustShield blocked item",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleFinalize = async (group: GroupView) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ orderId: string }>(`/api/groups/${group.id}/finalize`, {
        method: "POST",
        token,
        body: { highValueConfirmed: Boolean(highValueMap[group.id]) },
      });
      pushToast({ tone: "success", title: "Group order placed!" });
      router.push(`/orders/${res.orderId}`);
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Finalize failed",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  if (!user) {
    return (
      <AppShell>
        <Card className="mx-auto max-w-md text-center">
          <CardHeader><CardTitle>Log in for Group Ordering</CardTitle></CardHeader>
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
            Collaborative Dining
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Group Orders</h1>
          <p className="mt-1 text-sm text-muted">
            Every participant&apos;s dish is validated strictly against their own TrustShield diet and allergen profile.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Users className="h-4 w-4 text-lime-accent" /> Create shared order
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleCreate(e)} className="flex gap-2">
                <Input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Friday Team Lunch"
                  required
                />
                <Button type="submit">Create</Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserPlus className="h-4 w-4 text-lime-accent" /> Join with invite code
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleJoin(e)} className="flex gap-2">
                <Input
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="GRP-XXXXXX"
                  required
                />
                <Button variant="secondary" type="submit">Join</Button>
              </form>
            </CardContent>
          </Card>
        </div>

        {loading ? (
          <Skeleton className="h-48" />
        ) : groups.length === 0 ? (
          <Card className="p-10 text-center text-sm text-muted">
            No group orders yet. Create one above or join using a friend&apos;s invite code.
          </Card>
        ) : (
          <div className="space-y-4">
            {groups.map((g) => (
              <Card key={g.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-xl">{g.title}</CardTitle>
                      <CardDescription>
                        Invite code: <span className="font-mono font-semibold text-foreground">{g.inviteCode}</span>
                        {g.restaurant ? ` · ${g.restaurant.name}` : ""}
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={g.allMembersCompliant ? "success" : "danger"}>
                        <ShieldCheck className="h-3 w-3" />
                        {g.allMembersCompliant ? "All members compliant" : "Policy conflict"}
                      </Badge>
                      <Badge variant="neutral">{g.status}</Badge>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {g.members.map((m) => (
                      <div key={m.userId} className="rounded-sm border border-border bg-surface-hover px-3 py-1.5 text-xs">
                        <span className="font-semibold">{m.name}</span> ({m.role}) · {m.diet} ·{" "}
                        {formatInr(m.subtotal)}{" "}
                        {m.dietCompliant ? (
                          <CheckCircle2 className="inline h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <AlertTriangle className="inline h-3.5 w-3.5 text-danger" />
                        )}
                      </div>
                    ))}
                  </div>

                  {g.items.length > 0 ? (
                    <div className="divide-y divide-border rounded-sm border border-border text-sm">
                      {g.items.map((item) => (
                        <div key={item.id} className="flex items-center justify-between px-3 py-2">
                          <div>
                            <span className="font-medium">{item.name}</span>{" "}
                            <span className="font-mono text-[11px] text-muted">({item.dishExternalId})</span>
                            <span className="ml-2 text-xs text-muted">added by {item.memberName}</span>
                          </div>
                          <span className="font-semibold">
                            {item.quantity}× · {formatInr(item.lineTotal)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {g.status === "OPEN" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={dishInputs[g.id] ?? ""}
                        onChange={(e) => setDishInputs((prev) => ({ ...prev, [g.id]: e.target.value }))}
                        placeholder="Dish ID (e.g. D0001)"
                        className="max-w-[200px]"
                      />
                      <Button variant="secondary" size="sm" onClick={() => void handleAddItem(g.id)}>
                        <Plus className="h-4 w-4" /> Add my item
                      </Button>

                      {g.hostUserId === user.id && g.items.length > 0 ? (
                        <div className="ml-auto flex flex-wrap items-center gap-3">
                          {g.requiresHighValueApproval ? (
                            <label className="inline-flex items-center gap-1.5 text-xs text-amber-400">
                              <input
                                type="checkbox"
                                checked={Boolean(highValueMap[g.id])}
                                onChange={(e) =>
                                  setHighValueMap((prev) => ({ ...prev, [g.id]: e.target.checked }))
                                }
                              />
                              Approve &gt; ₹2,000
                            </label>
                          ) : null}
                          <Button
                            size="sm"
                            onClick={() => void handleFinalize(g)}
                            disabled={g.requiresHighValueApproval && !highValueMap[g.id]}
                          >
                            Finalize {formatInr(g.charges.totalAmount)}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : g.finalOrderId ? (
                    <Link href={`/orders/${g.finalOrderId}`}>
                      <Button variant="secondary" size="sm">Track finalized order</Button>
                    </Link>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
