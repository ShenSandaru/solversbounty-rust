"use client";

import { formatLamportsAsSol } from "@solversbounty/shared";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiBaseUrl } from "@/features/auth/auth-client";
import { useAuthSession } from "@/features/auth/auth-session";
import { shortAddress } from "@/features/auth/short-address";
import { devnetExplorerTxUrl, feedbackTagLabels } from "@/features/bounties/review-transaction";
import {
  blockCreator,
  readAllOnChainReviews,
  readBlockedCreators,
  subscribeAllOnChainReviews,
  subscribeBlockedCreators,
  unblockCreator,
} from "./creator-moderation";

type AdminCreatorSummary = {
  id: string;
  walletAddress: string;
  bountyCount: number;
  activeCount: number;
  latestBountyAt: string | null;
};

type AdminPayoutRow = {
  id: string;
  bountyId: string;
  amountLamports: string;
  status: string;
  destination: string;
  sendCount: number;
  lastError: string | null;
  signature: string | null;
};

type WidgetId = "stats" | "creators" | "reviews" | "moderation" | "payouts" | "session";

type WidgetConfig = {
  id: WidgetId;
  label: string;
  visible: boolean;
};

const DEFAULT_WIDGETS: WidgetConfig[] = [
  { id: "stats", label: "Platform overview", visible: true },
  { id: "creators", label: "Creators directory", visible: true },
  { id: "reviews", label: "On-chain solver reviews", visible: true },
  { id: "moderation", label: "Block & moderation", visible: true },
  { id: "payouts", label: "Payouts monitor", visible: true },
  { id: "session", label: "Admin session", visible: true },
];

const LAYOUT_KEY = "sb-admin-dashboard-layout";

function loadLayout(): WidgetConfig[] {
  if (typeof window === "undefined") {
    return DEFAULT_WIDGETS;
  }
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY);
    if (!raw) {
      return DEFAULT_WIDGETS;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return DEFAULT_WIDGETS;
    }
    const validIds = new Set<WidgetId>(DEFAULT_WIDGETS.map((w) => w.id));
    const result: WidgetConfig[] = [];
    const seen = new Set<WidgetId>();
    for (const item of parsed) {
      if (
        item &&
        typeof item === "object" &&
        "id" in item &&
        validIds.has((item as WidgetConfig).id) &&
        !seen.has((item as WidgetConfig).id)
      ) {
        const def = DEFAULT_WIDGETS.find((w) => w.id === (item as WidgetConfig).id)!;
        seen.add(def.id);
        result.push({
          id: def.id,
          label: def.label,
          visible: typeof (item as WidgetConfig).visible === "boolean" ? (item as WidgetConfig).visible : true,
        });
      }
    }
    for (const def of DEFAULT_WIDGETS) {
      if (!seen.has(def.id)) {
        result.push(def);
      }
    }
    return result;
  } catch {
    return DEFAULT_WIDGETS;
  }
}

export function AdminModerationPanel({
  adminWallet,
  onLogout,
  onDisconnect,
  busy,
}: {
  adminWallet: string;
  onLogout: () => void;
  onDisconnect: () => void;
  busy: boolean;
}) {
  const { session } = useAuthSession();
  const reviews = useSyncExternalStore(subscribeAllOnChainReviews, readAllOnChainReviews, () => []);
  const blocked = useSyncExternalStore(subscribeBlockedCreators, readBlockedCreators, () => []);

  const [widgets, setWidgets] = useState<WidgetConfig[]>(() => loadLayout());
  const [customizing, setCustomizing] = useState(false);

  const [creators, setCreators] = useState<AdminCreatorSummary[] | null>(null);
  const [creatorsError, setCreatorsError] = useState<string | null>(null);
  const [creatorQuery, setCreatorQuery] = useState("");

  const [payouts, setPayouts] = useState<AdminPayoutRow[] | null>(null);
  const [payoutsError, setPayoutsError] = useState<string | null>(null);
  const [runningPayouts, setRunningPayouts] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const [identifier, setIdentifier] = useState("");
  const [reason, setReason] = useState("");

  const showToast = useCallback((kind: "success" | "error", text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const persistWidgets = useCallback((next: WidgetConfig[]) => {
    setWidgets(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(next));
    }
  }, []);

  const toggleWidget = useCallback(
    (id: WidgetId) => {
      persistWidgets(widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)));
    },
    [persistWidgets, widgets],
  );

  const moveWidget = useCallback(
    (index: number, direction: -1 | 1) => {
      const target = index + direction;
      if (target < 0 || target >= widgets.length) {
        return;
      }
      const next = [...widgets];
      const [moved] = next.splice(index, 1);
      if (moved) {
        next.splice(target, 0, moved);
        persistWidgets(next);
      }
    },
    [persistWidgets, widgets],
  );

  const fetchData = useCallback(async (withToast = false) => {
    setRefreshing(true);
    try {
      const [creatorsRes, payoutsRes] = await Promise.all([
        fetch(`${apiBaseUrl()}/admin/creators`, {
          method: "GET",
          credentials: "include",
          cache: "no-store",
        }),
        fetch(`${apiBaseUrl()}/admin/payouts`, {
          method: "GET",
          credentials: "include",
          cache: "no-store",
        }),
      ]);

      if (creatorsRes.ok) {
        setCreators((await creatorsRes.json()) as AdminCreatorSummary[]);
        setCreatorsError(null);
      } else {
        setCreatorsError("We couldn't load the creators list right now. Please try refreshing in a moment.");
      }

      if (payoutsRes.ok) {
        setPayouts((await payoutsRes.json()) as AdminPayoutRow[]);
        setPayoutsError(null);
      } else {
        setPayoutsError("We couldn't load payout records right now. Please try refreshing.");
      }

      if (withToast) {
        showToast("success", "Dashboard data is up to date.");
      }
    } catch {
      setCreatorsError("Unable to connect right now. Please check your connection and try again.");
      if (withToast) {
        showToast("error", "Unable to connect right now. Please try again.");
      }
    } finally {
      setRefreshing(false);
    }
  }, [showToast]);

  useEffect(() => {
    void fetchData(false);
  }, [fetchData]);

  const blockedSet = new Set(blocked.map((item) => item.identifier.toLowerCase()));
  const totalBounties = (creators ?? []).reduce((sum, c) => sum + c.bountyCount, 0);
  const activeBounties = (creators ?? []).reduce((sum, c) => sum + c.activeCount, 0);
  const filteredCreators = (creators ?? []).filter((c) =>
    c.walletAddress.toLowerCase().includes(creatorQuery.trim().toLowerCase()),
  );

  const freezeCreatorOnServer = useCallback(
    async (walletAddress: string) => {
      if (!session?.csrfToken) {
        return;
      }
      try {
        await fetch(`${apiBaseUrl()}/admin/creators/${encodeURIComponent(walletAddress)}/freeze`, {
          method: "POST",
          credentials: "include",
          headers: { "X-CSRF-Token": session.csrfToken },
        });
        await fetchData(false);
      } catch {
        // local block still applies if API hasn't been restarted yet
      }
    },
    [fetchData, session?.csrfToken],
  );

  function handleBlockSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = identifier.trim();
    if (!trimmed) {
      return;
    }
    blockCreator({
      identifier: trimmed,
      reason: reason.trim() || "Blocked by admin based on solver feedback.",
      blockedBy: adminWallet,
    });
    void freezeCreatorOnServer(trimmed);
    setIdentifier("");
    setReason("");
    showToast("success", `Blocked "${trimmed}" and froze their ongoing active bounties.`);
  }

  function renderWidget(id: WidgetId) {
    if (id === "stats") {
      const confirmedPayouts = (payouts ?? []).filter((p) => p.status === "confirmed").length;
      const pendingPayouts = (payouts ?? []).filter((p) => p.status === "pending" || p.status === "submitted").length;
      const failedPayouts = (payouts ?? []).filter((p) => p.status === "failed").length;
      const totalPayouts = (payouts ?? []).length;

      const activityBars = [
        { label: "Creators", value: creators?.length ?? 0, color: "bg-brand-green" },
        { label: "Total bounties", value: totalBounties, color: "bg-brand-purple" },
        { label: "Active", value: activeBounties, color: "bg-brand-green/80" },
        { label: "Reviews", value: reviews.length, color: "bg-sky-400" },
        { label: "Blocked", value: blocked.length, color: "bg-destructive" },
      ];
      const maxActivity = Math.max(1, ...activityBars.map((b) => b.value));

      const payoutBars = [
        { label: "Confirmed", value: confirmedPayouts, color: "bg-brand-green" },
        { label: "Pending / Submitted", value: pendingPayouts, color: "bg-warning" },
        { label: "Failed", value: failedPayouts, color: "bg-destructive" },
      ];

      return (
        <section key="stats" className="grid gap-4" aria-label="Platform overview and charts">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="surface p-5 transition-all duration-200 hover:border-brand-green/40">
              <p className="text-xs font-medium text-muted-foreground uppercase">Creators</p>
              <p className="mt-2 text-2xl font-semibold">{creators ? creators.length : "—"}</p>
              <p className="mt-1 text-xs text-muted-foreground">{totalBounties} total bounties</p>
            </div>
            <div className="surface p-5 transition-all duration-200 hover:border-brand-green/40">
              <p className="text-xs font-medium text-muted-foreground uppercase">Active bounties</p>
              <p className="mt-2 text-2xl font-semibold text-brand-green">{creators ? activeBounties : "—"}</p>
              <p className="mt-1 text-xs text-muted-foreground">Live on marketplace</p>
            </div>
            <div className="surface p-5 transition-all duration-200 hover:border-brand-green/40">
              <p className="text-xs font-medium text-muted-foreground uppercase">On-chain reviews</p>
              <p className="mt-2 text-2xl font-semibold">{reviews.length}</p>
              <p className="mt-1 text-xs text-muted-foreground">Devnet SPL Memo</p>
            </div>
            <div className="surface p-5 transition-all duration-200 hover:border-destructive/40">
              <p className="text-xs font-medium text-muted-foreground uppercase">Blocked creators</p>
              <p className="mt-2 text-2xl font-semibold text-destructive">{blocked.length}</p>
              <p className="mt-1 text-xs text-muted-foreground">Restricted from publishing</p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="surface p-5">
              <p className="text-xs font-semibold tracking-[0.14em] text-brand-green uppercase">Activity chart</p>
              <h3 className="mt-1 text-sm font-semibold">Platform distribution</h3>
              <div className="mt-4 flex h-36 items-end gap-3 px-2">
                {activityBars.map((bar) => {
                  const pct = Math.max(8, Math.round((bar.value / maxActivity) * 100));
                  return (
                    <div key={bar.label} className="flex flex-1 flex-col items-center gap-1.5">
                      <span className="text-xs font-semibold text-foreground">{bar.value}</span>
                      <div className="flex h-24 w-full items-end justify-center rounded-md bg-secondary/40 p-1">
                        <div
                          className={`w-full rounded-sm ${bar.color} transition-all duration-500`}
                          style={{ height: `${pct}%` }}
                          title={`${bar.label}: ${bar.value}`}
                        />
                      </div>
                      <span className="truncate text-[11px] text-muted-foreground">{bar.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="surface p-5">
              <p className="text-xs font-semibold tracking-[0.14em] text-brand-green uppercase">Treasury chart</p>
              <h3 className="mt-1 text-sm font-semibold">Payouts breakdown ({totalPayouts} total)</h3>
              <div className="mt-4 grid gap-3">
                {payoutBars.map((bar) => {
                  const pct = totalPayouts > 0 ? Math.round((bar.value / totalPayouts) * 100) : 0;
                  return (
                    <div key={bar.label}>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">{bar.label}</span>
                        <span className="font-medium text-foreground">
                          {bar.value} ({pct}%)
                        </span>
                      </div>
                      <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-secondary/60">
                        <div
                          className={`h-full rounded-full ${bar.color} transition-all duration-500`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      );
    }

    if (id === "creators") {
      return (
        <section key="creators" className="surface p-6" aria-labelledby="admin-creators-heading">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold tracking-[0.14em] text-brand-green uppercase">Creators directory</p>
              <h2 id="admin-creators-heading" className="mt-1 text-lg font-semibold">
                Creators ({creators ? creators.length : "…"})
              </h2>
            </div>
            <Input
              value={creatorQuery}
              onChange={(event) => setCreatorQuery(event.target.value)}
              placeholder="Filter by wallet address..."
              className="w-full sm:w-64"
            />
          </div>

          {creatorsError ? (
            <p className="mt-4 text-sm text-destructive" role="alert">
              {creatorsError}
            </p>
          ) : creators === null ? (
            <p className="mt-4 text-sm text-muted-foreground">Loading creators…</p>
          ) : filteredCreators.length === 0 ? (
            <p className="mt-4 rounded-lg border border-border bg-background/60 p-4 text-sm text-muted-foreground">
              {creators.length === 0 ? "No creators have published a bounty yet." : "No creators match your filter."}
            </p>
          ) : (
            <ul className="mt-4 grid gap-3">
              {filteredCreators.map((creator) => {
                const isBlocked = blockedSet.has(creator.walletAddress.toLowerCase());
                return (
                  <li
                    key={creator.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/70 px-4 py-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-medium text-foreground" title={creator.walletAddress}>
                        {shortAddress(creator.walletAddress)}{" "}
                        <span className="hidden text-muted-foreground sm:inline">({creator.walletAddress})</span>
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {creator.bountyCount} {creator.bountyCount === 1 ? "bounty" : "bounties"} ·{" "}
                        {creator.activeCount} active
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {isBlocked ? (
                        <>
                          <span className="rounded-full border border-destructive/40 bg-destructive/10 px-2.5 py-0.5 text-xs font-medium text-destructive">
                            Blocked
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => unblockCreator(creator.walletAddress)}
                          >
                            Unblock
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="border-destructive/50 text-destructive hover:bg-destructive/10"
                          onClick={() => {
                            blockCreator({
                              identifier: creator.walletAddress,
                              reason: "Blocked by admin based on solver feedback.",
                              blockedBy: adminWallet,
                            });
                            void freezeCreatorOnServer(creator.walletAddress);
                          }}
                        >
                          Block
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      );
    }

    if (id === "reviews") {
      return (
        <section key="reviews" className="surface p-6" aria-labelledby="admin-reviews-heading">
          <p className="text-xs font-semibold tracking-[0.14em] text-brand-green uppercase">Solver feedback</p>
          <h2 id="admin-reviews-heading" className="mt-1 text-lg font-semibold">
            On-chain solver reviews ({reviews.length})
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Review Devnet SPL Memo feedback submitted by solvers to spot misleading or low-quality challenges.
          </p>

          {reviews.length === 0 ? (
            <p className="mt-5 rounded-lg border border-border bg-background/60 p-4 text-sm text-muted-foreground">
              No on-chain solver reviews recorded in this browser yet.
            </p>
          ) : (
            <ul className="mt-5 grid gap-3">
              {reviews.map((item) => (
                <li key={item.signature} className="rounded-lg border border-border bg-background/70 p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
                      {item.rating}★ · {feedbackTagLabels[item.tag]}
                    </span>
                    <a
                      href={devnetExplorerTxUrl(item.signature)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-xs text-brand-green underline underline-offset-4"
                    >
                      {item.signature.slice(0, 8)}…{item.signature.slice(-8)} ↗
                    </a>
                  </div>
                  {item.comment ? <p className="mt-2 text-muted-foreground">{item.comment}</p> : null}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <Link
                      href={`/bounties/${item.bountyId}`}
                      className="underline underline-offset-4 hover:text-foreground"
                    >
                      Bounty {item.bountyId.slice(0, 8)}…
                    </Link>
                    <span>
                      Solver: {item.walletAddress.slice(0, 6)}…{item.walletAddress.slice(-4)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      );
    }

    if (id === "moderation") {
      return (
        <section key="moderation" className="surface p-6" aria-labelledby="admin-block-heading">
          <p className="text-xs font-semibold tracking-[0.14em] text-destructive uppercase">Moderation</p>
          <h2 id="admin-block-heading" className="mt-1 text-lg font-semibold">
            Block organizer or creator
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Restrict a creator wallet address or organization name from publishing new challenges.
          </p>

          <form className="mt-5 grid gap-3" onSubmit={handleBlockSubmit}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="block-identifier">Creator wallet address or organization name *</Label>
                <Input
                  id="block-identifier"
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  placeholder="Wallet address or organization name"
                  className="mt-1.5"
                  required
                />
              </div>
              <div>
                <Label htmlFor="block-reason">Reason (optional)</Label>
                <Input
                  id="block-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="e.g. Repeated ambiguous questions"
                  className="mt-1.5"
                />
              </div>
            </div>
            <div>
              <Button
                type="submit"
                variant="outline"
                size="sm"
                className="border-destructive/50 text-destructive transition-all duration-150 hover:bg-destructive/10 active:scale-[0.98]"
              >
                Block creator
              </Button>
            </div>
          </form>

          <div className="mt-6 border-t border-border pt-5">
            <h3 className="text-sm font-semibold">Blocked creators ({blocked.length})</h3>
            {blocked.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">No creators are currently blocked.</p>
            ) : (
              <ul className="mt-3 grid gap-2.5">
                {blocked.map((item) => (
                  <li
                    key={item.identifier}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs font-medium text-foreground">{item.identifier}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{item.reason}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => unblockCreator(item.identifier)}
                    >
                      Unblock
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      );
    }

    if (id === "payouts") {
      async function runPayoutWorker() {
        if (!session?.csrfToken) {
          return;
        }
        setRunningPayouts(true);
        try {
          const res = await fetch(`${apiBaseUrl()}/admin/payouts/run`, {
            method: "POST",
            credentials: "include",
            headers: { "X-CSRF-Token": session.csrfToken },
          });
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          showToast("success", "Payout worker triggered. Checking Devnet confirmations…");
          await fetchData(false);
          setTimeout(() => {
            void fetchData(false);
          }, 2500);
        } catch {
          showToast("error", "Could not trigger the payout worker.");
        } finally {
          setRunningPayouts(false);
        }
      }

      return (
        <section
          key="payouts"
          className="surface animate-in fade-in slide-in-from-bottom-2 p-6 transition-all duration-300"
          aria-labelledby="admin-payouts-heading"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold tracking-[0.14em] text-brand-green uppercase">Treasury ops</p>
              <h2 id="admin-payouts-heading" className="mt-1 text-lg font-semibold">
                Payouts monitor ({payouts ? payouts.length : "…"})
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={runningPayouts}
                className="transition-all duration-150 active:scale-[0.98]"
                onClick={() => void runPayoutWorker()}
              >
                {runningPayouts ? "Running worker…" : "Run payout worker"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={refreshing}
                className="transition-all duration-150 active:scale-[0.98]"
                onClick={() => void fetchData(true)}
              >
                {refreshing ? "Refreshing…" : "Refresh"}
              </Button>
            </div>
          </div>
          {payoutsError ? (
            <p className="mt-4 text-sm text-destructive">{payoutsError}</p>
          ) : payouts === null ? (
            <div className="mt-4 grid gap-2">
              <div className="h-12 animate-pulse rounded-lg border border-border bg-background/60" />
              <div className="h-12 animate-pulse rounded-lg border border-border bg-background/60" />
            </div>
          ) : payouts.length === 0 ? (
            <p className="mt-4 rounded-lg border border-border bg-background/60 p-4 text-sm text-muted-foreground">
              No payout records yet.
            </p>
          ) : (
            <ul className="mt-4 grid gap-2.5">
              {payouts.slice(0, 20).map((p) => {
                const statusStyle =
                  p.status === "confirmed"
                    ? "border-brand-green/40 bg-brand-green/10 text-brand-green"
                    : p.status === "failed"
                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                      : "border-warning/40 bg-warning/10 text-warning";
                let solAmount = "0 SOL";
                try {
                  solAmount = `${formatLamportsAsSol(BigInt(p.amountLamports))} SOL`;
                } catch {
                  solAmount = `${p.amountLamports} lamports`;
                }
                return (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/70 px-4 py-3 text-xs transition-all duration-200 hover:border-brand-green/40"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground">{solAmount}</span>
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${statusStyle}`}>
                          {p.status}
                        </span>
                        <span className="font-mono text-muted-foreground" title={p.destination}>
                          → {shortAddress(p.destination)}
                        </span>
                      </div>
                      <p className="mt-1 text-muted-foreground">
                        Bounty {p.bountyId.slice(0, 8)}… · Attempts: {p.sendCount}
                        {p.lastError ? ` · Error: ${p.lastError}` : ""}
                      </p>
                    </div>
                    {p.signature ? (
                      <a
                        href={devnetExplorerTxUrl(p.signature)}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-xs text-brand-green underline underline-offset-4"
                      >
                        {p.signature.slice(0, 8)}…{p.signature.slice(-6)} ↗
                      </a>
                    ) : (
                      <span className="text-muted-foreground">Awaiting broadcast</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      );
    }

    return (
      <section key="session" className="surface p-6" aria-labelledby="admin-session-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-[0.14em] text-brand-green uppercase">Admin session</p>
            <h2 id="admin-session-heading" className="mt-1 text-lg font-semibold">
              Signed in as {shortAddress(adminWallet)}
            </h2>
            <p className="mt-1 font-mono text-xs text-muted-foreground">{adminWallet}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onDisconnect}>
              Disconnect
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onLogout}>
              Log out
            </Button>
          </div>
        </div>
      </section>
    );
  }

  const searchParams = useSearchParams();
  const activeSection = searchParams.get("section");
  const focusedWidget: WidgetId | null =
    activeSection === "creators" ||
    activeSection === "reviews" ||
    activeSection === "moderation" ||
    activeSection === "payouts"
      ? activeSection
      : null;

  const toastBanner = toast ? (
    <div
      className={`animate-in fade-in slide-in-from-top-2 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm duration-200 ${
        toast.kind === "success"
          ? "border-brand-green/40 bg-brand-green/10 text-foreground"
          : "border-destructive/40 bg-destructive/10 text-destructive"
      }`}
      role="status"
    >
      <span>{toast.text}</span>
      <button
        type="button"
        onClick={() => setToast(null)}
        className="text-xs text-muted-foreground hover:text-foreground"
      >
        Dismiss
      </button>
    </div>
  ) : null;

  if (focusedWidget) {
    return (
      <div className="animate-in fade-in slide-in-from-bottom-2 mt-6 grid gap-6 duration-300">
        {toastBanner}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/60 px-4 py-3">
          <p className="text-sm text-muted-foreground">
            Viewing focused section: <span className="font-medium capitalize text-foreground">{focusedWidget}</span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={refreshing}
              className="transition-all duration-150 active:scale-[0.98]"
              onClick={() => void fetchData(true)}
            >
              {refreshing ? "Refreshing…" : "Refresh data"}
            </Button>
            <Button size="sm" variant="outline" asChild>
              <Link href="/admin">All widgets (Overview)</Link>
            </Button>
          </div>
        </div>
        {renderWidget(focusedWidget)}
      </div>
    );
  }

  return (
    <div className="animate-in fade-in slide-in-from-bottom-2 mt-6 grid gap-6 duration-300">
      {toastBanner}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/60 px-4 py-3">
        <p className="text-sm text-muted-foreground">
          Customize your admin dashboard: show, hide, or reorder sections.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={refreshing}
            className="transition-all duration-150 active:scale-[0.98]"
            onClick={() => void fetchData(true)}
          >
            {refreshing ? "Refreshing…" : "Refresh data"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={customizing ? "default" : "outline"}
            className="transition-all duration-150 active:scale-[0.98]"
            onClick={() => setCustomizing((v) => !v)}
          >
            {customizing ? "Done customizing" : "Customize dashboard"}
          </Button>
        </div>
      </div>

      {customizing ? (
        <section className="surface p-5" aria-label="Customize dashboard widgets">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Dashboard widgets</h2>
            <Button type="button" size="sm" variant="ghost" onClick={() => persistWidgets(DEFAULT_WIDGETS)}>
              Reset default layout
            </Button>
          </div>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {widgets.map((widget, index) => (
              <li
                key={widget.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/70 px-3 py-2 text-sm"
              >
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={widget.visible}
                    onChange={() => toggleWidget(widget.id)}
                    className="h-4 w-4 accent-brand-green"
                  />
                  <span>{widget.label}</span>
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => moveWidget(index, -1)}
                    aria-label={`Move ${widget.label} up`}
                    className="rounded border border-border px-1.5 py-0.5 text-xs disabled:opacity-40"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={index === widgets.length - 1}
                    onClick={() => moveWidget(index, 1)}
                    aria-label={`Move ${widget.label} down`}
                    className="rounded border border-border px-1.5 py-0.5 text-xs disabled:opacity-40"
                  >
                    ↓
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {widgets.filter((w) => w.visible).map((w) => renderWidget(w.id))}
    </div>
  );
}
