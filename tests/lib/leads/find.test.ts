import { describe, expect, it } from "vitest";
import { answers, chipOn, parseFind, toggleChip } from "@/lib/leads/find";

describe("parseFind", () => {
  it("reads filters and free words in any order and case", () => {
    expect(parseFind("Noor stage:Quoted source:ig makeup is:late")).toEqual({
      filters: { stage: "quoted", source: "ig", is: "late" },
      words: ["noor", "makeup"],
    });
  });
  it("takes the names people type for a source", () => {
    for (const w of ["ig", "IG", "instagram"]) expect(parseFind(`source:${w}`).filters).toEqual({ source: "ig" });
    for (const w of ["site", "website"]) expect(parseFind(`source:${w}`).filters).toEqual({ source: "site" });
  });
  it("keeps an unknown name or value as plain text", () => {
    for (const w of ["from:ig", "stage:nowhere", "source:fax", "is:tall", "12:30", "is:latest"]) expect(parseFind(w)).toEqual({ filters: {}, words: [w] });
  });
  it("lets a filter be typed letter by letter, and the last of a kind wins", () => {
    expect(parseFind("stage:")).toEqual({ filters: {}, words: [] });
    expect(parseFind("stage:call").filters).toEqual({ stage: "call" });
    expect(parseFind("stage:quoted stage:inquiry").filters).toEqual({ stage: "inquiry" });
  });
});

describe("chips", () => {
  it("puts a filter in, in place of another of its kind, and takes it out", () => {
    expect(toggleChip("noor stage:inquiry", "stage:quoted")).toBe("noor stage:quoted ");
    expect(toggleChip("noor stage:quoted ", "stage:quoted")).toBe("noor ");
    expect(toggleChip("stage:quoted", "stage:quoted")).toBe("");
  });
  it("is on for the same filter typed another way", () => {
    expect(chipOn("source:instagram", "source:ig")).toBe(true);
    expect(toggleChip("source:instagram", "source:ig")).toBe("");
    expect(chipOn("source:ig", "source:site")).toBe(false);
  });
});

describe("answers", () => {
  const facts = { stage: "Quoted", source: "ig" as const, late: true };
  it("wants every filter and every word", () => {
    expect(answers(parseFind("stage:quoted is:late raman pri"), "Priya Raman", facts)).toBe(true);
    expect(answers(parseFind("stage:quoted noor"), "Priya Raman", facts)).toBe(false);
    expect(answers(parseFind("source:site"), "Priya Raman", facts)).toBe(false);
    expect(answers(parseFind("is:late"), "Priya Raman", { ...facts, late: false })).toBe(false);
  });
  it("leaves pages and actions out once a filter is on", () => {
    expect(answers(parseFind("new"), "New lead")).toBe(true);
    expect(answers(parseFind("source:ig new"), "New lead")).toBe(false);
  });
});
