"use client";

import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useAuthSession } from "@/features/auth/auth-session";
import { shortAddress, useWalletAuth } from "@/features/auth/use-wallet-auth";
import { findCreatorBlock, subscribeBlockedCreators } from "@/features/admin/creator-moderation";

export type CreatorType = "individual" | "academic" | "company" | "community";

export type CreatorProfile = {
  organizationName: string;
  creatorType: CreatorType;
  researchFocus: string;
  website: string;
};

const STORAGE_KEY = "sb-creator-profile";
const CHANGE_EVENT = "sb-creator-profile-change";

const creatorTypeLabels: Record<CreatorType, string> = {
  individual: "Individual researcher",
  academic: "Academic / University lab",
  company: "Company / Startup",
  community: "DAO / Community",
};

function readProfile(): CreatorProfile | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<CreatorProfile>;
    if (!parsed.organizationName || typeof parsed.organizationName !== "string") {
      return null;
    }
    const creatorType: CreatorType =
      parsed.creatorType === "individual" ||
      parsed.creatorType === "academic" ||
      parsed.creatorType === "company" ||
      parsed.creatorType === "community"
        ? parsed.creatorType
        : "individual";
    return {
      organizationName: parsed.organizationName,
      creatorType,
      researchFocus: typeof parsed.researchFocus === "string" ? parsed.researchFocus : "",
      website: typeof parsed.website === "string" ? parsed.website : "",
    };
  } catch {
    return null;
  }
}

function writeProfile(profile: CreatorProfile): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribeProfile(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(CHANGE_EVENT, onStoreChange);
  };
}

let cachedRaw: string | null = null;
let cachedProfile: CreatorProfile | null = null;

function getProfileSnapshot(): CreatorProfile | null {
  if (typeof window === "undefined") {
    return null;
  }
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedProfile = readProfile();
  }
  return cachedProfile;
}

export function CreatorDetailsGate({ children }: { children: React.ReactNode }) {
  const { session } = useAuthSession();
  const {
    address,
    connecting,
    ready,
    phase,
    busy,
    error: authError,
    prepared,
    signMessage,
    onConnect,
    onSignIn,
    onDisconnect,
    onRetry,
  } = useWalletAuth();
  const saved = useSyncExternalStore(subscribeProfile, getProfileSnapshot, () => null);
  const blockedEntry = useSyncExternalStore(
    subscribeBlockedCreators,
    () => findCreatorBlock(session?.walletAddress, saved?.organizationName),
    () => null,
  );
  const [editing, setEditing] = useState(false);
  const [organizationName, setOrganizationName] = useState("");
  const [creatorType, setCreatorType] = useState<CreatorType>("individual");
  const [researchFocus, setResearchFocus] = useState("");
  const [website, setWebsite] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!session) {
    return (
      <section
        className="surface animate-in fade-in slide-in-from-bottom-2 mt-6 max-w-xl p-6 duration-300"
        aria-labelledby="creator-signin-heading"
      >
        <p className="text-xs font-semibold tracking-[0.14em] text-brand-green uppercase">Creator access</p>
        <h2 id="creator-signin-heading" className="mt-2 text-xl font-semibold">
          Sign in with Phantom to continue
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Connect your Phantom wallet and approve the sign-in request before creating a challenge. Signing in is free
          and does not send SOL.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          {!address ? (
            <Button type="button" disabled={busy || !ready} onClick={() => void onConnect()}>
              {phase === "connecting" || connecting ? "Connecting…" : ready ? "Connect Phantom" : "Checking session…"}
            </Button>
          ) : (
            <>
              <Button type="button" disabled={busy || !signMessage || !prepared} onClick={onSignIn}>
                {phase === "signing" ? "Waiting for signature…" : prepared ? "Sign in to continue" : "Preparing…"}
              </Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() => void onDisconnect()}>
                Disconnect ({shortAddress(address)})
              </Button>
            </>
          )}
        </div>
        {authError ? (
          <div
            className="animate-in fade-in slide-in-from-top-1 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-sm text-destructive duration-200"
            role="alert"
          >
            <span>{authError}</span>
            {/unavailable|unreachable/i.test(authError) ? (
              <Button type="button" size="sm" variant="outline" onClick={onRetry}>
                Retry
              </Button>
            ) : null}
          </div>
        ) : null}
      </section>
    );
  }

  if (blockedEntry) {
    return (
      <section
        className="mt-6 max-w-2xl rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm leading-6"
        role="alert"
      >
        <p className="font-semibold text-destructive">Creator publishing restricted</p>
        <p className="mt-2 text-foreground">
          This creator wallet or organization (<code className="font-mono">{blockedEntry.identifier}</code>) has been
          blocked by an administrator based on solver feedback.
        </p>
        <p className="mt-2 text-muted-foreground">Reason: {blockedEntry.reason}</p>
      </section>
    );
  }

  const showForm = !saved || editing;

  function openEditor() {
    if (saved) {
      setOrganizationName(saved.organizationName);
      setCreatorType(saved.creatorType);
      setResearchFocus(saved.researchFocus);
      setWebsite(saved.website);
    }
    setError(null);
    setEditing(true);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedOrg = organizationName.trim();
    if (trimmedOrg.length < 2) {
      setError("Enter your organization or creator name (at least 2 characters).");
      return;
    }
    writeProfile({
      organizationName: trimmedOrg,
      creatorType,
      researchFocus: researchFocus.trim(),
      website: website.trim(),
    });
    setError(null);
    setEditing(false);
  }

  if (showForm) {
    return (
      <section
        className="surface animate-in fade-in slide-in-from-bottom-2 mt-6 max-w-2xl p-6 duration-300"
        aria-labelledby="creator-details-heading"
      >
        <p className="text-xs font-semibold tracking-[0.14em] text-brand-green uppercase">Step 1 · Creator details</p>
        <h2 id="creator-details-heading" className="mt-2 text-xl font-semibold">
          Tell us about your organization or research group
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Add a few basic details before creating your challenge. No email, password, or KYC is required—this is
          stored locally in your browser.
        </p>
        <form className="mt-6 grid gap-4" onSubmit={handleSubmit}>
          <div>
            <Label htmlFor="creator-org-name">Organization or creator name *</Label>
            <Input
              id="creator-org-name"
              value={organizationName}
              onChange={(event) => setOrganizationName(event.target.value)}
              placeholder="e.g. Applied Reasoning Lab"
              className="mt-1.5"
              required
            />
          </div>
          <div>
            <Label htmlFor="creator-type">Creator type</Label>
            <Select
              id="creator-type"
              value={creatorType}
              onChange={(event) => setCreatorType(event.target.value as CreatorType)}
              className="mt-1.5"
            >
              {Object.entries(creatorTypeLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="creator-focus">Research focus or domain (optional)</Label>
            <Input
              id="creator-focus"
              value={researchFocus}
              onChange={(event) => setResearchFocus(event.target.value)}
              placeholder="e.g. Deductive logic, cipher analysis, math reasoning"
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor="creator-website">Website or reference URL (optional)</Label>
            <Input
              id="creator-website"
              type="url"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
              placeholder="https://example.org"
              className="mt-1.5"
            />
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button type="submit">Continue to challenge builder</Button>
            {saved ? (
              <Button type="button" variant="outline" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            ) : null}
          </div>
        </form>
      </section>
    );
  }

  return (
    <div>
      <div className="surface mt-4 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="font-medium text-foreground">{saved.organizationName}</span>
          <span className="text-muted-foreground">· {creatorTypeLabels[saved.creatorType]}</span>
          {saved.researchFocus ? <span className="text-muted-foreground">· {saved.researchFocus}</span> : null}
        </div>
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={openEditor}>
          Edit details
        </Button>
      </div>
      {children}
    </div>
  );
}
