import { describe, expect, it } from "vitest";
import { HOMEFIX_HEAD, homefix } from "@/lib/flags/homefix";

const run = (url: string) => {
  history.replaceState(null, "", url);
  delete document.documentElement.dataset.homefix;
  new Function(HOMEFIX_HEAD)();
  return homefix();
};

describe("homefix head script", () => {
  it("is on by default, ?homefix=0 turns it off for the tab, ?homefix=1 back on", () => {
    sessionStorage.clear();
    expect(run("/")).toBe(true);
    expect(run("/?homefix=0")).toBe(false);
    expect(run("/")).toBe(false);
    expect(run("/?homefix=1")).toBe(true);
    expect(run("/")).toBe(true);
  });
});
