import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { ClickBeacon } from "@/components/analytics/click-beacon";
import { track } from "@/lib/analytics/track";

afterEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/");
});

/** One page view at `url`, opened and left: how many beacons it sent. */
const visit = (url: string) => {
  const send = vi.fn(() => true);
  Object.defineProperty(navigator, "sendBeacon", { value: send, configurable: true });
  history.replaceState(null, "", url);
  render(<ClickBeacon />).unmount();
  return send.mock.calls.length;
};

describe("ClickBeacon", () => {
  it("sends the presses once when the page view ends", () => {
    const send = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", { value: send, configurable: true });
    const btn = document.createElement("button");
    btn.textContent = "Book a session";
    document.body.append(btn);
    const { container, unmount } = render(<ClickBeacon />);
    expect(container.innerHTML).toBe("");
    fireEvent.pointerDown(btn, { clientX: 10, clientY: 10 });
    unmount();
    expect(send).toHaveBeenCalledTimes(1);
    const [url, body] = send.mock.calls[0] as unknown as [string, string];
    expect(url).toBe("/api/beacon");
    const beacon = JSON.parse(body);
    expect(beacon.p).toBe("/");
    expect(beacon.v).toBe(true);
    expect(beacon.c[0][2]).toBe("Book a session");
    // The session's first touch rides along, and this first beacon counts the visit.
    expect(beacon).toMatchObject({ s: "direct", ns: 1 });
    btn.remove();
  });

  it("counts a press inside data-private without its words", () => {
    const send = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", { value: send, configurable: true });
    const { getByRole, unmount } = render(
      <div data-private="">
        <button type="button">Not sure yet</button>
        <ClickBeacon />
      </div>,
    );
    fireEvent.pointerDown(getByRole("button"), { clientX: 10, clientY: 10 });
    unmount();
    const [, body] = send.mock.calls[0] as unknown as [string, string];
    expect(JSON.parse(body).c).toHaveLength(1);
    expect(body).not.toContain("Not sure yet");
  });

  it("carries the funnel steps in the beacon, once, and sends a step even with no click", () => {
    const send = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", { value: send, configurable: true });
    const { unmount } = render(<ClickBeacon />);
    track("book", "portraits");
    track("book", "portraits");
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pagehide"));
    unmount();
    const bodies = (send.mock.calls as unknown as [string, string][]).map((c) => JSON.parse(c[1]));
    expect(bodies).toHaveLength(1);
    expect(bodies[0].e).toEqual([["book", "portraits"]]);
    // The same session: the touch again, no second visit.
    expect(bodies[0].s).toBe("direct");
    expect(bodies[0].ns).toBeUndefined();
  });

  it("leaves out a browser that has opened /admin", () => {
    expect(visit("/book")).toBe(1);
    expect(visit("/admin/leads")).toBe(0);
    expect(visit("/book")).toBe(0);
  });

  it("leaves out a browser that opened ?count=off, until ?count=on", () => {
    expect(visit("/?count=off")).toBe(0);
    expect(visit("/portfolio")).toBe(0);
    expect(visit("/?count=on")).toBe(1);
    expect(visit("/portfolio")).toBe(1);
  });

  it("counts a visitor on a page that only starts like /admin", () => {
    expect(visit("/administration")).toBe(1);
  });
});
