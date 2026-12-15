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
  it("keeps the title and the Stripe mode on one row, so the header is not three lines on a phone", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ available: 100, pending: 0, test: true, txns: [], more: false }), { status: 200 })));
    render(<MoneyDesk />);
    const mode = await screen.findByText(/STRIPE · TEST MODE/);
    expect(screen.getByRole("heading", { level: 1 }).parentElement).toBe(mode.parentElement);
  });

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

  it("keeps one row of tiles with no repeats, and does not say None while money is on the way", async () => {
    const ledger = {
      rows: [
        { at: "2026-12-01T12:00:00.000Z", name: "Yves Roland", kind: "payment", amount: 100, note: "Stripe" },
        { at: "2026-11-01T12:00:00.000Z", name: "Jenin", kind: "payment", amount: 100, note: "Stripe, pi_3UVLFn2Bylws4J9O13zRBKgb" },
      ],
      paidAll: 200,
      paidMonth: 100,
      paidLastMonth: 100,
      outstanding: 90,
      owed: [],
      byMonth: [{ month: "2026-12", paid: 100 }],
      byKind: [],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(
          url.includes("/stats")
            ? { ledger }
            : { available: 24188, pending: 6087, txns: [], more: false, payouts: [], fees: { month: 678, card: 20000 } },
        ),
      ),
    );
    render(<MoneyDesk />);
    expect(await screen.findByText("$60.87")).toBeTruthy();
    expect(screen.getByText("On the way, no date yet")).toBeTruthy();
    expect(screen.queryByText("None")).toBeNull();
    expect(screen.getByText("$241.88")).toBeTruthy();
    // owed and paid this month each show once; the old Payments and balance tiles are gone
    for (const k of ["OWED TO ME", "PAID THIS MONTH", "OUTSTANDING", "THIS MONTH", "ON THE WAY"]) expect(screen.queryAllByText(k).length).toBe(k === "OWED TO ME" || k === "PAID THIS MONTH" ? 1 : 0);
    // How reads in plain words, never a Stripe id
    expect(screen.getAllByText("Card").length).toBe(2);
    expect(screen.queryByText(/pi_/)).toBeNull();
  });
});
