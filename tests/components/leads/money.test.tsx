import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MoneyDesk } from "@/components/leads/money";

afterEach(() => vi.unstubAllGlobals());

const txn = (id: string, what: string) => ({
  id,
  at: new Date().toISOString(),
  type: "charge",
  amount: 10000,
  fee: 320,
  net: 9680,
  currency: "usd",
  status: "available",
  what,
});

describe("MoneyDesk", () => {
  it("shows the balance and pages the transactions with Show more", async () => {
    const fetch = vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify(
            url.includes("after=t1")
              ? { txns: [txn("t2", "Iris deposit")], more: false }
              : { available: 124000, pending: 31000, txns: [txn("t1", "Mara deposit")], more: true },
          ),
          { status: 200 },
        ),
    );
    vi.stubGlobal("fetch", fetch);
    render(<MoneyDesk />);
    expect(await screen.findByText("$1,240.00")).toBeTruthy();
    expect(screen.getByText("Mara deposit")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(screen.getByText("Iris deposit")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("shows what each lead owes, the next payout and this month's fees on top", async () => {
    const ledger = {
      rows: [],
      paidAll: 2000,
      paidMonth: 1900,
      paidLastMonth: 3250,
      outstanding: 800,
      owed: [{ id: "L1", name: "Maya R.", kind: "Commercial", quote: 1200, paid: 400, owed: 800, state: { label: "Invoice 1126 · 9 days late", tone: "late" } }],
      byMonth: [
        { month: "2026-11", paid: 3250 },
        { month: "2026-12", paid: 1900 },
      ],
      byKind: [{ kind: "Commercial", paid: 9400 }],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(
          url.includes("/stats")
            ? { ledger }
            : {
                available: 0,
                pending: 0,
                txns: [],
                more: false,
                payouts: [{ id: "po_1", amount: 61240, arrives: "2026-12-08T00:00:00.000Z", status: "in_transit" }],
                fees: { month: 5840, card: 188400 },
              },
        ),
      ),
    );
    render(<MoneyDesk />);
    expect(await screen.findByText("Maya R.")).toBeTruthy();
    expect(screen.getByText("Invoice 1126 · 9 days late")).toBeTruthy();
    expect(screen.getByText("$1,350 under November ($3,250)")).toBeTruthy();
    expect(await screen.findByText("Tue, Dec 8, to your bank")).toBeTruthy();
    expect(screen.getByText("This month, 3.1% of card payments")).toBeTruthy();
    expect(screen.getByText("By session type, 2026")).toBeTruthy();
  });
});
