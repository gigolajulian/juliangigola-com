// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bucketOf, cleanTag, foldSources, inInstagramApp, withApp } from "@/lib/analytics/source";

/* Where a visit came from: the utm tags, the buckets, the first touch kept for the session. */

const IG_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0.0.20.101";

describe("cleanTag", () => {
  it("lowercases, trims, keeps only a-z 0-9 . _ - and stops at 40 characters", () => {
    expect(cleanTag("  IG ")).toBe("ig");
    expect(cleanTag("Portfolio CTA!<b>")).toBe("portfolioctab");
    expect(cleanTag("a.b_c-d")).toBe("a.b_c-d");
    expect(cleanTag("x".repeat(80))).toHaveLength(40);
    expect(cleanTag(null)).toBe("");
    expect(cleanTag(7)).toBe("");
  });
});

describe("bucketOf", () => {
  it("reads utm_source first", () => {
    expect(bucketOf("ig", "https://www.google.com/", "")).toBe("ig");
    expect(bucketOf(" Instagram ")).toBe("ig");
    expect(bucketOf("site")).toBe("site");
    expect(bucketOf("google")).toBe("google");
    expect(bucketOf("newsletter")).toBe("other");
    expect(bucketOf("chatgpt.com")).toBe("other");
  });

  it("falls back to the referrer, then the in-app browser, then direct", () => {
    expect(bucketOf(null, "https://l.instagram.com/?u=x")).toBe("ig");
    expect(bucketOf(null, "https://www.instagram.com/")).toBe("ig");
    expect(bucketOf(null, "https://www.google.com/")).toBe("google");
    expect(bucketOf(null, "https://www.google.co.uk/search")).toBe("google");
    expect(bucketOf(null, "https://juliangigola.com/portfolio")).toBe("site");
    expect(bucketOf(null, "https://notgoogle.com/")).toBe("other");
    expect(bucketOf(null, "https://example.com/google.com")).toBe("other");
    expect(bucketOf(null, "", IG_UA)).toBe("ig");
    expect(bucketOf(null, "not a url", IG_UA)).toBe("ig");
    expect(bucketOf(null, "", "Mozilla/5.0 Safari")).toBe("direct");
    expect(bucketOf("", "", "")).toBe("direct");
  });
});

describe("the Instagram app rule", () => {
  it("only moves a direct visit, so a utm or a referrer keeps winning and nothing is counted twice", () => {
    expect(inInstagramApp(IG_UA)).toBe(true);
    expect(inInstagramApp("Mozilla/5.0 Safari")).toBe(false);
    expect(withApp("direct", IG_UA)).toBe("ig");
    expect(withApp("direct", "Mozilla/5.0 Safari")).toBe("direct");
    for (const b of ["google", "site", "other", "ig"] as const) expect(withApp(b, IG_UA)).toBe(b);
    // The page's answer run through the server's pass again is the same answer.
    for (const [utm, ref] of [["ig", ""], ["newsletter", ""], [null, "https://www.google.com/"], [null, ""]] as const) {
      const once = bucketOf(utm, ref, IG_UA);
      expect(withApp(once, IG_UA)).toBe(once);
    }
    expect(bucketOf("newsletter", "https://l.instagram.com/", IG_UA)).toBe("other");
    expect(bucketOf(null, "https://www.google.com/", IG_UA)).toBe("google");
  });
});

describe("the first touch", () => {
  let mod: typeof import("@/lib/analytics/source");
  beforeEach(async () => {
    sessionStorage.clear();
    vi.resetModules();
    mod = await import("@/lib/analytics/source");
  });
  afterEach(() => {
    history.replaceState(null, "", "/");
    Object.defineProperty(navigator, "doNotTrack", { value: null, configurable: true });
  });

  it("is read from the landing URL, kept for the session and counted as a new session once", async () => {
    history.replaceState(null, "", "/book?utm_source=IG&utm_medium=Story&utm_campaign=Dec%20Drop!");
    expect(mod.touch()).toEqual({ b: "ig", m: "story", c: "decdrop" });
    expect(JSON.parse(sessionStorage.getItem("jg-source")!)).toEqual({ b: "ig", m: "story", c: "decdrop" });
    expect(mod.takeFresh()).toBe(true);
    expect(mod.takeFresh()).toBe(false);
    // Later pages, other tags and a fresh page load of the module: the first touch stays.
    history.replaceState(null, "", "/portfolio?utm_source=site&utm_medium=portfolio-cta");
    expect(mod.touch()!.b).toBe("ig");
    vi.resetModules();
    const again = await import("@/lib/analytics/source");
    expect(again.touch()).toEqual({ b: "ig", m: "story", c: "decdrop" });
    expect(again.takeFresh()).toBe(false);
  });

  it("derives a source from the referrer and the in-app browser when there is no utm", () => {
    Object.defineProperty(document, "referrer", { value: "https://l.instagram.com/", configurable: true });
    expect(mod.touch()!.b).toBe("ig");
    Object.defineProperty(document, "referrer", { value: "", configurable: true });
  });

  it("gives the booking and enquiry field, and nothing where tracking is off", async () => {
    history.replaceState(null, "", "/book?utm_source=site&utm_medium=portfolio-cta");
    expect(mod.sourceField()).toEqual({ source: "site" });
    sessionStorage.clear();
    vi.resetModules();
    Object.defineProperty(navigator, "doNotTrack", { value: "1", configurable: true });
    const m = await import("@/lib/analytics/source");
    expect(m.touch()).toBeNull();
    expect(m.sourceField()).toEqual({});
    expect(sessionStorage.getItem("jg-source")).toBeNull();
  });
});

describe("foldSources", () => {
  it("folds rows into one line per bucket, zero for the rest, junk ignored", () => {
    const rows = [
      { src: "ig", kind: "view", step: "", n: 12 },
      { src: "ig", kind: "event", step: "book", n: "5" },
      { src: "ig", kind: "event", step: "paid", n: 1 },
      { src: "google", kind: "event", step: "time", n: 2 },
      { src: "ig", kind: "event", step: "contact", n: 9 },
      { src: "nope", kind: "view", step: "", n: 4 },
    ];
    const out = foldSources(rows);
    expect(out.ig).toEqual({ visits: 12, book: 5, time: 0, pay: 0, paid: 1 });
    expect(out.google).toEqual({ visits: 0, book: 0, time: 2, pay: 0, paid: 0 });
    expect(out.direct).toEqual({ visits: 0, book: 0, time: 0, pay: 0, paid: 0 });
  });
});
