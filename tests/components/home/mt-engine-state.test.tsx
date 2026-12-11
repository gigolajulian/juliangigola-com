import { afterEach, expect, test, vi } from "vitest";
import { startEngine } from "@/components/home/motion/engine";
import { barDrivers } from "@/components/home/motion/bars";

/* A driver's state lives in its setup closure, one per section: two sections
   with one driver name never share it (engine.ts Driver.setup). */

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

test("two sections with one driver name keep separate state", () => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  const root = document.createElement("div");
  root.innerHTML = '<section data-mt="book"></section><section data-mt="book"></section>';
  document.body.append(root);
  const stop = startEngine(root, barDrivers);
  vi.advanceTimersToNextFrame();
  vi.advanceTimersToNextFrame();
  // jsdom boxes are all zero: both tops sit above 0.45 of the screen, so both take the bar
  const secs = [...root.querySelectorAll("section")];
  expect(secs.map((s) => s.hasAttribute("data-bar"))).toEqual([true, true]);
  stop();
  expect(secs.map((s) => s.hasAttribute("data-bar"))).toEqual([false, false]);
});

test("the frames hold while the splash covers the page, and pick up at intro state 3", () => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  const html = document.documentElement;
  html.dataset.mtIntro = "1";
  const root = document.createElement("div");
  root.innerHTML = '<section data-mt="book"></section>';
  document.body.append(root);
  let steps = 0;
  const stop = startEngine(root, [{ name: "book", always: true, setup: () => ({ frame: () => void steps++ }) }]);
  vi.advanceTimersToNextFrame();
  const first = steps;
  expect(first).toBeGreaterThan(0); // one frame sets the resting values
  html.dataset.mtIntro = "2";
  for (let i = 0; i < 5; i++) vi.advanceTimersToNextFrame();
  expect(steps).toBe(first);
  html.dataset.mtIntro = "3";
  vi.advanceTimersToNextFrame();
  expect(steps).toBeGreaterThan(first);
  stop();
  delete html.dataset.mtIntro;
});
