import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { MEMO_PROGRAM_ID, buildReviewMemo, buildReviewTransaction, devnetExplorerTxUrl } from "./review-transaction";

describe("review-transaction", () => {
  it("builds a compact review memo with sanitized note", () => {
    const memo = buildReviewMemo({
      bountyId: "bounty-123",
      rating: 5,
      tag: "clear_fair",
      comment: "Great puzzle!\nLoved it | fast",
    });
    expect(memo).toBe("SB:REVIEW:v1|bounty=bounty-123|rating=5|tag=clear_fair|note=Great puzzle! Loved it fast");
  });

  it("builds a 0-SOL SPL Memo transaction signed by the solver wallet", () => {
    const from = Keypair.generate().publicKey;
    const memo = buildReviewMemo({
      bountyId: "bounty-123",
      rating: 4,
      tag: "challenging",
      comment: "",
    });
    const tx = buildReviewTransaction({
      from,
      memo,
      recentBlockhash: "11111111111111111111111111111111",
    });
    expect(tx.feePayer?.toBase58()).toBe(from.toBase58());
    expect(tx.instructions).toHaveLength(1);
    expect(tx.instructions[0]?.programId.toBase58()).toBe(MEMO_PROGRAM_ID.toBase58());
    expect(tx.instructions[0]?.data.toString("utf8")).toBe(memo);
  });

  it("formats Devnet Solana Explorer transaction URLs", () => {
    expect(devnetExplorerTxUrl("abc123")).toBe("https://explorer.solana.com/tx/abc123?cluster=devnet");
  });
});
