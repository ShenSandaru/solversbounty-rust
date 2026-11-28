import { PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";

export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export type FeedbackTag = "clear_fair" | "challenging" | "ambiguous" | "great_reward";

export const feedbackTagLabels: Record<FeedbackTag, string> = {
  clear_fair: "Clear & fair",
  challenging: "Challenging",
  ambiguous: "Ambiguous wording",
  great_reward: "Great reward",
};

export function buildReviewMemo(input: {
  bountyId: string;
  rating: number;
  tag: FeedbackTag;
  comment: string;
}): string {
  const rating = Math.min(5, Math.max(1, Math.round(input.rating)));
  const cleanNote = input.comment.replace(/[\r\n|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
  const parts = [`SB:REVIEW:v1`, `bounty=${input.bountyId}`, `rating=${rating}`, `tag=${input.tag}`];
  if (cleanNote.length > 0) {
    parts.push(`note=${cleanNote}`);
  }
  return parts.join("|");
}

export function buildReviewTransaction(input: {
  from: PublicKey;
  memo: string;
  recentBlockhash: string;
}): Transaction {
  const data = Buffer.from(input.memo, "utf8");
  if (data.length === 0 || data.length > 500) {
    throw new Error("Review memo must be between 1 and 500 bytes.");
  }
  const transaction = new Transaction();
  transaction.feePayer = input.from;
  transaction.recentBlockhash = input.recentBlockhash;
  transaction.add(
    new TransactionInstruction({
      keys: [{ pubkey: input.from, isSigner: true, isWritable: false }],
      programId: MEMO_PROGRAM_ID,
      data,
    }),
  );
  return transaction;
}

export function devnetExplorerTxUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${encodeURIComponent(signature)}?cluster=devnet`;
}
