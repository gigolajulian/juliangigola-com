import { describe, expect, it } from "vitest";
import { AI_SOURCE, enquirySource, SOURCES, sourceGroup } from "@/lib/leads/source";
import { leadsCsv, stats } from "@/lib/leads/lead-crm";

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
    expect(enquirySource({ referrer: "www.google.com", utm: "utm_source=chatgpt.com" })).toBe("www.google.com");
    expect(enquirySource({ utm: "utm_source=chatgpt.com" })).toBe(AI_SOURCE);
    expect(enquirySource({ utm: "utm_medium=x&utm_source=chatgpt.com" })).toBe(AI_SOURCE);
    expect(enquirySource({ utm: "utm_source=newsletter" })).toBe("Direct");
    expect(enquirySource(undefined)).toBe("Direct");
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
