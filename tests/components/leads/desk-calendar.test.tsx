import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CalendarDesk, type Busy, type Ev } from "@/components/leads/calendar";
import { COLOR_CSS } from "@/components/leads/color";
import {
  blockBody,
  bounds,
  clockOf,
  draftOf,
  eventOf,
  itemsOf,
  lanes,
  monthOf,
  perDay,
  span,
  startsByDay,
  tm,
  weekOf,
  type Draft,
} from "@/components/leads/desk-calendar/model";
import { timeOptions } from "@/components/leads/desk-calendar/side";
import { cleanHours, type Hours } from "@/lib/booking/rules";
import { deskCalOn } from "@/lib/flags/deskcal";
import { lead } from "@/tests/components/leads/leads-fixtures";

const pt = (day: string, time: string) => new Date(`${day}T${time}:00-08:00`).toISOString();
const ev = (id: string, title: string, start: string, end: string, extra: Partial<Ev> = {}): Ev => ({
  id,
  title,
  start,
  end,
  allDay: false,
  block: false,
  booking: false,
  free: false,
  ...extra,
});
const timed: Draft = { from: "2026-12-24", to: "2026-12-24", s: 600, e: 690, allDay: false, note: "Edit" };

describe("the desk calendar's day maths", () => {
  it("reads every instant in Pacific, over a clock change too", () => {
    expect(clockOf(Date.parse("2026-12-23T07:30:00Z"))).toEqual({ day: "2026-12-22", min: 1410 });
    // 2026-11-01: clocks go back at 2 AM. 10 AM that day is UTC-8.
    expect(clockOf(Date.parse(eventOf("x", { ...timed, from: "2026-11-01", to: "2026-11-01" }).start))).toEqual({ day: "2026-11-01", min: 600 });
    expect(perDay(...(["2026-11-01T07:00:00Z", "2026-11-02T08:00:00Z"] as const))).toEqual([{ day: "2026-11-01", s: 0, e: 1440 }]);
  });
  it("splits what runs over midnight, and leaves out a day it only ends on", () => {
    expect(perDay(pt("2026-12-22", "22:00"), pt("2026-12-23", "01:00"))).toEqual([
      { day: "2026-12-22", s: 1320, e: 1440 },
      { day: "2026-12-23", s: 0, e: 60 },
    ]);
    expect(perDay(pt("2026-12-22", "22:00"), pt("2026-12-23", "00:00"))).toHaveLength(1);
  });
  it("starts weeks on Monday and gives a month whole weeks", () => {
    expect(weekOf("2026-12-27")[0]).toBe("2026-12-21");
    const m = monthOf("2026-12-15");
    expect([m[0], m.at(-1), m.length % 7]).toEqual(["2026-11-30", "2027-01-03", 0]);
    expect(monthOf("2027-02-10")).toHaveLength(28);
    for (let i = 0; i < 24; i++) expect(monthOf(new Date(Date.UTC(2026, i, 1)).toISOString().slice(0, 10)).length).toBeLessThanOrEqual(42);
  });
  it("says times shortly", () => {
    expect([tm(0), tm(720), tm(1035), span(600, 660), span(660, 780)]).toEqual(["12 AM", "12 PM", "5:15 PM", "10 to 11 AM", "11 AM to 1 PM"]);
  });
  it("widens the grid for anything outside it", () => {
    expect(bounds([], [null])).toEqual([480, 1320]);
    expect(bounds([{ s: 390, e: 1410 }], [])).toEqual([360, 1440]);
    expect(bounds([{ s: 0, e: 1440, allDay: true }], [[420, 1140]])).toEqual([420, 1320]);
  });
  it("puts what overlaps side by side and gives the width back after", () => {
    const at = (id: string, s: number, e: number) => ({ ...itemsOf({ events: [ev(id, id, pt("2026-12-22", "10:00"), pt("2026-12-22", "11:00"))], busy: [], extras: [] }, [])[0], s, e });
    expect(lanes([at("a", 600, 700), at("b", 630, 660), at("c", 660, 720), at("d", 720, 800)]).map((l) => [l.item.id, l.lane, l.of])).toEqual([
      ["a", 0, 2],
      ["b", 1, 2],
      ["c", 1, 2],
      ["d", 0, 1],
    ]);
  });
  it("offers a saved time that sits between two steps, so a menu never changes it", () => {
    expect(timeOptions(600, 660, 30, 615).map((o) => o.value)).toEqual(["600", "615", "630", "660"]);
  });
});

describe("what is on the calendar", () => {
  const when = pt("2026-12-24", "13:00");
  it("draws a booking once: the lead's name, the event's length and kind", () => {
    const month = { events: [ev("g1", "Brand & Campaign Call: Ana", when, pt("2026-12-24", "13:15"), { booking: true })], busy: [], extras: [] };
    const items = itemsOf(month, [lead("Ana", { when, stage: "Quoted" })]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "call", title: "Ana", s: 780, e: 795, sub: "Brand & Campaign Call" });
    expect(items[0].lead?.name).toBe("Ana");
  });
  it("never hides his block behind a booking at the same minute", () => {
    const month = { events: [ev("b", "Blocked: Setup", when, pt("2026-12-24", "14:00"), { block: true })], busy: [], extras: [] };
    expect(itemsOf(month, [lead("Ana", { when })]).map((i) => [i.kind, i.title]).sort()).toEqual([
      ["block", "Setup"],
      ["shoot", "Ana"],
    ]);
  });
  it("shows a lead's time with no event, a booking with no lead, and other calendars", () => {
    const busy: Busy[] = [{ label: "Day job", start: pt("2026-12-23", "12:00"), end: pt("2026-12-23", "21:00") }];
    const month = { events: [ev("g1", "Portraits: Bo", when, pt("2026-12-24", "14:00"), { booking: true })], busy, extras: [] };
    const items = itemsOf(month, [lead("Cy", { when: pt("2026-12-22", "15:00"), stage: "Call booked" })]);
    expect(items.map((i) => [i.title, i.kind, i.e - i.s]).sort()).toEqual([
      ["Bo", "shoot", 60],
      ["Cy", "call", 15],
      ["Day job", "other", 540],
    ]);
  });
  it("shows a shoot date set by hand, with or without a time, beside the lead's own call", () => {
    const call = pt("2026-12-22", "15:00");
    const month = { events: [ev("g1", "Studio visit", pt("2026-12-24", "13:00"), pt("2026-12-24", "14:00"))], busy: [], extras: [] };
    const items = itemsOf(month, [
      lead("Ana", { when: call, stage: "Call booked", shootOn: "2026-12-24T13:00" }),
      lead("Bo", { when: undefined, shootOn: "2026-12-26" }),
    ]);
    expect(items.map((i) => [i.title, i.kind, i.day, i.allDay || i.s, i.free]).sort()).toEqual([
      ["Ana", "call", "2026-12-22", 900, false],
      ["Ana", "shoot", "2026-12-24", 780, true],
      ["Bo", "shoot", "2026-12-26", true, true],
      ["Studio visit", "other", "2026-12-24", 780, false],
    ]);
    expect(new Set(items.map((i) => i.id)).size).toBe(4);
  });

  it("counts starts by the booking page's rule: busy hours out, what is marked free in", () => {
    const hours: Hours = { week: Array.from({ length: 7 }, () => [600, 720] as const) };
    const now = Date.parse(pt("2026-12-20", "08:00"));
    const none = { events: [], busy: [], extras: [] };
    const all = ev("x", "x", pt("2026-12-24", "00:00"), pt("2026-12-25", "00:00"), { allDay: true });
    expect(startsByDay(none, hours, ["2026-12-24"], now)).toEqual({ "2026-12-24": 3 });
    expect(startsByDay({ ...none, events: [all] }, hours, ["2026-12-24"], now)).toEqual({ "2026-12-24": 0 });
    expect(startsByDay({ ...none, events: [{ ...all, free: true }] }, hours, ["2026-12-24"], now)).toEqual({ "2026-12-24": 3 });
  });
  it("turns a block into its call and back without doubling the note", () => {
    expect(blockBody(timed)).toEqual({ block: { from: "2026-12-24", to: "2026-12-24", start: "10:00", end: "11:30", note: "Edit" } });
    expect(draftOf(eventOf("x", timed))).toEqual(timed);
    const run: Draft = { from: "2026-12-24", to: "2026-12-26", s: 0, e: 1440, allDay: true, note: "" };
    expect(blockBody(run)).toEqual({ block: { from: "2026-12-24", to: "2026-12-26" } });
    expect(draftOf(eventOf("x", run))).toEqual(run);
  });
  it("does not offer to change a block over midnight, or anything that is not a block", () => {
    const over = [pt("2026-12-22", "22:00"), pt("2026-12-23", "02:00")] as const;
    expect(draftOf(ev("x", "Blocked", ...over, { block: true }))).toBeNull();
    expect(draftOf(ev("x", "Portraits: Bo", when, pt("2026-12-24", "14:00"), { booking: true }))).toBeNull();
  });
});

// 2026-12-26: the color skin registered `--c` as a color, which threw away the calendar's column count and stacked its days.
it("sets no variable the desk's color skin has registered as a type", () => {
  const typed = [...COLOR_CSS.matchAll(/@property (--[\w-]+)/g)].map((m) => m[1]);
  expect(typed).toContain("--c");
  const dir = "components/leads/desk-calendar";
  const code = readdirSync(dir).map((f) => readFileSync(`${dir}/${f}`, "utf8")).join("\n");
  const set = new Set([...code.matchAll(/(--[\w-]+)"?\s*:/g)].map((m) => m[1]));
  expect(set).toContain("--cols");
  expect(typed.filter((v) => set.has(v))).toEqual([]);
});

describe("the page", () => {
  const NOW = Date.parse(pt("2026-12-22", "08:20"));
  type Body = { block?: { from: string; to: string; start?: string; end?: string; note?: string }; unblock?: string };
  let posts: Body[];
  let puts: Hours[];
  let events: Ev[];
  let hours: Hours | null;
  let refuse: (b: Body) => number;
  let asked: string[];
  let down: boolean;

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    posts = [];
    puts = [];
    asked = [];
    down = false;
    refuse = () => 0;
    hours = { week: [[600, 1140], null, null, [600, 1140], [600, 1140], [600, 1140], [600, 1140]], days: { "2026-12-31": [615, 840] } };
    events = [ev("old", "Blocked: Edit day", pt("2026-12-24", "15:00"), pt("2026-12-24", "18:00"), { block: true })];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        if (url.startsWith("/api/booking/hours")) {
          if (init?.method === "PUT") puts.push((hours = body));
          return hours ? Response.json({ hours }) : Response.json({ error: "Down." }, { status: 502 });
        }
        if (!body) {
          asked.push(url);
          if (down) return Response.json({ error: "Down." }, { status: 502 });
          return Response.json({ events, busy: [], extras: [] });
        }
        posts.push(body);
        const no = refuse(body);
        if (no) return Response.json({ error: no === 400 ? "Not a block." : "Could not reach the calendar." }, { status: no });
        if (body.unblock) events = events.filter((e) => e.id !== body.unblock);
        else events = [...events, ev(`g${posts.length}`, "Blocked", pt(body.block.from, body.block.start ?? "00:00"), pt(body.block.from, body.block.end ?? "23:59"), { block: true })];
        return Response.json({ ok: true, id: `g${posts.length}` });
      }),
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  const ana = lead("Ana", { when: pt("2026-12-24", "13:00"), stage: "Confirmed" });
  const show = async (tab: "bookings" | "availability" = "bookings", open = vi.fn()) => {
    const view = render(<CalendarDesk leads={[ana]} size="wide" open={open} tab={tab} setTab={() => {}} />);
    if (tab === "bookings") await waitFor(() => expect(view.container.querySelector(".dkc-cw[aria-busy=false]")).toBeTruthy());
    return { ...view, open };
  };
  const block = () => screen.getByRole("button", { name: /^Blocked: Edit day/ });
  /** Move the block a quarter hour later with the keys. */
  const nudge = () => {
    block().focus();
    for (const key of ["m", "ArrowDown", "Enter"]) fireEvent.keyDown(document.activeElement!, { key });
  };

  it("goes back to the old page on ?deskcal=0", () => {
    expect(deskCalOn()).toBe(true);
    sessionStorage.setItem("jg-deskcal", "0");
    expect(deskCalOn()).toBe(false);
    const { container } = render(<CalendarDesk leads={[]} size="wide" open={() => {}} tab="bookings" setTab={() => {}} />);
    expect(container.querySelector(".dkc")).toBeNull();
    expect(screen.getByText("Calls and sessions · Pacific")).toBeTruthy();
  });

  it("keeps Shoot day in its row", () => {
    const toShoot = vi.fn();
    render(<CalendarDesk leads={[]} size="wide" open={() => {}} tab="bookings" setTab={() => {}} toShoot={toShoot} />);
    fireEvent.click(screen.getAllByText("Shoot day")[0]); // a tab draws its label twice
    expect(toShoot).toHaveBeenCalledOnce();
  });

  it("opens a client's lead and offers no move on it", async () => {
    const { open } = await show();
    const box = screen.getAllByRole("button", { name: /^Shoot: Ana/ })[0];
    expect(box.getAttribute("aria-label")).not.toContain("moves it");
    box.focus();
    for (const key of ["m", "ArrowDown", "Enter"]) fireEvent.keyDown(box, { key });
    fireEvent.click(box);
    expect(open).toHaveBeenCalledWith(ana);
    expect(posts).toHaveLength(0);
  });

  it("opens the lead of a shoot date set by hand, which says it has no time", async () => {
    const bo = lead("Bo", { when: undefined, shootOn: "2026-12-26" });
    const open = vi.fn();
    render(<CalendarDesk leads={[bo]} size="wide" open={open} tab="bookings" setTab={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Shoot: Bo, .*date set by you, no time set$/ }));
    expect(open).toHaveBeenCalledWith(bo);
  });

  it("moves a block by making the new one before it clears the old", async () => {
    await show();
    nudge();
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts).toEqual([{ block: { from: "2026-12-24", to: "2026-12-24", start: "15:15", end: "18:15", note: "Edit day" } }, { unblock: "old" }]);
  });

  it("clears nothing when the new time could not be made", async () => {
    refuse = (b) => (b.block ? 502 : 0);
    await show();
    nudge();
    expect(await screen.findByText("Could not reach the calendar.")).toBeTruthy();
    await waitFor(() => expect(block().getAttribute("aria-label")).toContain("3 to 6 PM"));
    expect(posts.filter((p) => p.unblock)).toHaveLength(0);
  });

  it("keeps both blocks and says so when the old one does not clear", async () => {
    refuse = (b) => (b.unblock ? 502 : 0);
    await show();
    nudge();
    expect(await screen.findByText(/the old one did not clear/)).toBeTruthy();
    expect(events).toHaveLength(2);
    // Never the new one: that would leave the time open if the first answer was only lost on the way.
    expect(posts.filter((p) => p.unblock).every((p) => p.unblock === "old")).toBe(true);
    // Each is still its own block: Unblock on the old one, at 3 PM, takes that one.
    refuse = () => 0;
    fireEvent.click(await screen.findByRole("button", { name: /^Blocked: Edit day, 3 to 6 PM/ }));
    fireEvent.click(screen.getByRole("button", { name: "Unblock" }));
    await waitFor(() => expect(events.map((e) => e.id)).toEqual(["g1"]));
  });

  it("takes an old block that is already gone as cleared", async () => {
    refuse = (b) => (b.unblock ? 400 : 0);
    await show();
    nudge();
    await waitFor(() => expect(posts).toHaveLength(2));
    await act(async () => {});
    expect(screen.queryByText(/did not clear/)).toBeNull();
  });

  it("takes a failed block off the page even when the calendar cannot be read again", async () => {
    const { container } = await show();
    const drawn = () => container.querySelectorAll(".dkc-dc .dkc-k-block").length;
    refuse = () => 502;
    down = true;
    fireEvent.keyDown(screen.getByRole("button", { name: /Enter blocks it/ }), { key: "Enter" });
    expect(drawn()).toBe(2);
    expect(await screen.findByText("Couldn't load the calendar.")).toBeTruthy();
    expect(drawn()).toBe(1);
  });

  it("carries a block into another week by keys", async () => {
    events = [ev("old", "Blocked: Edit day", pt("2026-12-27", "15:00"), pt("2026-12-27", "18:00"), { block: true })];
    const { container } = await show();
    // The next week's answer does not hold the block.
    const all = events;
    events = [];
    block().focus();
    fireEvent.keyDown(document.activeElement!, { key: "m" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    await waitFor(() => expect(asked.at(-1)).toContain("from=2026-12-28"));
    await waitFor(() => expect(container.querySelector(".dkc-cw[aria-busy=false]")).toBeTruthy());
    events = all;
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[0].block).toMatchObject({ from: "2026-12-28", start: "15:00", end: "18:00", note: "Edit day" });
  });

  it("leaves a carried block alone while he types, and drops the move when something else opens", async () => {
    await show();
    block().focus();
    fireEvent.keyDown(block(), { key: "m" });
    fireEvent.keyDown(block(), { key: "ArrowLeft" });
    fireEvent.click(block());
    fireEvent.keyDown(screen.getByLabelText(/^Note/), { key: " " });
    fireEvent.keyDown(block(), { key: "Enter" });
    expect(posts).toHaveLength(0);
  });

  it("keeps a typed note when the panel is closed without leaving the field", async () => {
    await show();
    fireEvent.click(block());
    const note = screen.getByLabelText(/^Note/);
    fireEvent.change(note, { target: { value: "Dentist" } });
    fireEvent.keyDown(note, { key: "Escape" });
    await waitFor(() => expect(posts[0]?.block?.note).toBe("Dentist"));
    await waitFor(() => expect(posts).toHaveLength(2));
  });

  it("undoes a move against the block the move made", async () => {
    await show();
    nudge();
    await waitFor(() => expect(posts).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(posts).toHaveLength(4));
    expect(posts[2].block).toMatchObject({ start: "15:00", end: "18:00" });
    expect(posts[3]).toEqual({ unblock: "g1" });
  });

  it("blocks an hour from the grid's cursor and will not block a day gone by", async () => {
    await show();
    const cursor = screen.getByRole("button", { name: /Enter blocks it/ });
    fireEvent.keyDown(cursor, { key: "ArrowLeft" });
    fireEvent.keyDown(cursor, { key: "Enter" });
    expect(await screen.findByText("That day has passed.")).toBeTruthy();
    expect(posts).toHaveLength(0);
    fireEvent.keyDown(cursor, { key: "ArrowRight" });
    fireEvent.keyDown(cursor, { key: "Enter" });
    await waitFor(() => expect(posts).toEqual([{ block: { from: "2026-12-22", to: "2026-12-22", start: "10:00", end: "10:30" } }]));
  });

  it("asks for whole weeks and never more than the calendar answers", async () => {
    await show();
    expect(asked.at(-1)).toBe("/api/calendar?from=2026-12-21&to=2026-12-27");
    fireEvent.click(screen.getByRole("radio", { name: "Month" }));
    await waitFor(() => expect(asked.at(-1)).toBe("/api/calendar?from=2026-11-30&to=2027-01-03"));
  });

  it("saves only hours the lock takes, and leaves the other days as they were", async () => {
    await show("availability");
    fireEvent.click(await screen.findByRole("switch", { name: "Monday" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].week[1]).toEqual([600, 1140]);
    expect(puts[0].days).toEqual({ "2026-12-31": [615, 840] });
    expect(cleanHours(puts[0], "2026-12-22")).toEqual(puts[0]);
    fireEvent.click(within(screen.getByRole("complementary", { name: "Your hours" })).getByRole("button", { name: /Change it/ }));
    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts[1].days).toEqual({ "2026-12-31": [615, 840], "2026-12-23": null });
    expect(cleanHours(puts[1], "2026-12-22")).toEqual(puts[1]);
  });

  it("guesses at nothing when the hours cannot be read", async () => {
    hours = null;
    await show();
    expect(await screen.findByText("Couldn't load your hours.")).toBeTruthy();
    expect(screen.queryByText("Closed")).toBeNull();
    expect(screen.queryByText(/open$/)).toBeNull();
  });
});
