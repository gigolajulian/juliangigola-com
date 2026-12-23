import { afterEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DayPicker, PickHead, type View } from "@/components/booking/picker/day-picker";
import { headParts, hourGrid, monthsBetween, nearest } from "@/components/booking/picker/day-grid";
import { minutesOf, type PickedTime } from "@/components/booking/picker/parts";
import { DAYPICK_HEAD, daypickOn } from "@/lib/flags/daypick";

const at = (day: string, h: number, off = "-08:00") => `${day}T${String(h).padStart(2, "0")}:00:00${off}`;
const DAYS = {
  "2026-12-24": [10, 11, 12].map((h) => at("2026-12-24", h)),
  "2026-12-26": [10, 14, 19].map((h) => at("2026-12-26", h)),
  "2026-12-27": [],
  "2027-01-02": [11, 12].map((h) => at("2027-01-02", h)),
  "2027-03-03": [10].map((h) => at("2027-03-03", h)),
};
const first: PickedTime = { date: "2026-12-24", min: 600, start: DAYS["2026-12-24"][0] };

function Live({ days = DAYS, slug = "portraits", log }: { days?: Record<string, string[]>; slug?: string; log?: (note: string) => void }) {
  const [pick, setPick] = React.useState(first);
  const [view, setView] = React.useState<View>("day");
  return (
    <>
      <h1>
        <PickHead pick={pick} />
      </h1>
      <DayPicker
        days={days}
        pick={pick}
        view={view}
        setView={setView}
        slug={slug}
        onPick={(date, min, note) => {
          setPick({ date, min, start: days[date].find((x) => minutesOf(x) === min)! });
          log?.(note);
        }}
      />
    </>
  );
}
const start = (p: Parameters<typeof Live>[0] = {}) => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T12:00:00-08:00") });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  return render(<Live {...p} />);
};
const head = () => screen.getByRole("heading", { level: 1 }).textContent;
const view = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: /^View/ }));
  fireEvent.click(screen.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }));
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("DayPicker", () => {
  it("opens on Day with the first open time picked", () => {
    start();
    expect(head()).toBe("Thu 24, 10 AM");
    expect(screen.getByRole("button", { name: "10:00 AM" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows a card for each open time, and nothing for a closed one", () => {
    start();
    const group = screen.getByRole("group", { name: "Open times, Thursday, December 24" });
    expect(
      within(group)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["10AM", "11AM", "12PM"]);
    expect(screen.queryByText(/not open/)).toBeNull();
  });

  it("carries the hour to another day, takes the nearest with a reason, then gives the hour back", () => {
    const log = vi.fn();
    start({ log });
    fireEvent.click(screen.getByRole("button", { name: "12:00 PM" }));
    fireEvent.click(screen.getByRole("button", { name: "Saturday, December 26" }));
    // 10 AM and 2 PM are both two hours off: the earlier one
    expect(head()).toBe("Sat 26, 10 AM");
    expect(log).toHaveBeenLastCalledWith("12 PM is not open this day. Nearest is 10 AM.");
    fireEvent.click(screen.getByRole("button", { name: "Saturday, January 2" }));
    expect(head()).toBe("Sat 2, 12 PM");
    expect(log).toHaveBeenLastCalledWith("");
  });

  it("keeps the pick through Week and Month, and says what each view is for", () => {
    start();
    fireEvent.click(screen.getByRole("button", { name: "11:00 AM" }));
    fireEvent.click(screen.getByRole("button", { name: /^View/ }));
    expect(screen.getByRole("menuitemradio", { name: /Compare days side by side/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitemradio", { name: /^Week/ }));
    expect(screen.getByRole("button", { name: "Thursday, December 24, 11:00 AM" }).getAttribute("aria-pressed")).toBe("true");
    view("Month");
    expect(
      within(screen.getByRole("group", { name: "Open times, Thursday, December 24" }))
        .getByRole("button", { name: "11:00 AM" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(head()).toBe("Thu 24, 11 AM");
  });

  it("closes the menu on Escape and gives the button its focus back", () => {
    start();
    const b = screen.getByRole("button", { name: /^View/ });
    fireEvent.click(b);
    expect(document.activeElement?.getAttribute("role")).toBe("menuitemradio");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(b);
  });

  it("heads the month Monday first, as the rest of the site", () => {
    const { container } = start();
    view("Month");
    expect([...container.querySelectorAll(".dp-seven.lbl span")].map((x) => x.textContent)).toEqual([
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
    ]);
  });

  it("offers the next opening from a month with none", () => {
    start();
    fireEvent.click(screen.getByRole("button", { name: "February" }));
    expect(screen.getByText("No open times in February.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next opening: Wed, Mar 3" }));
    expect(head()).toBe("Wed 3, 10 AM");
    // the button is gone: the focus is on the day it opened, not on the page
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Wednesday, March 3");
  });

  it("presses nothing when the picked time is gone", () => {
    start({ days: { ...DAYS, "2026-12-24": DAYS["2026-12-24"].slice(1) } });
    expect(document.querySelector('[data-slot][aria-pressed="true"]')).toBeNull();
    expect(document.querySelectorAll('[data-slot][tabindex="0"]')).toHaveLength(1);
  });

  it("keeps the days in the Tab order when the picked day has no time left", () => {
    start({ days: { ...DAYS, "2026-12-24": [] } });
    expect(document.querySelector('[data-day][tabindex="0"]')?.getAttribute("aria-label")).toBe("Saturday, December 26");
  });

  it("has one Tab stop among the days and one among the times", () => {
    start();
    expect(document.querySelectorAll('[data-day][tabindex="0"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-slot][tabindex="0"]')).toHaveLength(1);
    view("Week");
    expect(document.querySelectorAll('[data-slot][tabindex="0"]')).toHaveLength(1);
  });
});

describe("day-grid", () => {
  it("lists each hour once across a clock change", () => {
    // London: the same San Jose hour is 6 PM before the US change and 5 PM after it
    const days = { "2027-03-12": ["2027-03-12T18:00:00+00:00"], "2027-03-15": ["2027-03-15T17:00:00+00:00"] };
    expect(hourGrid(days, ["2027-03-12"])).toEqual([1080]);
    expect(hourGrid(days, ["2027-03-15"])).toEqual([1020]);
  });
  it("takes the earlier of two as near", () => expect(minutesOf(nearest([at("2026-12-24", 10), at("2026-12-24", 12)], 660))).toBe(600));
  it("counts months over the year's end", () =>
    expect(monthsBetween("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]));
  it("keeps minutes in the heading only when there are some", () =>
    expect(headParts({ date: "2026-12-24", min: 645, start: "" })).toEqual(["Thu 24", "10:45 AM"]));
});

describe("daypick flag", () => {
  const visit = (q: string) => {
    delete document.documentElement.dataset.daypick;
    history.replaceState(null, "", `/book/portraits${q}`);
    new Function(DAYPICK_HEAD)();
    return daypickOn();
  };
  it("is off for visitors, and on for a tab that asks", () => {
    sessionStorage.clear();
    expect(visit("")).toBe(false);
    expect(visit("?daypick=1")).toBe(true);
    expect(visit("")).toBe(true);
    expect(visit("?daypick=0")).toBe(false);
    expect(visit("")).toBe(false);
  });
});
