"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { shortAddress, useWalletAuth } from "@/features/auth/use-wallet-auth";
import { AdminModerationPanel } from "./admin-moderation-panel";

export function AdminLoginPage() {
  const {
    session,
    address,
    connected,
    connecting,
    wallet,
    ready,
    phase,
    busy,
    error,
    prepared,
    mismatch,
    signMessage,
    onConnect,
    onSignIn,
    onDisconnect,
    onLogout,
  } = useWalletAuth();

  const isAdmin = session?.role === "admin";

  if (isAdmin && session) {
    return (
      <PageContainer>
        <PageHeader
          eyebrow="Administrator"
          title="Admin dashboard"
          description="Monitor creators, review on-chain solver feedback, manage creator blocks, and inspect payouts."
        />
        <AdminModerationPanel
          adminWallet={session.walletAddress}
          busy={busy}
          onDisconnect={() => void onDisconnect()}
          onLogout={() => void onLogout()}
        />
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Administrator"
        title="Admin sign-in"
        description="Sign in with an allowlisted Phantom wallet to access the Admin dashboard."
      />

      <section className="surface animate-in fade-in slide-in-from-bottom-2 mt-8 max-w-xl p-6 duration-300" aria-labelledby="admin-login-heading">
        <h2 id="admin-login-heading" className="text-lg font-semibold">
          Wallet session
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Connect your Phantom wallet and approve the sign-in request to access the Admin dashboard.
        </p>

        <div className="mt-5 flex flex-wrap gap-2">
          {address ? (
            <Button type="button" variant="outline" disabled={busy} onClick={() => void onDisconnect()}>
              Disconnect
            </Button>
          ) : (
            <Button type="button" disabled={busy || !ready} onClick={() => void onConnect()}>
              {phase === "connecting" || connecting ? "Connecting" : "Connect Phantom"}
            </Button>
          )}
          {session && !isAdmin ? (
            <Button type="button" disabled={busy} onClick={() => void onLogout()}>
              {phase === "logging-out" ? "Switching session..." : "Switch to admin sign-in"}
            </Button>
          ) : session ? (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void onLogout()}>
              {phase === "logging-out" ? "Signing out" : "Log out"}
            </Button>
          ) : address ? (
            <Button type="button" disabled={busy || !signMessage || !prepared} onClick={onSignIn}>
              {phase === "signing" ? "Waiting for signature" : prepared ? "Sign in as admin wallet" : "Preparing sign-in"}
            </Button>
          ) : null}
        </div>

        <dl className="mt-5 grid gap-3 text-sm">
          <div>
            <dt className="text-muted-foreground">Connected wallet</dt>
            <dd className="mt-1 font-mono">{address ? shortAddress(address) : ready ? "None" : "Checking…"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Server session</dt>
            <dd className="mt-1">
              {session
                ? `${shortAddress(session.walletAddress)}${session.role === "admin" ? " · admin" : " · user"}${
                    wallet?.adapter.name ? ` · ${wallet.adapter.name}` : ""
                  }${connected ? "" : " · wallet disconnected"}`
                : "Not signed in"}
            </dd>
          </div>
        </dl>

        {mismatch ? (
          <p className="mt-4 text-sm text-muted-foreground">
            The connected wallet differs from the signed-in wallet. Disconnect or log out before continuing.
          </p>
        ) : null}
        {address && !signMessage && !session ? (
          <p className="mt-4 text-sm text-muted-foreground">
            This wallet cannot sign in. It does not support message signing.
          </p>
        ) : null}
        {error ? (
          <p
            className="animate-in fade-in slide-in-from-top-1 mt-4 rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-sm text-destructive duration-200"
            role="alert"
          >
            {error}
          </p>
        ) : null}
      </section>

      {session && !isAdmin ? (
        <div
          className="animate-in fade-in slide-in-from-top-1 mt-6 max-w-xl rounded-xl border border-warning/40 bg-warning/[0.07] px-4 py-3 text-sm leading-6 text-muted-foreground duration-200"
          role="status"
        >
          This wallet does not have administrator access. Please switch to an authorized admin wallet and sign in again.
        </div>
      ) : null}
    </PageContainer>
  );
}
