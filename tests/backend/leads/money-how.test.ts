import { describe, expect, it } from "vitest";
import { howPaid } from "@/lib/leads/money";

/* A payment note in plain words (`lib/leads/money.ts`): the Money tab's How column. */
describe("howPaid", () => {
  it("drops a Stripe intent id and calls a bare Stripe note a card payment", () => {
    expect(howPaid("Stripe, pi_3UVLFn2Bylws4J9O13zRBKgb")).toBe("Card");
    expect(howPaid("pi_3UVLFn2Bylws4J9O13zRBKgb")).toBe("Payment");
    expect(howPaid("Stripe")).toBe("Card");
  });

  it("keeps every other note as written and says Payment for none", () => {
    expect(howPaid("Deposit")).toBe("Deposit");
    expect(howPaid("Zelle, Invoice 11261")).toBe("Zelle, Invoice 11261");
    expect(howPaid("Proofs, YVES PROOF GALLERY")).toBe("Proofs, YVES PROOF GALLERY");
    expect(howPaid(undefined)).toBe("Payment");
  });
});
