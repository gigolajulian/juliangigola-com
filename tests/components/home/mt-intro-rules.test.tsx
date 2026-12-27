import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { returning, shouldPlay, timing } from "@/components/home/intro";
import { DAY_MS } from "@/lib/time-zone";

/* The v4 home intro's play rules, as they stand: which timing a visitor gets (returning)
   and whether it plays at all (shouldPlay). Read from the URL,
   local storage and session storage, so each case sets those and nothing else. */
const at = (q: string) => history.replaceState(null, "", `/${q}`);
const root = document.documentElement;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  at("");
});

afterEach(() => {
  delete root.dataset.mtLate;
});

describe("returning: the short intro for a browser that saw it in the last 30 days", () => {
  it("is false with no stamp", () => {
    expect(returning()).toBe(false);
  });

  it("is true for a stamp from 29 days ago and false for one from 31 days ago", () => {
    localStorage.setItem("jg-intro-at", String(Date.now() - 29 * DAY_MS));
    expect(returning()).toBe(true);
    localStorage.setItem("jg-intro-at", String(Date.now() - 31 * DAY_MS));
    expect(returning()).toBe(false);
  });

  it("?intro=2 asks for the short one", () => {
    at("?intro=2");
    expect(returning()).toBe(true);
  });

  it("?intro=1 asks for the full one, even with a fresh stamp", () => {
    localStorage.setItem("jg-intro-at", String(Date.now()));
    at("?intro=1");
    expect(returning()).toBe(false);
  });
});

describe("timing: how long the intro runs", () => {
  const width = (px: number) =>
    vi.spyOn(window, "matchMedia").mockImplementation((q) => ({ matches: q === "(max-width:599px)" && px < 600 }) as MediaQueryList);
  afterEach(() => vi.restoreAllMocks());

  it("a first visit is 4.3s on a phone and 5.3s wider, with the same 1500ms push", () => {
    width(390);
    const phone = timing();
    width(600);
    const wide = timing();
    expect([phone.end, wide.end]).toEqual([4300, 5300]);
    expect([phone.land - phone.push, wide.land - wide.push]).toEqual([1500, 1500]);
  });

  it("a return visit is 3.2s on both", () => {
    at("?intro=2");
    for (const px of [390, 1440]) {
      width(px);
      expect(timing().end).toBe(3200);
    }
  });
});

describe("shouldPlay: whether the intro runs on this load", () => {
  it("plays by default", () => {
    expect(shouldPlay()).toBe(true);
  });

  it("?intro=0 turns it off", () => {
    at("?intro=0");
    expect(shouldPlay()).toBe(false);
  });

  it("does not play once the head script gave the page back (mtLate)", () => {
    root.dataset.mtLate = "";
    expect(shouldPlay()).toBe(false);
  });

  it("plays once a session, and ?intro=1 plays it again", () => {
    sessionStorage.setItem("jg-intro", "1");
    expect(shouldPlay()).toBe(false);
    at("?intro=1");
    expect(shouldPlay()).toBe(true);
  });
});
