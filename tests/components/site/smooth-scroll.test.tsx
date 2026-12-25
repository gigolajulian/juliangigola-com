import { describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";

type Opts = { lerp: number; virtualScroll: (d: { deltaY: number; event: Event }) => boolean };
const lenis = vi.hoisted(() => ({ options: null as unknown as Opts, made: 0, destroyed: 0, to: [] as number[], log: [] as string[] }));
vi.mock("lenis", () => ({
  default: class {
    animatedScroll = 0;
    targetScroll = 0;
    constructor(public options: Opts) {
      lenis.options = options;
      lenis.made++;
    }
    on() {}
    resize() {
      lenis.log.push("resize");
    }
    scrollTo(y: number) {
      lenis.to.push(y);
      lenis.log.push(`to ${y}`);
    }
    destroy() {
      lenis.destroyed++;
    }
  },
}));

import { SmoothScroll, jumpTo, onLenisScroll, scrollTop, shiftScroll } from "@/components/site/smooth-scroll";

describe("smooth-scroll", () => {
  it("scrollTop and shiftScroll fall back to the window without Lenis", () => {
    const to = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    window.scrollBy = vi.fn();
    scrollTop();
    expect(to).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
    shiftScroll(40);
    expect(window.scrollBy).toHaveBeenCalledWith(0, 40);
  });

  it("onLenisScroll returns an unsubscribe", () => {
    const off = onLenisScroll(() => {});
    expect(typeof off).toBe("function");
    off();
  });

  it("SmoothScroll starts Lenis, routes scrollTop through it, and destroys it", async () => {
    const { container, unmount } = render(<SmoothScroll />);
    expect(container.innerHTML).toBe("");
    await waitFor(() => expect(lenis.made).toBe(1)); // a dynamic import, so it lands a tick later
    scrollTop();
    expect(lenis.to).toEqual([0]);
    // a Back's restore: Lenis measures the new page before it jumps, or it clamps to the last page's height
    lenis.log.length = 0;
    jumpTo(2220);
    expect(lenis.log).toEqual(["resize", "to 2220"]);
    unmount();
    expect(lenis.destroyed).toBe(1);
  });

  it.each([
    ["Macintosh", "/portfolio", 1],
    ["Macintosh", "/portfolio/paradox", 1],
    ["Macintosh", "/", 0.13],
    ["Windows NT 10.0", "/portfolio", 0.13],
  ])("on %s, a wheel on %s scrolls at lerp %d", async (os, path, lerp) => {
    const ua = vi.spyOn(navigator, "userAgent", "get").mockReturnValue(`Mozilla/5.0 (${os}) Chrome/159`);
    const made = lenis.made;
    const { unmount } = render(<SmoothScroll />);
    await waitFor(() => expect(lenis.made).toBe(made + 1));
    history.pushState(null, "", path); // a client hop, after Lenis started
    lenis.options.virtualScroll({ deltaY: 40, event: new Event("wheel") });
    expect(lenis.options.lerp).toBe(lerp);
    unmount();
    history.pushState(null, "", "/");
    ua.mockRestore();
  });

  it("SmoothScroll leaves touch screens native and never loads Lenis", async () => {
    const mm = vi.spyOn(window, "matchMedia").mockImplementation(
      (q: string) => ({ matches: q.includes("pointer: coarse"), media: q }) as MediaQueryList,
    );
    const made = lenis.made;
    const { unmount } = render(<SmoothScroll />);
    await new Promise((r) => setTimeout(r, 20));
    expect(lenis.made).toBe(made);
    unmount();
    mm.mockRestore();
  });
});
