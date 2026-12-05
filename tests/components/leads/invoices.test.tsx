import { describe, expect, it, vi, type Mock } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { InvoicesDesk, shown } from "@/components/leads/invoices";
import { deskCall } from "@/lib/leads/lead-desk";
import { inv, iso, lead } from "./leads-fixtures";

vi.mock("@/lib/leads/lead-desk", async (actual) => ({ ...(await actual<typeof import("@/lib/leads/lead-desk")>()), deskCall: vi.fn() }));
// The desk fetch, faked per test.
const call = deskCall as unknown as Mock;

describe("InvoicesDesk", () => {
  it("filters: All is invoices and quotes newest first, Unpaid and Overdue never a quote, Quotes only quotes", () => {
    const open = inv("1226", { date: "2026-12-01", at: "2026-12-01T20:00:00Z", b: { due: "2026-12-10" } as never });
    const late = inv("1126", { b: { due: "2026-11-30" } as never });
    const paid = inv("1126-2", { paidAt: iso });
    const q = inv("Q1226", { paid: 0, at: "2026-12-02T20:00:00Z" });
    const nos = (rs: { no: string }[]) => rs.map((r) => r.no);
    expect(nos(shown([open, late, paid], [q], "all", "2026-12-04"))).toEqual(["Q1226", "1226", "1126", "1126-2"]);
    expect(nos(shown([open, late, paid], [q], "unpaid", "2026-12-04"))).toEqual(["1226", "1126"]);
    expect(nos(shown([open, late, paid], [q], "overdue", "2026-12-04"))).toEqual(["1126"]);
    expect(nos(shown([open, late, paid], [q], "quotes", "2026-12-04"))).toEqual(["Q1226"]);
  });

  it("shows each row's state and the tiles, counts a quote apart, and filters to quotes", async () => {
    call.mockImplementation(async () => ({
      invoices: [inv("1126"), inv("1126-2", { paidAt: iso }), inv("1026", { lead: "gone" })],
      quotes: [inv("Q1226", { paid: 0, sentAt: iso })],
    }));
    render(<InvoicesDesk leads={[lead("a", { name: "Ana Ruiz" })]} open={() => {}} changed={() => {}} />);
    expect(await screen.findByText("3 INVOICES · 1 QUOTE")).toBeTruthy();
    // Two open invoices at $800 each: the quote's $900 is never money owed.
    expect(screen.getAllByText("$1,600.00").length).toBeGreaterThan(0);
    expect(screen.getByText("1126-2")).toBeTruthy();
    expect(screen.getByText(/^Sent /)).toBeTruthy();
    // The invoice whose lead is gone cannot open.
    const opens = screen.getAllByRole("button", { name: "Open" }) as HTMLButtonElement[];
    expect(opens.filter((b) => b.disabled || b.getAttribute("aria-disabled") === "true")).toHaveLength(1);
    fireEvent.click(screen.getByText("Quotes"));
    expect(screen.getByText("Q1226")).toBeTruthy();
    expect(screen.queryByText("1126-2")).toBeNull();
  });

  it("on a phone keeps No., Client, Left and State, the state word whole, and the client opens the lead", async () => {
    // QA, 2026-12-04: at 390 every cell cut ("Q1…") and State ran off the edge. The approved mock kept these four.
    const mm = window.matchMedia;
    const spy = vi.spyOn(window, "matchMedia").mockImplementation((q) => ({ ...mm(q), matches: q === "(max-width: 760px)" }));
    call.mockImplementation(async () => ({ invoices: [inv("1126", { sentAt: iso, b: { due: "2099-01-01" } as never })], quotes: [] }));
    const open = vi.fn();
    const ana = lead("a", { name: "Ana Ruiz" });
    render(<InvoicesDesk leads={[ana]} open={open} changed={() => {}} />);
    expect(await screen.findByText("1126")).toBeTruthy();
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["No.", "Client", "Left", "State"]);
    expect(screen.getByText("Sent")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ana Ruiz" }));
    expect(open).toHaveBeenCalledWith(ana);
    spy.mockRestore();
  });

  it("says so when there are none", async () => {
    call.mockImplementation(async () => ({ invoices: [] }));
    render(<InvoicesDesk leads={[]} open={() => {}} changed={() => {}} />);
    expect(await screen.findByText(/No invoices yet/)).toBeTruthy();
  });
});
