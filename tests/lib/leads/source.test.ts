import { describe, expect, it } from "vitest";
import { AI_SOURCE, enquirySource, formSource, SOURCES, sourceGroup, sourceLabel } from "@/lib/leads/source";
import { leadsCsv, stats } from "@/lib/leads/lead-crm";
import { visitContext } from "@/lib/leads/enquiry";

describe("lead sources", () => {
  it("offers ChatGPT / AI on the desk's picker", () => {
    expect(SOURCES).toContain(AI_SOURCE);
  });

  it("folds AI assistants into one source, and leaves every other value as it was", () => {
    for (const s of ["chatgpt.com", "chat.openai.com", "www.perplexity.ai", "claude.ai", "gemini.google.com", "ChatGPT", "chatgpt", "AI", AI_SOURCE])
      expect(sourceGroup(s)).toBe(AI_SOURCE);
    for (const s of ["Instagram DM", "Referral", "Direct", "www.google.com", "l.instagram.com", "Airbnb", "Email"]) expect(sourceGroup(s)).toBe(s);
    expect(sourceGroup(undefined)).toBeUndefined();
    expect(sourceGroup("")).toBe("");
  });

  it("names an enquiry's source from its referrer, or ChatGPT's utm tag when there is none", () => {
    expect(enquirySource({ referrer: "chatgpt.com" })).toBe("chatgpt.com");
    // The utm string as components/analytics/visit-trail.tsx stores it: prefix dropped, space-separated.
    expect(enquirySource({ referrer: "www.google.com", utm: "source=chatgpt.com" })).toBe("www.google.com");
    expect(enquirySource({ utm: "source=chatgpt.com" })).toBe(AI_SOURCE);
    expect(enquirySource({ utm: "medium=referral source=chatgpt.com" })).toBe(AI_SOURCE);
    expect(enquirySource({ utm: "source=newsletter" })).toBe("Direct");
    expect(enquirySource({ utm: "campaign=xsource=chatgpt.com" })).toBe("Direct");
    expect(enquirySource(undefined)).toBe("Direct");
    // End to end from what the browser posts: a ChatGPT link with no referrer.
    const posted = (utm: string) => visitContext(JSON.stringify({ referrer: "", utm, path: "/" }));
    expect(enquirySource(posted("source=chatgpt.com"))).toBe(AI_SOURCE);
    expect(enquirySource(posted(""))).toBe("Direct");
  });
});

describe("the first touch on the desk", () => {
  it("labels Instagram, the site and Google, and names nothing for direct or other", () => {
    expect(sourceLabel("ig")).toBe("Instagram");
    expect(sourceLabel("site")).toBe("My site");
    expect(sourceLabel("google")).toBe("Google");
    for (const b of ["direct", "other", "", undefined, "facebook"]) expect(sourceLabel(b)).toBeUndefined();
  });

  it("names an enquiry's source from its first touch before the raw referrer", () => {
    expect(enquirySource({ src: "ig", referrer: "l.instagram.com" })).toBe("Instagram");
    expect(enquirySource({ src: "ig" })).toBe("Instagram");
    expect(enquirySource({ src: "site" })).toBe("My site");
    expect(enquirySource({ src: "google", referrer: "www.google.com" })).toBe("Google");
    // Direct and other fall back to what was always read.
    expect(enquirySource({ src: "direct" })).toBe("Direct");
    expect(enquirySource({ src: "other", referrer: "airbnb.com" })).toBe("airbnb.com");
    expect(enquirySource({ src: "other", utm: "source=chatgpt.com" })).toBe(AI_SOURCE);
    // End to end from what the browser posts, through the checks on the way in.
    const posted = (src: string) => visitContext(JSON.stringify({ src, path: "/book" }));
    expect(enquirySource(posted("ig"))).toBe("Instagram");
    expect(enquirySource(posted("<script>"))).toBe("Direct");
  });

  it("groups the labels as they are, so Numbers shows Instagram, not Direct or Not recorded", () => {
    for (const s of ["Instagram", "My site", "Google"]) expect(sourceGroup(s)).toBe(s);
  });
});

describe("the contact form's answer", () => {
  it("keeps the five answers, drops anything else, so an empty one falls back to the referrer", () => {
    for (const s of ["Instagram", "Google", AI_SOURCE, "A friend or referral", "Other"]) expect(formSource(s)).toBe(s);
    expect(formSource(" Google ")).toBe("Google");
    for (const v of ["", "google", "<script>", "Referral", null, undefined, 3]) expect(formSource(v)).toBeUndefined();
    expect(formSource("") ?? enquirySource({ referrer: "www.google.com" })).toBe("www.google.com");
  });
});

describe("the CSV and Sheet export", () => {
  it("writes the grouped source", () => {
    const lead = { email: "a@b.co", name: "A", stage: "New", source: "chatgpt.com", firstAt: "2026-12-01T00:00:00Z", lastAt: "2026-12-01T00:00:00Z", events: [] };
    const csv = leadsCsv([lead as never]);
    expect(csv).toContain(AI_SOURCE);
    expect(csv).not.toContain("chatgpt.com");
  });
});

describe("Numbers", () => {
  it("counts an AI host and a picked ChatGPT / AI as one source", () => {
    const at = "2026-12-01T00:00:00Z";
    const l = (email: string, source?: string) => ({ email, name: email, stage: "New", source, firstAt: at, lastAt: at, events: [] });
    const s = stats([l("a@b.co", "chatgpt.com"), l("c@d.co", AI_SOURCE), l("e@f.co", "Referral"), l("g@h.co")] as never, Date.parse(at));
    expect(s.sources.find((r) => r.source === AI_SOURCE)?.leads).toBe(2);
    expect(s.sources.map((r) => r.source).sort()).toEqual([AI_SOURCE, "Not recorded", "Referral"]);
  });
});
