import { describe, expect, it } from "vitest";
import { HOMEFIX_HEAD, homefix, useHomefix } from "@/lib/flags/homefix";
import * as React from "react";
import { renderToString } from "react-dom/server";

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

describe("useHomefix", () => {
  it("is on in the server render, so the first paint matches the default", () => {
    const Probe = () => React.createElement("i", null, String(useHomefix()));
    expect(renderToString(React.createElement(Probe))).toBe("<i>true</i>");
  });
});
