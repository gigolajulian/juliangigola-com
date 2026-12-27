import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const on = (platform?: string) =>
  Object.defineProperty(navigator, "userAgentData", { value: platform && { platform }, configurable: true });
const boxes = () => document.querySelectorAll("html > div[aria-hidden]").length;
const load = async () => (await import("@/components/site/gpu-prime")).primeGpu;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  document.documentElement.dataset.coverHold = "";
});
afterEach(() => (vi.useRealTimers(), document.querySelectorAll("html > div").forEach((d) => d.remove())));

it("draws once under the cover on Windows Chrome, then cleans up", async () => {
  on("Windows");
  const prime = await load();
  prime(73);
  expect(boxes()).toBe(1);
  // unscaled, its edges sit on whole pixels, which is a different program
  expect(document.querySelector<HTMLImageElement>("html > div img")!.style.transform).toBe("scale(0.9)");
  vi.advanceTimersByTime(500);
  expect(boxes()).toBe(0);
  prime(73);
  expect(boxes()).toBe(0);
});

it("does nothing elsewhere, or once cancelled", async () => {
  const prime = await load();
  for (const p of ["macOS", undefined]) {
    on(p);
    prime(73);
  }
  on("Windows");
  const ready = vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
  prime(73)();
  dispatchEvent(new Event("load"));
  ready.mockRestore();
  expect(boxes()).toBe(0);
});

it("with no cover, waits until nothing moves and nobody touches the page", async () => {
  on("Windows");
  delete document.documentElement.dataset.coverHold;
  const running = [{ playState: "running" }] as Animation[];
  let anims = running;
  Object.defineProperty(document, "getAnimations", { value: () => anims, configurable: true });
  const prime = await load();
  prime(73)(); // cancelled: a page left before it went still
  const cancel = prime(73);
  vi.advanceTimersByTime(3000);
  expect(boxes()).toBe(0);
  anims = [];
  vi.advanceTimersByTime(500);
  dispatchEvent(new Event("pointermove"));
  vi.advanceTimersByTime(500);
  expect(boxes()).toBe(0);
  vi.advanceTimersByTime(250);
  expect(boxes()).toBe(1);
  vi.advanceTimersByTime(3000);
  expect(boxes()).toBe(0); // once
  cancel();
});

it("uses the bar's own frost, and the bar's fade never changes the blur size", () => {
  const css = readFileSync("app/styles/navfx.css", "utf8");
  const frost = readFileSync("components/site/gpu-prime.ts", "utf8").match(/FROST = "(.+?)"/)![1];
  expect(css).toContain(`;backdrop-filter:${frost};border-bottom:.5px`);
  for (const k of ["navfx-in{from", "navfx-out{to"])
    expect(css).toMatch(new RegExp(`@keyframes ${k}\\{[^}]*;backdrop-filter:${frost.replace(/[()]/g, "\\$&")} opacity\\(0\\)`));
});
