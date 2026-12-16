import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LeadRow } from "@/components/leads/lead-row";
import { PeekCtx } from "@/components/leads/peek";
import * as haptic from "@/lib/haptic";
import { lead } from "./leads-fixtures";

/* The real lib/haptic: the hidden switch's label click is the tick on iOS, navigator.vibrate on Android. */
let clicks: ReturnType<typeof vi.spyOn>;
let audio: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ lead: { ...lead("ana"), phone: "(408) 555-0142", events: [], invoices: [] } }))));
  clicks = vi.spyOn(HTMLLabelElement.prototype, "click");
  audio = vi.spyOn(haptic, "audioTick").mockReturnValue("running");
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const touch = { pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, clientX: 100, clientY: 100 };

function setup(variant: 1 | 2 | 3 | 4 | 5, vibrate?: () => boolean) {
  vi.stubGlobal("navigator", vibrate ? { vibrate } : {});
  localStorage.setItem("jg-haptic", String(variant));
  render(
    <PeekCtx.Provider value={() => {}}>
      <ul>
        <LeadRow l={lead("ana", { name: "Ana Ruiz", kind: "portrait", stage: "Confirmed" })} open={vi.fn()} />
      </ul>
    </PeekCtx.Provider>,
  );
  return screen.getByText("Ana Ruiz").closest("li") as HTMLElement;
}

/** A finger down, held until the peek opens (before the lift). */
async function hold(row: HTMLElement) {
  fireEvent.touchStart(row);
  fireEvent.pointerDown(row, touch);
  await act(() => vi.advanceTimersByTimeAsync(400));
  expect(screen.getByRole("menu")).toBeTruthy();
}
const lift = (row: HTMLElement) => {
  fireEvent.pointerUp(row, touch);
  fireEvent.touchEnd(row);
};

describe("the peek's haptic on iOS (no navigator.vibrate)", () => {
  it("makes the hidden switch when the row mounts, before any touch", () => {
    setup(3);
    expect(document.querySelector("input[switch]")).toBeTruthy();
    expect(clicks).not.toHaveBeenCalled();
  });

  it("variant 1 ticks at touch-down only, not from the timer and not on lift", async () => {
    const row = setup(1);
    fireEvent.touchStart(row);
    expect(clicks).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(row, touch);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(clicks).toHaveBeenCalledTimes(1);
    lift(row);
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it("variant 2 ticks once on lift after the peek opened, not at touch-down nor from the timer", async () => {
    const row = setup(2);
    await hold(row);
    expect(clicks).not.toHaveBeenCalled();
    lift(row);
    expect(clicks).toHaveBeenCalledTimes(1);
    fireEvent.touchEnd(row);
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it("variant 2 does not tick on the lift of a plain tap", async () => {
    const row = setup(2);
    fireEvent.touchStart(row);
    fireEvent.pointerDown(row, touch);
    await act(() => vi.advanceTimersByTimeAsync(100));
    lift(row);
    expect(clicks).not.toHaveBeenCalled();
  });

  it("variant 3 ticks at touch-down and on lift", async () => {
    const row = setup(3);
    await hold(row);
    expect(clicks).toHaveBeenCalledTimes(1);
    lift(row);
    expect(clicks).toHaveBeenCalledTimes(2);
  });
});

describe("variants 4 and 5 on iOS", () => {
  it("variant 4 acts as 2: one tick on lift, none at touch-down or from the timer", async () => {
    const row = setup(4);
    await hold(row);
    expect(clicks).not.toHaveBeenCalled();
    lift(row);
    expect(clicks).toHaveBeenCalledTimes(1);
    expect(audio).not.toHaveBeenCalled();
  });

  it("variant 5 plays audioTick when the peek opens, and never the switch", async () => {
    const row = setup(5);
    fireEvent.touchStart(row);
    expect(audio).not.toHaveBeenCalled();
    fireEvent.pointerDown(row, touch);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(audio).toHaveBeenCalledTimes(1);
    lift(row);
    expect(audio).toHaveBeenCalledTimes(1);
    expect(clicks).not.toHaveBeenCalled();
  });
});

describe("the peek's haptic where navigator.vibrate exists", () => {
  it.each([1, 2, 3, 4, 5] as const)("variant %i: vibrate(10) once, from the timer, and no switch click", async (v) => {
    const vibrate = vi.fn(() => true);
    const row = setup(v, vibrate);
    fireEvent.touchStart(row);
    fireEvent.pointerDown(row, touch);
    expect(vibrate).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledWith(10);
    lift(row);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(clicks).not.toHaveBeenCalled();
    expect(audio).not.toHaveBeenCalled();
  });
});
