import { describe, expect, it, vi, type Mock } from "vitest";
import { render, screen } from "@testing-library/react";
import { StatsDesk, StatTile } from "@/components/leads/numbers";
import { deskCall } from "@/lib/leads/lead-desk";

vi.mock("@/lib/leads/lead-desk", async (actual) => ({ ...(await actual<typeof import("@/lib/leads/lead-desk")>()), deskCall: vi.fn() }));
// The desk fetch, faked per test.
const call = deskCall as unknown as Mock;

describe("StatsDesk", () => {
  it("shows the booked rate from /stats", async () => {
    const stats = {
      bookedRate: 0.4,
      replyHours: 2,
      pipeline: 1800,
      won: 3600,
      weeks: [{ start: "2026-11-02", inquiries: 3, booked: 1 }],
      sources: [{ source: "Instagram DM", leads: 3, booked: 1, paid: 1200 }],
      paidByMonth: [
        { month: "2026-10", paid: 0 },
        { month: "2026-11", paid: 1200 },
      ],
      lost: [],
      stages: { Inquiry: 2 },
      total: 3,
      repeat: 1,
      lifetime: 1200,
      top: [{ name: "Ana", sessions: 2, paid: 1200 }],
      forecast: 1530,
    };
    call.mockImplementation(async () => ({ stats }));
    render(<StatsDesk />);
    expect(await screen.findByText("40%")).toBeTruthy();
    expect(screen.getByText("Instagram DM")).toBeTruthy();
    expect(screen.getByText("Ana")).toBeTruthy();
    expect(screen.getByText("FORECAST")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "$1,530" })).toBeTruthy();
    // Dollars by month, newest first, and on the source line.
    expect(screen.getByText("Nov 2026")).toBeTruthy();
    expect(screen.getByText(/3 in · 1 booked · \$1,200 paid/)).toBeTruthy();
  });
});

describe("StatTile", () => {
  it("shows the label in capitals, the value and the hint", () => {
    render(<StatTile k="On the way" v="$12" hint="Not settled yet" />);
    expect(screen.getByText("ON THE WAY")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "$12" })).toBeTruthy();
    expect(screen.getByText("Not settled yet")).toBeTruthy();
  });
});
