import type { FeedbackTag } from "@/features/bounties/review-transaction";

export type OnChainReviewRecord = {
  bountyId: string;
  signature: string;
  walletAddress: string;
  rating: number;
  tag: FeedbackTag;
  comment: string;
  memo: string;
  createdAt: string;
};

export type BlockedCreator = {
  identifier: string;
  reason: string;
  blockedBy: string;
  blockedAt: string;
};

const BLOCKED_STORAGE_KEY = "sb-blocked-creators";
const BLOCKED_CHANGE_EVENT = "sb-blocked-creators-change";
const REVIEWS_PREFIX = "sb-onchain-reviews:";
const REVIEWS_CHANGE_EVENT = "sb-onchain-reviews-change";

let cachedBlockedRaw: string | null = null;
let cachedBlocked: BlockedCreator[] = [];

export function readBlockedCreators(): BlockedCreator[] {
  if (typeof window === "undefined") {
    return [];
  }
  const raw = window.localStorage.getItem(BLOCKED_STORAGE_KEY);
  if (raw === cachedBlockedRaw) {
    return cachedBlocked;
  }
  cachedBlockedRaw = raw;
  if (!raw) {
    cachedBlocked = [];
    return cachedBlocked;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    cachedBlocked = Array.isArray(parsed) ? (parsed as BlockedCreator[]) : [];
  } catch {
    cachedBlocked = [];
  }
  return cachedBlocked;
}

export function blockCreator(input: { identifier: string; reason: string; blockedBy: string }): void {
  const normalized = input.identifier.trim();
  if (!normalized) {
    return;
  }
  const existing = readBlockedCreators().filter(
    (item) => item.identifier.toLowerCase() !== normalized.toLowerCase(),
  );
  const next: BlockedCreator[] = [
    {
      identifier: normalized,
      reason: input.reason.trim() || "Blocked based on solver feedback.",
      blockedBy: input.blockedBy,
      blockedAt: new Date().toISOString(),
    },
    ...existing,
  ];
  window.localStorage.setItem(BLOCKED_STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(BLOCKED_CHANGE_EVENT));
}

export function unblockCreator(identifier: string): void {
  const next = readBlockedCreators().filter(
    (item) => item.identifier.toLowerCase() !== identifier.trim().toLowerCase(),
  );
  window.localStorage.setItem(BLOCKED_STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(BLOCKED_CHANGE_EVENT));
}

export function findCreatorBlock(walletAddress?: string | null, organizationName?: string | null): BlockedCreator | null {
  const targets = [walletAddress, organizationName]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => v.trim().toLowerCase());
  if (targets.length === 0) {
    return null;
  }
  return readBlockedCreators().find((item) => targets.includes(item.identifier.toLowerCase())) ?? null;
}

export function subscribeBlockedCreators(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(BLOCKED_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(BLOCKED_CHANGE_EVENT, onStoreChange);
  };
}

let cachedReviewsKey = "";
let cachedReviews: OnChainReviewRecord[] = [];

export function readAllOnChainReviews(): OnChainReviewRecord[] {
  if (typeof window === "undefined") {
    return [];
  }
  const keys: string[] = [];
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (key && key.startsWith(REVIEWS_PREFIX)) {
      keys.push(key);
    }
  }
  keys.sort();
  const fingerprint = keys.map((k) => `${k}=${window.localStorage.getItem(k) ?? ""}`).join("||");
  if (fingerprint === cachedReviewsKey) {
    return cachedReviews;
  }
  cachedReviewsKey = fingerprint;
  const all: OnChainReviewRecord[] = [];
  for (const key of keys) {
    const bountyId = key.slice(REVIEWS_PREFIX.length);
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      continue;
    }
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object" && "signature" in item) {
            all.push({ ...(item as Omit<OnChainReviewRecord, "bountyId">), bountyId });
          }
        }
      }
    } catch {
      // ignore malformed local entries
    }
  }
  all.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  cachedReviews = all;
  return cachedReviews;
}

export function subscribeAllOnChainReviews(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(REVIEWS_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(REVIEWS_CHANGE_EVENT, onStoreChange);
  };
}
