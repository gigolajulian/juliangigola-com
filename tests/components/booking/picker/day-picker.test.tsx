import { afterEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { DayPicker, SessionHead, SessionLine, sessionLine, type Shown } from "@/components/booking/picker/day-picker";
import { monthWeeks, monthsBetween, nearest, pickLabel } from "@/components/booking/picker/day-grid";
import { fromIso, minutesOf, type PickedTime, type StepsSkin } from "@/components/booking/picker/parts";
import { usePicker, type CardCtx } from "@/components/booking/picker/use-picker";
import { BookSteps, useStepsLayout } from "@/components/booking/picker/steps";
import { forgetAllTimes } from "@/components/booking/picker/use-slots";
import { DAYPICK_HEAD, daypickOn } from "@/lib/flags/daypick";
import { SESSIONS, type SessionSlug } from "@/lib/booking/catalog";
import { DEPOSITS } from "@/tests/prices";

vi.mock("@/components/reference-picks", () => ({ ReferencePicks: () => null }));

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
  const [shown, setShown] = React.useState<Shown>({ month: "", open: false });
  return (
    <>
      <h1>{pickLabel(pick)}</h1>
      <DayPicker
        days={days}
        pick={pick}
        shown={shown}
        setShown={setShown}
        slug={slug}
        onPick={(date, min, note) => {
          setPick({ date, min, start: days[date].find((x) => minutesOf(x) === min)! });
          log?.(note);
        }}
      />
    </>
  );
}
const clockAt = (now: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
const start = (p: Parameters<typeof Live>[0] = {}) => {
  clockAt("2026-12-22T12:00:00-08:00");
  return render(<Live {...p} />);
};
const head = () => screen.getByRole("heading", { level: 1 }).textContent;
const day = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}, \\d+ open$`) });
const button = (name: string) => screen.getByRole("button", { name });
/** The days a visitor can reach: jsdom has no layout, so a folded week is read by its `inert`. */
const live = () => [...document.querySelectorAll<HTMLElement>(".dp-fold:not([inert]) .dp-d")].map((d) => d.textContent);
const timesOpen = () => !screen.getByRole("group", { name: /^Open times/ }).closest("[inert]");

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("DayPicker", () => {
  it("opens on the whole month with the first open time picked", () => {
    start();
    expect(head()).toBe("Thu, Dec 24, 10 AM");
    expect(day("Thursday, December 24").getAttribute("aria-pressed")).toBe("true");
    expect(timesOpen()).toBe(false);
  });

  it("starts at this week and runs on into the next month to five weeks, Jan over its 1", () => {
    const { container } = start();
    const all = live();
    expect(all).toHaveLength(35);
    expect(all[0]).toBe("20");
    expect(all[12]).toBe("Jan1");
    expect(all.at(-1)).toBe("23");
    expect([...container.querySelectorAll(".dp-wd span")].map((x) => x.textContent).join("")).toBe("SMTWTFS");
  });

  it("shows closed days as text, not buttons", () => {
    start();
    expect(screen.getAllByRole("button", { name: / open$/ }).map((b) => b.getAttribute("aria-label"))).toEqual([
      "Thursday, December 24, 3 open",
      "Saturday, December 26, 3 open",
      "Saturday, January 2, 2 open",
    ]);
  });

  it("folds the other weeks and opens the day's times, and only its open ones", () => {
    start();
    fireEvent.click(day("Saturday, December 26"));
    expect(live()).toEqual(["20", "21", "22", "23", "24", "25", "26"]);
    expect(timesOpen()).toBe(true);
    expect(day("Saturday, December 26").getAttribute("aria-expanded")).toBe("true");
    const group = screen.getByRole("group", { name: "Open times, Saturday, December 26" });
    expect(
      within(group)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["10AM", "2PM", "7PM"]);
    // another day in the week swaps the times
    fireEvent.click(day("Thursday, December 24"));
    expect(timesOpen()).toBe(true);
    expect(button("12 PM")).toBeTruthy();
  });

  it("brings the month back from the day again, or from the month's name", () => {
    start();
    const d = day("Thursday, December 24");
    d.focus();
    fireEvent.click(d);
    expect(live()).toHaveLength(7);
    fireEvent.click(d);
    expect(live()).toHaveLength(35);
    expect(timesOpen()).toBe(false);
    expect(document.activeElement).toBe(d);
    fireEvent.click(d);
    fireEvent.click(button("December, show the whole month"));
    expect(live()).toHaveLength(35);
    expect(button("December").getAttribute("aria-disabled")).toBe("true");
    expect(head()).toBe("Thu, Dec 24, 10 AM");
  });

  it("carries the hour to another day, takes the nearest with a reason, then gives the hour back", () => {
    const log = vi.fn();
    start({ log });
    fireEvent.click(day("Thursday, December 24"));
    fireEvent.click(button("12 PM"));
    fireEvent.click(day("Saturday, December 26"));
    // 10 AM and 2 PM are both two hours off: the earlier one
    expect(head()).toBe("Sat, Dec 26, 10 AM");
    expect(log).toHaveBeenLastCalledWith("12 PM is not open this day. Nearest is 10 AM.");
    fireEvent.click(button("December, show the whole month"));
    fireEvent.click(day("Saturday, January 2"));
    expect(head()).toBe("Sat, Jan 2, 12 PM");
    expect(log).toHaveBeenLastCalledWith("");
  });

  it("moves a run-on day into its own month: the week stays, the month opens whole, and paging goes on from it", () => {
    start({ days: { ...DAYS, "2027-01-08": [at("2027-01-08", 10)], "2027-01-28": [at("2027-01-28", 10)] } });
    const d = day("Friday, January 8");
    d.focus();
    fireEvent.click(d);
    // the same button, in the same week, under January
    expect(day("Friday, January 8")).toBe(d);
    expect(document.activeElement).toBe(d);
    expect(live()).toEqual(["3", "4", "5", "6", "7", "8", "9"]);
    fireEvent.click(button("January, show the whole month"));
    expect(live()).toEqual(Array.from({ length: 31 }, (_, i) => String(i + 1)));
    // the days past the first page's end are in reach
    fireEvent.click(day("Thursday, January 28"));
    expect(head()).toBe("Thu, Jan 28, 10 AM");
    fireEvent.click(day("Thursday, January 28"));
    expect(button("January")).toBeTruthy();
    fireEvent.click(button("Later month"));
    expect(button("February")).toBeTruthy();
    fireEvent.click(button("Earlier month"));
    fireEvent.click(button("Earlier month"));
    expect(button("December")).toBeTruthy();
  });

  it("goes from a run-on day back to December in the week they share, and to its soonest day", () => {
    start({ days: { ...DAYS, "2026-12-31": [at("2026-12-31", 10)] } });
    fireEvent.click(day("Saturday, January 2"));
    expect(live()).toEqual(["27", "28", "29", "30", "31", "Jan1", "2"]);
    expect(button("January, show the whole month")).toBeTruthy();
    fireEvent.click(day("Thursday, December 31"));
    expect(head()).toBe("Thu, Dec 31, 10 AM");
    fireEvent.click(button("December, show the whole month"));
    expect(live()).toHaveLength(35);
    fireEvent.click(day("Saturday, January 2"));
    fireEvent.click(button("Earlier month"));
    fireEvent.click(day("Thursday, December 24"));
    expect(head()).toBe("Thu, Dec 24, 10 AM");
    expect(live()[0]).toBe("20");
  });

  it("pages whole months, keeps the pick, folds the times shut and stops at both ends", () => {
    start();
    expect(button("Earlier month").getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(day("Thursday, December 24"));
    fireEvent.click(button("Later month"));
    expect(button("January")).toBeTruthy();
    expect(live()).toHaveLength(31);
    expect(timesOpen()).toBe(false);
    expect(head()).toBe("Thu, Dec 24, 10 AM");
    for (let i = 0; i < 9; i++) fireEvent.click(button("Later month"));
    expect(button("Later month").getAttribute("aria-disabled")).toBe("true");
    expect(button("April")).toBeTruthy();
  });

  it("offers the next opening from a month with none", () => {
    start();
    fireEvent.click(button("Later month"));
    fireEvent.click(button("Later month"));
    expect(screen.getByText("No open times in February.")).toBeTruthy();
    expect(screen.getByText("Tell me when a date opens")).toBeTruthy();
    fireEvent.click(button("Next opening: Wed, Mar 3"));
    expect(head()).toBe("Wed, Mar 3, 10 AM");
    // the button is gone: the focus is on the day it opened, not on the page
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Wednesday, March 3, 1 open");
  });

  it("offers no waitlist for a call", () => {
    start({ slug: "consultation" });
    fireEvent.click(button("Later month"));
    fireEvent.click(button("Later month"));
    expect(screen.getByText("No open times in February.")).toBeTruthy();
    expect(screen.queryByText("Tell me when a date opens")).toBeNull();
  });

  it("presses nothing when the picked time is gone", () => {
    start({ days: { ...DAYS, "2026-12-24": DAYS["2026-12-24"].slice(1) } });
    expect(document.querySelector('[data-slot][aria-pressed="true"]')).toBeNull();
    expect(document.querySelectorAll('[data-slot][tabindex="0"]')).toHaveLength(1);
  });

  it("keeps the days in the Tab order when the picked day has no time left", () => {
    start({ days: { ...DAYS, "2026-12-24": [] } });
    expect(document.querySelector('[data-day][tabindex="0"]')?.getAttribute("aria-label")).toBe("Saturday, December 26, 3 open");
  });

  it("has one Tab stop among the days and one among the times, and the arrows skip folded weeks", () => {
    start();
    const d = day("Thursday, December 24");
    fireEvent.click(d);
    expect(document.querySelectorAll('[data-day][tabindex="0"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-slot][tabindex="0"]')).toHaveLength(1);
    d.focus();
    fireEvent.keyDown(d, { key: "End" });
    expect(document.activeElement).toBe(day("Saturday, December 26"));
    fireEvent.click(d);
    d.focus();
    fireEvent.keyDown(d, { key: "End" });
    expect(document.activeElement).toBe(day("Saturday, January 2"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(day("Saturday, December 26"));
  });
});

describe("the flagged Time step", () => {
  const shellSkin: StepsSkin = {
    name: "Portraits",
    from: 650,
    includes: ["One hour, studio or location", "Two looks", "20 retouched photos", "Crops for web and print"],
    turnaround: "1 week",
    shell: ({ head, body, bar }) => (
      <section>
        <h1>{head}</h1>
        {body}
        <footer>{bar}</footer>
      </section>
    ),
  };
  /* The same wiring as TimePicker, without its cover. */
  function Step() {
    const c = usePicker({ path: "juliangigola/portraits", title: "Pick a time", fallback: null, skin: shellSkin });
    const l = useStepsLayout(c);
    if (!c.days || !c.pick) return null;
    const ctx: CardCtx = { ...c, pick: c.pick, days: c.days, t: "", ap: "", until: "", date: fromIso(c.pick.date), sum: "" };
    return <BookSteps c={{ ...ctx, skin: shellSkin }} l={l} />;
  }
  const step = async (zone: string) => {
    clockAt("2026-12-22T12:00:00-08:00");
    forgetAllTimes();
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PK", "pk_test_x");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ title: "Portraits", length: 60, where: true, slots: DAYS })),
    );
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ timeZone: zone } as never);
    document.documentElement.dataset.daypick = "";
    render(<Step />);
    await waitFor(() => button("Continue Thu, Dec 24, 10 AM"));
  };
  afterEach(() => {
    delete document.documentElement.dataset.daypick;
    history.replaceState(null, "");
  });

  it("heads the step with the session, and Continue says the pick and goes on with it", async () => {
    await step("America/Los_Angeles");
    expect(head()).toBe(`Portraits $650 $${DEPOSITS.portraits} deposit`);
    expect(
      screen.getByText(
        "One hour, two looks. 20 retouched photos included. You can add more from your gallery for $25 each. Ready in 1 week.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("status").className).toBe("sr-only");
    fireEvent.click(day("Saturday, December 26"));
    fireEvent.click(button("2 PM"));
    fireEvent.click(button("Continue Sat, Dec 26, 2 PM"));
    expect(head()).toBe("Your details");
    expect(screen.getByText(/2:00 PM PST/)).toBeTruthy();
    // Back finds the day as it was left
    fireEvent.click(button("Back"));
    await waitFor(() => button("Continue Sat, Dec 26, 2 PM"));
    expect(timesOpen()).toBe(true);
  });

  it("says a time in the visitor's own clock too when it reads otherwise", async () => {
    await step("America/New_York");
    expect(screen.getByRole("status").textContent).toBe("10 AM to 11 AM PST, 1 PM your time.");
    expect(screen.getByRole("status").className).toBe("dp-sum");
  });
});

describe("the heading's words", () => {
  const skin = (p: Partial<StepsSkin>): StepsSkin => ({ name: "X", from: null, shell: () => null, ...p });
  const price = (slug: string, p: Partial<StepsSkin> = {}, full?: { price: number; place: string }) =>
    render(<SessionHead skin={skin(p)} slug={slug} full={full} />).container.querySelector("small")?.textContent;
  it("gives a price, a deposit where the price is quoted, a mini's full price, or a free call", () => {
    expect(price("portraits", { from: 650 })).toBe(`$650 $${DEPOSITS.portraits} deposit`);
    expect(price("model-test")).toBe(`$${DEPOSITS["model-test"]} deposit`);
    expect(price("some-mini", { from: 150 }, { price: 150, place: "Studio in San Jose." })).toBe("$150");
    expect(price("consultation")).toBe("Free call");
  });
  it("keeps a mini's place, and a call to one line", () => {
    expect(sessionLine(skin({}), 20, "some-mini", { price: 150, place: "Studio in San Jose." })).toBe("20 minutes. Studio in San Jose.");
    expect(sessionLine(skin({ includes: ["Phone or video", "Dates and references"] }), 15, "consultation")).toBe(
      "15 minutes, phone or video.",
    );
  });
});

describe("the photos on the session's line", () => {
  const line = (slug: SessionSlug, length: number) => {
    const { name, from, includes, turnaround } = SESSIONS[slug];
    return sessionLine({ name, from, includes, turnaround } as never, length, slug === "studio-digitals" ? "digitals" : slug);
  };
  it("says the count once and what one more costs, where there is a count of retouched photos", () => {
    const more = "You can add more from your gallery for $25 each.";
    expect(line("portraits", 90)).toBe(`90 minutes, two looks. 15 retouched photos included. ${more} Ready in 1 week.`);
    expect(line("headshots", 45)).toBe(`45 minutes, studio lighting. 3 retouched photos included. ${more} Ready in 3 business days.`);
    expect(line("model-test", 60)).toBe(`One hour, one styled look. 5 retouched photos included. ${more} Ready in 1 week.`);
    expect(line("graduation", 90)).not.toContain("$");
    expect(line("studio-digitals", 45)).not.toContain("$");
  });
  it("beside the photos, each part has a line of its own", () => {
    const { name, from, includes, turnaround } = SESSIONS.portraits;
    const skin = { name, from, includes, turnaround, wall: true } as never;
    const { container } = render(<SessionLine skin={skin} length={90} slug="portraits" />);
    expect([...container.querySelectorAll("span")].map((x) => x.textContent!.replace(/\u00a0/g, " "))).toEqual([
      "90 minutes, two looks.",
      "15 retouched photos included. You can add more from your gallery for $25 each.",
      "Ready in 1 week.",
    ]);
  });
});

describe("day-grid", () => {
  it("shows a later month whole, blanks round it, and never runs it on", () => {
    const jan = monthWeeks("2027-01", "2026-12-22");
    expect(jan).toHaveLength(6);
    expect(jan[0]).toEqual(["", "", "", "", "", "2027-01-01", "2027-01-02"]);
    expect(jan[5]).toEqual(["2027-01-31", "", "", "", "", "", ""]);
  });
  it("keeps this month's own weeks when five or more are left", () => {
    // August 2026 starts on a Saturday: six weeks
    expect(monthWeeks("2026-08", "2026-08-01")).toHaveLength(6);
    expect(monthWeeks("2026-08", "2026-08-31")[0][0]).toBe("2026-08-30");
    expect(monthWeeks("2026-08", "2026-08-31")).toHaveLength(5);
  });
  it("takes the earlier of two as near", () => expect(minutesOf(nearest([at("2026-12-24", 10), at("2026-12-24", 12)], 660))).toBe(600));
  it("counts months over the year's end", () =>
    expect(monthsBetween("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]));
  it("keeps minutes in the pick only when there are some", () =>
    expect(pickLabel({ date: "2026-12-24", min: 645, start: "" })).toBe("Thu, Dec 24, 10:45 AM"));
});

describe("daypick flag", () => {
  const visit = (q: string) => {
    delete document.documentElement.dataset.daypick;
    history.replaceState(null, "", `/book/portraits${q}`);
    new Function(DAYPICK_HEAD)();
    return daypickOn();
  };
  it("is on for visitors, and off for a tab that asks", () => {
    sessionStorage.clear();
    expect(visit("")).toBe(true);
    expect(visit("?daypick=0")).toBe(false);
    expect(visit("")).toBe(false);
    expect(visit("?daypick=1")).toBe(true);
    expect(visit("")).toBe(true);
  });
});
