import { describe, expect, it, vi } from "vitest";
import { onSettled } from "@/components/home/motion/hero";
import { heroSettleLite } from "@/lib/flags/hero-settle";

const anim = (ok = true) => ({ finished: ok ? Promise.resolve({} as Animation) : Promise.reject(new Error("cancelled")) }) as Pick<Animation, "finished">;
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("hero settle", () => {
  it("off: one retone per animation, as before", async () => {
    const fn = vi.fn();
    onSettled([anim(), anim(), anim(), anim(false)], fn, false);
    await flush();
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("lite: one retone after all of them, cancelled ones included", async () => {
    const fn = vi.fn();
    onSettled([anim(), anim(), anim(), anim(false)], fn, true);
    await flush();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("lite: waits for the last animation", async () => {
    const fn = vi.fn();
    let done!: () => void;
    const slow = { finished: new Promise<Animation>((r) => (done = () => r({} as Animation))) } as Pick<Animation, "finished">;
    onSettled([anim(), slow], fn, true);
    await flush();
    expect(fn).not.toHaveBeenCalled();
    done();
    await flush();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("flag: on by default, off with ?settle=0", () => {
    expect(heroSettleLite()).toBe(true);
    window.history.pushState({}, "", "/?settle=0");
    expect(heroSettleLite()).toBe(false);
    window.history.pushState({}, "", "/");
  });
});
