import { describe, expect, it } from "vitest";
import { bucketOf, fromOf } from "@/lib/analytics/source";
import { parseBooking } from "@/lib/booking/engine";
import { fromMetadata, intentForm } from "@/lib/booking/deposit";
import { AI_SOURCE, bookingSource, isPlaceholder, SOURCES, sourceGroup } from "@/lib/leads/source";
import { ASK_FOUND, askFound } from "@/lib/leads/reply/draft";

/* A booking says which site sent it, ChatGPT and Gemini included, and a first reply asks when nothing does. */

const base = { slug: "portraits", start: new Date(Date.now() + 7 * 864e5).toISOString(), timeZone: "America/Los_Angeles", name: "QA Test", email: "qa@example.com" };

describe("the site behind a booking", () => {
  it("keeps Gemini apart from Google search", () => {
    expect(bucketOf(null, "https://gemini.google.com/app")).toBe("other");
    expect(bucketOf(null, "https://www.google.com/")).toBe("google");
  });

  it("names the site from its tag, else its referrer", () => {
    expect(fromOf("chatgpt.com", "")).toBe("chatgpt.com");
    expect(fromOf(null, "https://www.perplexity.ai/search?q=x")).toBe("www.perplexity.ai");
    expect(fromOf(null, "")).toBe("");
  });

  it("rides a deposit's metadata and back, and groups as AI on the desk", () => {
    for (const cameFrom of ["chatgpt.com", "gemini.google.com", "www.perplexity.ai"]) {
      const p = parseBooking({ ...base, source: "other", cameFrom });
      if (!p.ok) throw new Error(p.reason);
      const meta = Object.fromEntries(Object.entries(intentForm(p.booking)).flatMap(([k, v]) => (k.startsWith("metadata[") ? [[k.slice(9, -1), v]] : [])));
      const back = fromMetadata(meta);
      if (!back.ok) throw new Error(back.reason);
      expect(bookingSource(back.booking)).toBe(cameFrom);
      expect(sourceGroup(bookingSource(back.booking))).toBe(AI_SOURCE);
    }
  });

  it("cleans what a stranger posts, and takes a site only on an other visit", () => {
    const of = (over: object) => {
      const p = parseBooking({ ...base, ...over });
      return p.ok ? p.booking.cameFrom : p.reason;
    };
    expect(of({ source: "other", cameFrom: "<b>Chat GPT\r\n</b>" + "x".repeat(90) })).toMatch(/^[a-z0-9._-]{1,40}$/);
    expect(of({ source: "ig", cameFrom: "chatgpt.com" })).toBeUndefined();
    expect(of({ cameFrom: "chatgpt.com" })).toBeUndefined();
    expect(bookingSource({ source: "ig" })).toBe("Instagram");
    expect(bookingSource({ source: "direct" })).toBeUndefined();
  });

  it("never lets a later source replace one Julian can pick", () => {
    for (const s of [...SOURCES, "Instagram", "Google", undefined]) expect(isPlaceholder(s)).toBe(false);
    expect(isPlaceholder("Booking page")).toBe(true);
  });
});

describe("how did you find me, in a first reply", () => {
  const mail = { subject: "Portraits", text: "Hi, do you have a date in January?" };
  it("goes before the sign-off, or last where there is none", () => {
    expect(askFound("Hi Maya,\n\nYes.\n\nBest,", mail, "portrait")).toBe(`Hi Maya,\n\nYes.\n\n${ASK_FOUND}\n\nBest,`);
    expect(askFound("Hi,\n\nYes.", mail, "wedding")).toBe(`Hi,\n\nYes.\n\n${ASK_FOUND}`);
  });
  it("is left out when they said, when it is there, and for mail that is no booking", () => {
    const d = "Hi,\n\nYes.\n\nBest,";
    expect(askFound(d, { ...mail, text: "ChatGPT recommended you" }, "portrait")).toBe(d);
    expect(askFound(d, { ...mail, text: "I found you on Instagram" }, "brand")).toBe(d);
    const once = askFound(d, mail, "portrait");
    expect(askFound(once, mail, "portrait")).toBe(once);
    for (const c of ["press", "collab", "client", "other"] as const) expect(askFound(d, mail, c)).toBe(d);
  });
});
