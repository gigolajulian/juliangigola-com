import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import raw from "../../content/site.json";
import { SESSIONS } from "@/lib/booking/catalog";
import { CONTENT, CONTENT_PATH, parse } from "@/lib/content";
import { depositFor } from "@/lib/leads/deposit-terms";
import { COVER_RELEASES } from "@/lib/work/cover-art-data";

/* The parsed `content/site.json` (`lib/content.ts`) and the generated
   cover-art set it picks from (`lib/work/cover-art-data.ts`). */

describe("CONTENT", () => {
  it("reads from the path the editor writes", () => {
    expect(existsSync(CONTENT_PATH)).toBe(true);
  });

  it("has unique session slugs, each with something included", () => {
    const slugs = CONTENT.sessions.map((s) => s.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of CONTENT.sessions) expect(s.includes.length).toBeGreaterThan(0);
  });

  it("has unique video ids", () => {
    const ids = CONTENT.videos.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("picks cover art only from releases that exist", () => {
    const known = new Set(COVER_RELEASES.map((r) => r.slug));
    expect(CONTENT.coverArt.filter((s) => !known.has(s))).toEqual([]);
  });
});

describe("a session's price in the build check", () => {
  const priced = (slug: string, from: unknown) => () =>
    parse({ ...raw, sessions: raw.sessions.map((s) => (s.slug === slug ? { ...s, from } : s)) });

  it("refuses 0, below 0, a fraction, a word and a missing one, on a quoted session too", () => {
    for (const slug of ["portraits", "weddings"])
      for (const bad of [0, -400, 450.5, "400", undefined]) expect(priced(slug, bad), `${slug} ${bad}`).toThrow(/sessions\[\d\]\.from/);
  });
  it("refuses less than the deposit of every session that takes one, and allows the deposit, more, or by quote", () => {
    const paid = raw.sessions.filter((s) => SESSIONS[s.slug as "portraits"].paid);
    expect(paid.map((s) => s.slug).sort()).toEqual(["graduation", "headshots", "portraits", "studio-digitals"]);
    for (const { slug } of paid) {
      const deposit = depositFor(SESSIONS[slug as "portraits"].cal!.split("/")[1]);
      expect(priced(slug, deposit - 1), slug).toThrow(`Below its $${deposit} deposit`);
      for (const ok of [deposit, deposit + 100, null]) expect(priced(slug, ok), `${slug} ${ok}`).not.toThrow();
    }
  });
});

describe("COVER_RELEASES", () => {
  it("has unique slugs and one or two frames each, with a thumb", () => {
    const slugs = COVER_RELEASES.map((r) => r.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const r of COVER_RELEASES) {
      expect([1, 2]).toContain(r.frames.length);
      for (const f of r.frames) expect(f.thumb).toBeTruthy();
      if (r.frames.length === 2) expect(r.frames.every((f) => f.side)).toBe(true);
    }
  });
});
