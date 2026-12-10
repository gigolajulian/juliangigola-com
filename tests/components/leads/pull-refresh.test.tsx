import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { ARM, PullRefresh, resist, spokesFor, WHEEL_IDLE } from "@/components/leads/pull-refresh";

/* A wheel or trackpad event at time `t` ms. */
const wheel = (target: EventTarget, deltaY: number, t: number, extra: Partial<WheelEventInit> = {}) => {
  const e = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY, ...extra });
  Object.defineProperty(e, "timeStamp", { value: t });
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
  const done = { resolve: () => {} };
  const onPull = vi.fn(() => new Promise<void>((r) => (done.resolve = r)));
  const onPulled = vi.fn();
  const on = { current: enabled };
  render(
    <PullRefresh onPull={onPull} onPulled={onPulled} enabled={on}>
      <p>list</p>
    </PullRefresh>,
  );
  const page = screen.getByText("list").parentElement as HTMLElement;
  return { onPull, onPulled, done, page, on };
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("pull to refresh", () => {
  it("drags with resistance, never past its most", () => {
    expect(resist(0)).toBe(0);
    expect(resist(20)).toBeGreaterThan(17);
    expect(resist(200)).toBeLessThan(200 * 0.6);
    expect(resist(5000)).toBeLessThanOrEqual(140);
    expect(spokesFor(0)).toBe(0);
    expect(spokesFor(ARM)).toBe(8);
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

  it("refreshes past the line, holds while the reload runs, then lets go", async () => {
    vi.useFakeTimers();
    const { onPull, onPulled, done, page } = setup();
    act(() => void pull(page, 260));
    expect(onPull).toHaveBeenCalledTimes(1);
    expect(onPulled).toHaveBeenCalledTimes(1);
    expect(page.style.transform).toContain("52px");
    expect(screen.getByRole("status", { name: "Refreshing" })).toBeTruthy();
    // a second pull while it spins does nothing
    pull(page, 260);
    expect(onPull).toHaveBeenCalledTimes(1);
    await act(async () => {
      done.resolve();
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(page.style.transform).toBe("");
    expect(screen.queryByRole("status", { name: "Refreshing" })).toBeNull();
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

  it("pulls on a PC or Mac too: a quick scroll up at the top refreshes once it stops", async () => {
    vi.useFakeTimers();
    const { onPull, done, page } = setup();
    // three notches of a mouse wheel, or a trackpad swipe
    let e!: WheelEvent;
    for (const t of [0, 40, 80]) e = wheel(page, -100, t);
    expect(e.defaultPrevented).toBe(true);
    expect(page.style.transform).toMatch(/translate3d/);
    expect(onPull).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(WHEEL_IDLE));
    expect(onPull).toHaveBeenCalledTimes(1);
    expect(page.style.transform).toContain("52px");
    await act(async () => {
      done.resolve();
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(page.style.transform).toBe("");
  });

  it("on the wheel, never pulls a little, or with a scroll that only arrives at the top, or on zoom", () => {
    vi.useFakeTimers();
    const { onPull, page } = setup();
    // one notch: springs back
    wheel(page, -100, 0);
    act(() => void vi.advanceTimersByTime(WHEEL_IDLE));
    // scrolling up from further down: the list is scrolled when the gesture starts
    Object.defineProperty(page, "scrollTop", { value: 300, configurable: true });
    wheel(page, -100, 1000);
    Object.defineProperty(page, "scrollTop", { value: 0, configurable: true });
    for (const t of [1040, 1080, 1120, 1160]) wheel(page, -100, t);
    act(() => void vi.advanceTimersByTime(WHEEL_IDLE));
    // ctrl + wheel is zoom
    for (const t of [3000, 3040, 3080, 3120]) wheel(page, -100, t, { ctrlKey: true });
    act(() => void vi.advanceTimersByTime(WHEEL_IDLE));
    expect(onPull).not.toHaveBeenCalled();
    expect(page.style.transform).toBe("");
  });
});
