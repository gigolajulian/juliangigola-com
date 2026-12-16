import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LeadRow } from "@/components/leads/lead-row";
import { PeekCtx } from "@/components/leads/peek";
import { lead } from "./leads-fixtures";

/* The real lib/haptic: the hidden switch's label click is the tick on iOS, navigator.vibrate on Android. */
let clicks: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ lead: { ...lead("ana"), phone: "(408) 555-0142", events: [], invoices: [] } }))));
  clicks = vi.spyOn(HTMLLabelElement.prototype, "click");
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const touch = { pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, clientX: 100, clientY: 100 };

function setup(vibrate?: () => boolean) {
  vi.stubGlobal("navigator", vibrate ? { vibrate } : {});
  render(
    <PeekCtx.Provider value={() => {}}>
      <ul>
        <LeadRow l={lead("ana", { name: "Ana Ruiz", kind: "portrait", stage: "Confirmed" })} open={vi.fn()} />
      </ul>
    </PeekCtx.Provider>,
  );
  return screen.getByText("Ana Ruiz").closest("li") as HTMLElement;
}

const lift = (row: HTMLElement) => {
  fireEvent.pointerUp(row, touch);
  fireEvent.touchEnd(row);
};

describe("the peek's haptic on iOS (no navigator.vibrate)", () => {
  it("makes the hidden switch when the row mounts, before any touch", () => {
    setup();
    expect(document.querySelector("input[switch]")).toBeTruthy();
    expect(clicks).not.toHaveBeenCalled();
  });

  it("ticks at touch-down only, not from the timer and not on lift", async () => {
    const row = setup();
    fireEvent.touchStart(row);
    expect(clicks).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(row, touch);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(clicks).toHaveBeenCalledTimes(1);
    lift(row);
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it("ticks on a plain tap's touch-down too, and nothing on its lift", async () => {
    const row = setup();
    fireEvent.touchStart(row);
    fireEvent.pointerDown(row, touch);
    await act(() => vi.advanceTimersByTimeAsync(100));
    lift(row);
    expect(clicks).toHaveBeenCalledTimes(1);
  });
});

describe("the peek's haptic where navigator.vibrate exists", () => {
  it("vibrate(10) once, from the timer, and no switch click", async () => {
    const vibrate = vi.fn(() => true);
    const row = setup(vibrate);
    fireEvent.touchStart(row);
    fireEvent.pointerDown(row, touch);
    expect(vibrate).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledWith(10);
    lift(row);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(clicks).not.toHaveBeenCalled();
  });
});
