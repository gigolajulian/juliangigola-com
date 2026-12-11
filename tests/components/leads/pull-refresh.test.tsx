import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { ARM, PullRefresh, RefreshContext, refreshLine, resist, ringFor } from "@/components/leads/pull-refresh";

/* A wheel or trackpad event. */
const wheel = (target: EventTarget, deltaY: number) => {
  const e = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY });
  target.dispatchEvent(e);
  return e;
};

/* jsdom has no TouchEvent constructor: a plain event with the touch lists the hook reads. */
const touch = (type: string, x: number, y: number, target: EventTarget) => {
  const e = new Event(type, { bubbles: true, cancelable: true }) as Event & { touches: { clientX: number; clientY: number }[] };
  e.touches = type === "touchend" || type === "touchcancel" ? [] : [{ clientX: x, clientY: y }];
  target.dispatchEvent(e);
  return e;
};

/** A pull from y 100 to `to`, the finger lifted (`end`) or the touch cancelled. */
function pull(target: Element, to: number, end = "touchend") {
  touch("touchstart", 100, 100, target);
  let last: Event | undefined;
  for (let y = 110; y <= to; y += 10) last = touch("touchmove", 100, y, target);
  touch(end, 100, to, target);
  return last;
}

const setup = (enabled = true) => {
  const done = { resolve: (_: string) => {} };
  const onPull = vi.fn(() => new Promise<string>((r) => (done.resolve = r)));
  const on = { current: enabled };
  render(
    <RefreshContext.Provider value={{ run: onPull, checking: false, note: null }}>
      <PullRefresh enabled={on}>
        <p>list</p>
      </PullRefresh>
    </RefreshContext.Provider>,
  );
  const page = screen.getByText("list").parentElement as HTMLElement;
  return { onPull, done, page, on };
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("pull to refresh", () => {
  it("drags with resistance, never past its most, the ring full at the line", () => {
    expect(resist(0)).toBe(0);
    expect(resist(20)).toBeGreaterThan(17);
    expect(resist(200)).toBeLessThan(200 * 0.6);
    expect(resist(5000)).toBeLessThanOrEqual(140);
    expect(ringFor(0)).toBe(0);
    expect(ringFor(ARM / 2)).toBe(0.5);
    expect(ringFor(ARM * 2)).toBe(1);
  });

  it("says what came in by name, or since when nothing has", () => {
    expect(refreshLine([{ name: "Maya R.", email: "m@x" }, { name: "Ana W.", email: "a@x" }], null)).toBe("2 new · Maya R., Ana W.");
    expect(refreshLine([], Date.parse("2026-12-10T20:41:00Z"))).toBe("Nothing new since 12:41 PM");
  });

  it("follows the finger, and springs back without a refresh when let go short", () => {
    const { onPull, page } = setup();
    touch("touchstart", 100, 100, page);
    const e = touch("touchmove", 100, 140, page);
    expect(page.style.transform).toMatch(/translate3d\(0(px)?,\s*3\d\.\d+px/);
    // the scroll area under the finger must not bounce as well
    expect(e.defaultPrevented).toBe(true);
    touch("touchend", 100, 140, page);
    expect(onPull).not.toHaveBeenCalled();
    expect(page.style.transform).toBe("");
  });

  it("past the line: says release, holds while checking, shows the result, then lets go", async () => {
    vi.useFakeTimers();
    const { onPull, done, page } = setup();
    act(() => {
      touch("touchstart", 100, 100, page);
      for (let y = 110; y <= 260; y += 10) touch("touchmove", 100, y, page);
    });
    expect(screen.getByText("Release to check")).toBeTruthy();
    act(() => void touch("touchend", 100, 260, page));
    expect(onPull).toHaveBeenCalledTimes(1);
    expect(page.style.transform).toContain("52px");
    expect(screen.getByText("Checking hello@ and Stripe")).toBeTruthy();
    // a second pull while it checks does nothing
    pull(page, 260);
    expect(onPull).toHaveBeenCalledTimes(1);
    await act(async () => {
      done.resolve("1 new · Maya R.");
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("1 new · Maya R.")).toBeTruthy();
    expect(page.style.transform).toContain("52px");
    await act(async () => void (await vi.advanceTimersByTimeAsync(900)));
    expect(page.style.transform).toBe("");
  });

  it("never pulls with a lead open, on a sideways swipe, a cancelled touch, or a scrolled page", () => {
    const { onPull, page, on } = setup(false);
    pull(page, 260);
    on.current = true;
    touch("touchstart", 100, 100, page);
    touch("touchmove", 200, 110, page);
    touch("touchmove", 260, 120, page);
    touch("touchend", 260, 120, page);
    pull(page, 260, "touchcancel");
    Object.defineProperty(page, "scrollTop", { value: 40, configurable: true });
    pull(page, 260);
    expect(onPull).not.toHaveBeenCalled();
  });

  it("never pulls from a wheel or trackpad: the ↻ button does that on a PC", () => {
    const { onPull, page } = setup();
    for (let i = 0; i < 6; i++) expect(wheel(page, -100).defaultPrevented).toBe(false);
    expect(page.style.transform).toBe("");
    expect(onPull).not.toHaveBeenCalled();
  });
});
