import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CalendarDesk, openSpans } from "@/components/leads/calendar";
import type { Hours } from "@/lib/booking/rules";
import type { LeadSummary } from "@/lib/leads/leads";

// The old page, kept as the way back on `?deskcal=0`. The new one is in desk-calendar.test.tsx.
beforeEach(() => sessionStorage.setItem("jg-deskcal", "0"));
afterEach(() => (vi.unstubAllGlobals(), sessionStorage.clear()));

const soon = new Date(Date.now() + 3600e3).toISOString();
const later = new Date(Date.now() + 2 * 3600e3).toISOString();
const ana = {
  id: "a",
  email: "ana@x.com",
  name: "Ana",
  stage: "Call booked",
  stageAt: soon,
  firstAt: soon,
  lastAt: soon,
  when: soon,
} as LeadSummary;

const all = (w: [number, number] | null) => Array.from({ length: 7 }, () => w);

function stub(hours: unknown = { week: all([600, 1140]) }) {
  const fetch = vi.fn(
    async (url: string, init?: RequestInit) =>
      new Response(
        JSON.stringify(
          url.startsWith("/api/booking/hours")
            ? { hours }
            : init?.method === "POST"
              ? { ok: true }
              : {
                  events: [
                    { id: "e1", title: "Dentist", start: later, end: later, allDay: false, block: false, booking: false, free: false },
                  ],
                  busy: [],
                  extras: [],
                },
        ),
        { status: 200 },
      ),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("CalendarDesk", () => {
  it("lists the lead's call beside the rest of hello@ in Bookings", async () => {
    stub();
    const open = vi.fn();
    render(<CalendarDesk leads={[ana]} size="mid" open={open} tab="bookings" setTab={() => {}} />);
    fireEvent.click(await screen.findByText("Ana"));
    expect(open).toHaveBeenCalledWith(ana);
    expect(await screen.findByText("Dentist")).toBeTruthy();
  });

  it("blocks the picked day with the classic POST in Availability", async () => {
    const fetch = stub();
    render(<CalendarDesk leads={[]} size="mid" open={() => {}} tab="availability" setTab={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Block the day" }));
    await waitFor(() => expect(fetch.mock.calls.some(([, i]) => i?.method === "POST")).toBe(true));
    const body = JSON.parse(String(fetch.mock.calls.find(([, i]) => i?.method === "POST")![1]!.body));
    expect(body.block.from).toBe(body.block.to);
  });

  it("reads open and closed from the saved hours, a single date over the week", () => {
    const now = Date.parse("2026-12-20T00:00:00Z");
    const span = (from: string, to: string) => [[Date.parse(from), Date.parse(to)]];
    const week = [null, [780, 960], null, null, null, null, null] as Hours["week"];
    // A Monday, closed in the code's defaults and open here 1 to 4 PM.
    expect(openSpans("2026-12-28", [], now, { week })).toEqual(span("2026-12-28T13:00-08:00", "2026-12-28T16:00-08:00"));
    expect(openSpans("2026-12-28", [], now, { week, days: { "2026-12-28": null } })).toEqual([]);
    // A Wednesday, open in the defaults and closed here.
    expect(openSpans("2026-12-30", [], now, { week })).toEqual([]);
  });

  it("shows Closed when his saved week is closed, whatever the weekday", async () => {
    stub({ week: all(null) });
    render(<CalendarDesk leads={[]} size="mid" open={() => {}} tab="availability" setTab={() => {}} />);
    expect(await screen.findByText("Closed")).toBeTruthy();
  });

  it("does not guess at open times when the hours cannot be read", async () => {
    stub(null);
    render(<CalendarDesk leads={[]} size="mid" open={() => {}} tab="availability" setTab={() => {}} />);
    expect(await screen.findByText("Could not read this day")).toBeTruthy();
    expect(screen.queryByText("PORTRAITS STARTS LEFT")).toBeNull();
  });
});
