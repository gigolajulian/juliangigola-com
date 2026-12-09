import { describe, expect, it } from "vitest";
import { getsCover } from "@/lib/edge/first-paint";

/* The stylesheets turn non-blocking only where the JG cover shows (`lib/edge/first-paint.ts`). */
const req = (url: string, site?: string) => new Request(`https://juliangigola.com${url}`, { headers: site ? { "sec-fetch-site": site } : {} });

describe("getsCover", () => {
  it("is on for a first arrival on an inner page", () => {
    expect(getsCover(req("/portfolio/dark-matter", "cross-site"))).toBe(true);
    expect(getsCover(req("/portfolio", "none"))).toBe(true);
    expect(getsCover(req("/portfolio/dark-matter"))).toBe(true); // no header: an older browser
    expect(getsCover(req("/portfolio/dark-matter?intro=1", "same-origin"))).toBe(true);
  });
  it("is off inside the site, on the homepage, the booking pages, admin and the opt-outs", () => {
    expect(getsCover(req("/portfolio/dark-matter", "same-origin"))).toBe(false);
    for (const p of ["/", "/book", "/book/portraits", "/admin/leads", "/proof/x", "/delivery/x", "/contract/x", "/portfolio?intro=0", "/portfolio?fp=0"])
      expect(getsCover(req(p, "cross-site"))).toBe(false);
    expect(getsCover(new Request("https://leads.juliangigola.com/x"))).toBe(false);
  });
});
