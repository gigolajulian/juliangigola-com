import { afterEach, expect, it, vi } from "vitest";
import { rack } from "@/lib/motion/rack";

const page = () => {
  document.body.innerHTML = `<figure><img><span class="pj-rack"></span></figure>`;
  const img = document.querySelector("img")!;
  img.animate = vi.fn() as unknown as typeof img.animate;
  return { img, box: document.querySelector<HTMLElement>(".pj-rack")! };
};
const reduce = (on: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: on }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("lifts its cover after 4s when the photo never loads", () => {
  vi.useFakeTimers();
  reduce(false);
  const { img, box } = page();
  Object.defineProperty(img, "complete", { value: false });
  rack(box, true);
  expect(box.dataset.hold).toBe("");
  vi.advanceTimersByTime(4000);
  expect(box.dataset.hold).toBeUndefined();
});

it("runs once, fades under reduced motion, and stays still on Back", () => {
  reduce(true);
  const a = page();
  a.box.dataset.go = ""; // page-fly.tsx: a link opened it
  rack(a.box);
  rack(a.box);
  expect(a.img.animate).toHaveBeenCalledTimes(1);
  expect(a.box.dataset.hold).toBeUndefined();
  const b = page();
  rack(b.box);
  expect(b.img.animate).not.toHaveBeenCalled();
});
