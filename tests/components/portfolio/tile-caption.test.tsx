import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { Tile } from "@/components/portfolio/work-tiles";
import { withSpec } from "@/lib/work/brand-blocks";

const p = { slug: "zoe", name: "ZOE", disciplines: ["Studio Digitals"], credits: "", frames: 3, cover: "/work/zoe/01.jpg" };

it("a cover's name and discipline sit under the photo, never on it", () => {
  const { container } = render(<Tile p={p} />);
  expect(container.querySelector(".ph")!.textContent).toBe("");
  expect(container.querySelector(".wt-c")!.textContent).toBe("ZOEStudio Digitals");
});

it("spec work says so in the caption and in the link's name", () => {
  const label = withSpec("oakley-x-nike", "Brand Campaigns");
  const { container } = render(<Tile p={{ ...p, slug: "oakley-x-nike", name: "OAKLEY X NIKE", disciplines: ["Brand Campaigns"], label }} />);
  expect(container.querySelector(".wt-l")!.textContent).toBe(label);
  expect(container.querySelector("a")!.getAttribute("aria-label")).toBe(`OAKLEY X NIKE ${label}`);
  expect(label).toContain("spec");
});

// Wide text shadows on every cover name made the page freeze, then leap, on a Mac (2026-12-25).
it("the grid's captions carry no text shadow", () => {
  const rules = readFileSync("app/styles/v3.css", "utf8").match(/[^{}]*\.wt-[cnl]\b[^{}]*\{[^}]*\}/g) ?? [];
  expect(rules.length).toBeGreaterThan(0);
  expect(rules.filter((r) => r.includes("text-shadow"))).toEqual([]);
});
