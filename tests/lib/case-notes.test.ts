import { describe, expect, it } from "vitest";
import { CASE_NOTES } from "@/lib/work/case-notes";
import { getProject } from "@/lib/work/work";

describe("case notes", () => {
  it("name real projects and have no em dashes", () => {
    for (const [slug, n] of Object.entries(CASE_NOTES)) {
      expect(getProject(slug), slug).toBeTruthy();
      expect(Object.values(n).join(" ")).not.toMatch(/\u2014|!/);
    }
  });
});
