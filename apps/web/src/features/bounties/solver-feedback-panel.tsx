"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  buildReviewMemo,
  buildReviewTransaction,
  devnetExplorerTxUrl,
  feedbackTagLabels,
  type FeedbackTag,
} from "./review-transaction";

type StoredOnChainReview = {
  signature: string;
  walletAddress: string;
  rating: number;
  tag: FeedbackTag;
  comment: string;
  memo: string;
  createdAt: string;
};

const CHANGE_EVENT = "sb-onchain-reviews-change";
const storageKey = (bountyId: string) => `sb-onchain-reviews:${bountyId}`;

const snapshotCache = new Map<string, { raw: string | null; parsed: StoredOnChainReview[] }>();

function readReviews(bountyId: string): StoredOnChainReview[] {
  if (typeof window === "undefined") {
    return [];
  }
  const raw = window.localStorage.getItem(storageKey(bountyId));
  const cached = snapshotCache.get(bountyId);
  if (cached && cached.raw === raw) {
    return cached.parsed;
  }
  let parsed: StoredOnChainReview[] = [];
  if (raw) {
    try {
      const value = JSON.parse(raw) as unknown;
      if (Array.isArray(value)) {
        parsed = value as StoredOnChainReview[];
      }
    } catch {
      parsed = [];
    }
  }
  snapshotCache.set(bountyId, { raw, parsed });
  return parsed;
}

function saveReview(bountyId: string, review: StoredOnChainReview): void {
  const next = [review, ...readReviews(bountyId)];
  window.localStorage.setItem(storageKey(bountyId), JSON.stringify(next));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribeReviews(onStoreChange: () => void): () => void {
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

export function SolverFeedbackPanel({ bountyId }: { bountyId: string }) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const reviews = useSyncExternalStore(
    subscribeReviews,
    () => readReviews(bountyId),
    () => [],
  );

  const [rating, setRating] = useState(5);
  const [tag, setTag] = useState<FeedbackTag>("clear_fair");
  const [comment, setComment] = useState("");
  const [phase, setPhase] = useState<"idle" | "sending" | "confirming">("idle");
  const [error, setError] = useState<string | null>(null);
  const [lastSignature, setLastSignature] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!publicKey) {
      setError("Connect your Phantom wallet to publish an on-chain review.");
      return;
    }
    setError(null);
    setLastSignature(null);
    setPhase("sending");
    try {
      const memo = buildReviewMemo({ bountyId, rating, tag, comment });
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const tx = buildReviewTransaction({
        from: publicKey,
        memo,
        recentBlockhash: blockhash,
      });
      const signature = await sendTransaction(tx, connection);
      setPhase("confirming");
      await connection.confirmTransaction(
        { signature, blockhash, lastValidBlockHeight },
        "confirmed",
      );
      saveReview(bountyId, {
        signature,
        walletAddress: publicKey.toBase58(),
        rating,
        tag,
        comment: comment.trim(),
        memo,
        createdAt: new Date().toISOString(),
      });
      setLastSignature(signature);
      setComment("");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      if (/reject|declin|cancel/i.test(message)) {
        setError("The wallet transaction was cancelled.");
      } else if (/insufficient|lamports|balance/i.test(message)) {
        setError("Your wallet needs a small amount of Devnet SOL to cover the network fee.");
      } else {
        setError("We couldn't publish your on-chain review right now. Please try again.");
      }
    } finally {
      setPhase("idle");
    }
  }

  return (
    <section className="surface mt-6 p-6" aria-labelledby="solver-feedback-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-brand-green uppercase">On-chain review</p>
          <h2 id="solver-feedback-heading" className="mt-1 text-lg font-semibold">
            Solver feedback (Solana Devnet Memo)
          </h2>
        </div>
        <span className="rounded-full border border-border bg-secondary px-2.5 py-1 text-xs text-muted-foreground">
          SPL Memo · 0 SOL transfer
        </span>
      </div>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        Rate this challenge and anchor your review on Solana Devnet using an SPL Memo transaction. Memo data is public
        on-chain and uses a tiny Devnet network fee.
      </p>

      <form className="mt-5 grid gap-4" onSubmit={(event) => void handleSubmit(event)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="feedback-rating">Rating</Label>
            <div className="mt-1.5 flex items-center gap-1.5" role="group" aria-label="Star rating">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setRating(value)}
                  aria-pressed={rating === value}
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border text-sm font-semibold transition-colors ${
                    value <= rating
                      ? "border-brand-green/60 bg-brand-green/15 text-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {value}★
                </button>
              ))}
            </div>
          </div>
          <div>
            <Label htmlFor="feedback-tag">Challenge quality</Label>
            <Select
              id="feedback-tag"
              value={tag}
              onChange={(event) => setTag(event.target.value as FeedbackTag)}
              className="mt-1.5"
            >
              {Object.entries(feedbackTagLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div>
          <Label htmlFor="feedback-comment">Short review note (optional, max 240 chars)</Label>
          <Textarea
            id="feedback-comment"
            value={comment}
            onChange={(event) => setComment(event.target.value.slice(0, 240))}
            rows={2}
            placeholder="Share clarity, fairness, or UX feedback (public on Devnet)..."
            className="mt-1.5"
          />
          <p className="mt-1 text-xs text-muted-foreground">{comment.length}/240 characters</p>
        </div>

        {error ? (
          <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        {lastSignature ? (
          <p className="rounded-lg border border-brand-green/40 bg-brand-green/10 px-3 py-2 text-sm text-foreground" role="status">
            On-chain review confirmed!{" "}
            <a
              href={devnetExplorerTxUrl(lastSignature)}
              target="_blank"
              rel="noreferrer"
              className="font-medium underline underline-offset-4"
            >
              View transaction on Solana Explorer (Devnet)
            </a>
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={phase !== "idle" || !publicKey}>
            {phase === "sending"
              ? "Approve in Phantom..."
              : phase === "confirming"
                ? "Confirming on Devnet..."
                : "Publish on-chain review"}
          </Button>
          {!publicKey ? (
            <span className="text-xs text-muted-foreground">Connect Phantom in the header to submit.</span>
          ) : null}
        </div>
      </form>

      {reviews.length > 0 ? (
        <div className="mt-6 border-t border-border pt-5">
          <h3 className="text-sm font-semibold">Your published on-chain reviews ({reviews.length})</h3>
          <ul className="mt-3 grid gap-3">
            {reviews.map((item) => (
              <li key={item.signature} className="rounded-lg border border-border bg-background/70 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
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
                {item.comment ? <p className="mt-1.5 text-muted-foreground">{item.comment}</p> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
