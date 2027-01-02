import { describe, expect, it } from "vitest";
import { contractFill } from "@/lib/contracts/contract";
import { depositOfLead } from "@/lib/leads/invoice";

/* A quote from Julian's own lines sets no deposit (stored 0, `newQuote` in lib/leads/money-new.ts). Nothing downstream may
   read that as $0 paid on a contract, or swap it for the session's usual deposit. */

const at = "2027-01-01T00:00:00Z";
const quote = { no: "Q0127", at, date: "2027-01-01", lines: [{ desc: "Two looks, editorial", qty: 1, rate: 1200 }], paid: 0, deposit: 0 };

describe("a quote with no deposit set", () => {
  it("leaves the contract's deposit open instead of filling $0", () => {
    const f = contractFill("", { name: "Rowan Vale", email: "r@example.com", kind: "Portraits", quote: 1200, quotes: [quote], events: [] } as never);
    expect(f.deposit).toBeUndefined();
    expect(f.fee).toBe(1200);
  });
  it("keeps a logged 0 as 0, never the session's usual deposit", () => {
    const l = { kind: "Portraits", deposit: "https://dashboard.stripe.com/payments/pi_abcdefgh12", quotes: [quote], events: [{ kind: "edit", note: "deposit link", deposit: 0 }] };
    expect(depositOfLead(l)).toBe(0);
    expect(depositOfLead({ ...l, events: [{ kind: "edit", note: "deposit link", deposit: 300 }] })).toBe(300);
  });
});
