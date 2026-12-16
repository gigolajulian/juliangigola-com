import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

/* lib/flags/leadsios.ts, flipped per test. */
const ios = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/flags/leadsios", () => ({
  get LEADS_IOS() {
    return ios.on;
  },
}));

const haptic = vi.hoisted(() => ({ tick: vi.fn(), switchTick: vi.fn(), audioTick: vi.fn(), primeHaptic: vi.fn(), canVibrate: () => true, hapticVariant: () => 3 }));
vi.mock("@/lib/haptic", () => haptic);

import { LeadsDesk } from "@/components/leads/desk";
import { LeadRow } from "@/components/leads/lead-row";
import { PEEK, PeekCtx, type PeekAct } from "@/components/leads/peek";
import type { LeadSummary } from "@/lib/leads/leads";
import { lead } from "./leads-fixtures";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json({ lead: { ...lead("ana"), phone: "(408) 555-0142", events: [], invoices: [] } }))),
  );
});
afterEach(() => {
  haptic.tick.mockClear();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  ios.on = true;
});

const ana = () => lead("ana", { name: "Ana Ruiz", kind: "portrait", stage: "Confirmed", unread: true });

function setup(withDesk = true) {
  const acted: [PeekAct, LeadSummary][] = [];
  const open = vi.fn();
  const l = ana();
  render(
    <PeekCtx.Provider value={withDesk ? (a, x) => void acted.push([a, x]) : null}>
      <ul>
        <LeadRow l={l} open={open} />
      </ul>
    </PeekCtx.Provider>,
  );
  const row = screen.getByText("Ana Ruiz").closest("li") as HTMLElement;
  return { acted, open, row, l };
}

const touch = { pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, clientX: 100, clientY: 100 };

describe("the peek", () => {
  it("opens when a finger holds the row for 350 ms, not before, with one tick", async () => {
    expect(PEEK.holdMs).toBe(350);
    const { row } = setup();
    fireEvent.pointerDown(row, touch);
    await act(() => vi.advanceTimersByTimeAsync(330));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(haptic.tick).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(40));
    expect(screen.getByRole("dialog", { name: "Lead preview" })).toBeTruthy();
    expect(haptic.tick).toHaveBeenCalledTimes(1);
    for (const name of ["Write reply", "Call", "Move stage", "Open"]) expect(screen.getByRole("menuitem", { name: new RegExp(name) })).toBeTruthy();
    expect(screen.getByText("Step 5 of 9")).toBeTruthy();
  });

  it("presses the row in from touch-down and springs it back on release", async () => {
    const { row } = setup();
    fireEvent.pointerDown(row, touch);
    expect(row.style.transform).toBe(`scale(${PEEK.pressScale})`);
    expect(row.style.opacity).toBe(String(PEEK.pressDim));
    fireEvent.pointerUp(row, touch);
    expect(row.style.transform).toBe("");
    expect(row.style.opacity).toBe("");
  });

  it("a 12 px move cancels the hold: no peek, no tick, the row is back", async () => {
    const { row } = setup();
    fireEvent.pointerDown(row, touch);
    await act(() => vi.advanceTimersByTimeAsync(100));
    fireEvent.pointerMove(row, { ...touch, clientY: 112 });
    expect(row.style.transform).toBe("");
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(haptic.tick).not.toHaveBeenCalled();
  });

  it("a 6 px wobble keeps the hold", async () => {
    const { row } = setup();
    fireEvent.pointerDown(row, touch);
    fireEvent.pointerMove(row, { ...touch, clientY: 106 });
    expect(row.style.transform).toBe(`scale(${PEEK.pressScale})`);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("under reduced motion the row dims and does not scale", async () => {
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ ...mm(q), matches: q.includes("prefers-reduced-motion") })) as typeof window.matchMedia;
    try {
      const { row } = setup();
      fireEvent.pointerDown(row, touch);
      expect(row.style.transform).toBe("");
      expect(row.style.opacity).toBe(String(PEEK.pressDim));
    } finally {
      window.matchMedia = mm;
    }
  });

  it("does not open for a tap", async () => {
    const { row, open } = setup();
    fireEvent.pointerDown(row, touch);
    await act(() => vi.advanceTimersByTimeAsync(150));
    fireEvent.pointerUp(row, touch);
    fireEvent.click(row.querySelector("[role=button], a, button") ?? row);
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(open).toHaveBeenCalled();
  });

  it("fires the action the finger is released on, and shows the number on Call", async () => {
    const { row, acted, l } = setup();
    fireEvent.pointerDown(row, touch);
    await act(() => vi.advanceTimersByTimeAsync(520));
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(screen.getByText("(408) 555-0142")).toBeTruthy();
    const move = screen.getByRole("menuitem", { name: /Move stage/ });
    expect(move.textContent).toContain("Now Confirmed");
    fireEvent.pointerMove(move, { ...touch, clientX: 120, clientY: 300 });
    fireEvent.pointerUp(move, { ...touch, clientX: 120, clientY: 300 });
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(acted).toEqual([["move", l]]);
  });

  it("with no desk around it (flag off, or a wide screen) a held row does nothing", async () => {
    const { row } = setup(false);
    fireEvent.pointerDown(row, touch);
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("a finger lifted off an action leaves the card up, and a tap on it opens the lead", async () => {
    const { row, acted, l } = setup();
    fireEvent.pointerDown(row, touch);
    await act(() => vi.advanceTimersByTimeAsync(520));
    fireEvent.pointerUp(document, touch);
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.click(screen.getByRole("dialog", { name: "Lead preview" }));
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(acted).toEqual([["open", l]]);
  });
});

// jsdom has no modal dialogs (a bottom sheet is one).
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

describe("the peek in the desk", () => {
  it("Move stage, picked by the held finger, opens the Move stage sheet; with the flag off the row has no peek", async () => {
    vi.useRealTimers();
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ ...mm(q), matches: q.includes("max-width: 760px") })) as typeof window.matchMedia;
    const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
    try {
      const l = lead("a", { name: "Ana", unread: true, stage: "Quoted" });
      vi.stubGlobal(
        "fetch",
        vi.fn((url: string) =>
          Promise.resolve(
            Response.json(
              url.includes("templates") ? { templates: [] } : url.includes("traffic") ? { visits: 0, days: [] } : url.includes("id=") ? { lead: { ...l, events: [], invoices: [] } } : { leads: [l] },
            ),
          ),
        ),
      );
      render(<LeadsDesk />);
      const row = (await screen.findByText("Ana")).closest("li") as HTMLElement;
      fireEvent.pointerDown(row, touch);
      await wait(560);
      const move = await screen.findByRole("menuitem", { name: /Move stage/ });
      fireEvent.pointerMove(move, { ...touch, clientY: 300 });
      fireEvent.pointerUp(move, { ...touch, clientY: 300 });
      expect(await screen.findByRole("dialog", { name: "Move stage" })).toBeTruthy();

      cleanup();
      ios.on = false;
      render(<LeadsDesk />);
      const old = (await screen.findAllByText("Ana"))[0].closest("li") as HTMLElement;
      fireEvent.pointerDown(old, touch);
      await wait(600);
      expect(screen.queryByRole("menu")).toBeNull();
    } finally {
      window.matchMedia = mm;
    }
  });
});
