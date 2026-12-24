// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { beaconOff, endView, takeEvents, track } from "@/lib/analytics/track";

/* The funnel queue behind the beacon: each step once per page view, nothing where the beacon is off. */

beforeEach(() => {
  endView();
  takeEvents();
});
afterEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, "doNotTrack", { value: null, configurable: true });
  history.replaceState(null, "", "/");
});

describe("track", () => {
  it("queues a step once per page view", () => {
    track("book", "portraits");
    track("book", "portraits");
    track("time", "portraits");
    expect(takeEvents()).toEqual([
      ["book", "portraits"],
      ["time", "portraits"],
    ]);
    expect(takeEvents()).toEqual([]);
  });

  it("counts a step again once the page view has ended", () => {
    track("sent");
    endView();
    track("sent");
    expect(takeEvents()).toEqual([
      ["sent", ""],
      ["sent", ""],
    ]);
  });

  it("queues nothing where the beacon is off", () => {
    Object.defineProperty(navigator, "doNotTrack", { value: "1", configurable: true });
    track("book", "portraits");
    expect(takeEvents()).toEqual([]);
    Object.defineProperty(navigator, "doNotTrack", { value: null, configurable: true });
    history.replaceState(null, "", "/admin/leads");
    track("book", "portraits");
    expect(takeEvents()).toEqual([]);
  });

  it("queues nothing on my own browser, while the booking form's own beacon stays on", () => {
    history.replaceState(null, "", "/?count=off");
    track("book", "portraits");
    history.replaceState(null, "", "/book/portraits");
    track("time", "portraits");
    expect(takeEvents()).toEqual([]);
    expect(beaconOff()).toBe(false);
  });
});
