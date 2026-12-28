import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { drawDates, RollIn, rollOn } from "@/components/booking/picker/roll-in";
import { monthWeeks } from "@/components/booking/picker/day-grid";
import { localDayKey } from "@/components/booking/picker/dates";
import { fromIso } from "@/components/booking/picker/parts";

const HOSTS = '<div class="dp-wait"><span class="dp-mo"></span><div class="dp-roll"></div></div>';
/** The last line of each reel is what stands once it has rolled. */
const stands = (el: Element) => el.querySelector(".dp-r b:last-child")?.textContent ?? "";

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  delete document.documentElement.dataset.daypick;
  history.replaceState(null, "", "/");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the dates that roll in", () => {
  it("are the picker's own first page, on every day of a leap year", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let d = new Date(2028, 0, 1, 12); d.getFullYear() < 2029; d.setDate(d.getDate() + 1)) {
      vi.setSystemTime(d);
      document.body.innerHTML = HOSTS;
      drawDates(false);
      const today = localDayKey(d);
      const weeks = monthWeeks(today.slice(0, 7), today);
      const drawn = [...document.querySelectorAll(".dp-roll .dp-seven")].map((w) => [...w.children].map(stands));
      expect(drawn, today).toEqual(weeks.map((w) => w.map((k) => (k ? String(fromIso(k).getDate()) : ""))));
      const cells = weeks.flat().filter(Boolean);
      const labels = cells.filter((k, i) => i && k.endsWith("-01")).map((k) => fromIso(k).toLocaleDateString("en-US", { month: "short" }));
      expect(
        [...document.querySelectorAll(".dp-roll u")].map((u) => u.textContent),
        today,
      ).toEqual(labels);
      expect(stands(document.querySelector(".dp-mo")!)).toBe(d.toLocaleDateString("en-US", { month: "long" }));
    }
  });

  it("are drawn once: a second call leaves them as they are", () => {
    document.body.innerHTML = HOSTS;
    drawDates(false);
    const was = document.body.innerHTML;
    drawDates(true);
    expect(document.body.innerHTML).toBe(was);
  });

  it("stand at once with motion turned down", () => {
    document.body.innerHTML = HOSTS;
    drawDates(true);
    expect(document.querySelector(".dp-r b + b")).toBeNull();
  });

  it("let the picker in after they have locked, then without a wait on the next mount", async () => {
    const onDone = vi.fn();
    const { rerender, container } = render(<RollIn done={false} onDone={onDone} />);
    expect(container.querySelectorAll(".dp-d").length).toBeGreaterThan(27);
    rerender(<RollIn done onDone={onDone} />);
    await new Promise((go) => setTimeout(go, 400));
    expect(onDone).not.toHaveBeenCalled();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1), { timeout: 2000 });
    cleanup();
    const again = vi.fn();
    render(<RollIn done onDone={again} />);
    await waitFor(() => expect(again).toHaveBeenCalledTimes(1), { timeout: 200 });
  });

  it("are for the Month picker, and `?loader` keeps the older waits", () => {
    expect(rollOn()).toBe(false);
    document.documentElement.dataset.daypick = "";
    expect(rollOn()).toBe(true);
    history.replaceState(null, "", "/?loader=split");
    expect(rollOn()).toBe(false);
  });
});
