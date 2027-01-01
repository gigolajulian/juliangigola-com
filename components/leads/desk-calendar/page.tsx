"use client";

/* ── The desk's Calendar, day, week and month ─────────────────────
 * On since 2026-12-26, `?deskcal=0` goes back (lib/flags/deskcal.ts), from the mock Julian approved on 2026-12-22 ("The desk calendar? Yes").
 * Bookings: his leads' calls and shoots, his blocked time and what else he reads, on one grid. Availability: the weekly hours.
 * A client's booking opens its lead and never moves from here. Blocks are saved as they are made, each with Undo.
 * ─────────────────────────────────────────────────────────────── */

import "./desk-calendar.css";
import * as React from "react";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import type { Extra } from "@/components/leads/calendar";
import { HoursGrid, type Moving } from "@/components/leads/desk-calendar/grid";
import { HoursBoard } from "@/components/leads/desk-calendar/hours";
import {
  bounds,
  clamp,
  clockOf,
  dateNo,
  draftOf,
  draftWhen,
  fullDay,
  itemsOf,
  instant,
  monthDay,
  monthOf,
  monthStep,
  monthYear,
  openOn,
  plus,
  shortDay,
  shortMonth,
  span,
  startsByDay,
  tm,
  weekday,
  weekOf,
  weekTitle,
  WHOLE,
  type Draft,
  type Item,
} from "@/components/leads/desk-calendar/model";
import { MonthGrid } from "@/components/leads/desk-calendar/month";
import { Close, Info, KIND, Legend, NextGlyph, Plus, Prev, Row, spoken, whole } from "@/components/leads/desk-calendar/parts";
import { BlockPanel, Head, ReadPanel } from "@/components/leads/desk-calendar/side";
import { useCalendar, useHours } from "@/components/leads/desk-calendar/use-calendar";
import { Daylit, PageHead, SectionTabs } from "@/components/leads/page-head";
import { FailedRetry } from "@/components/leads/states";
import { skyAt } from "@/lib/leads/daylight";
import type { Hours, Window } from "@/lib/booking/rules";
import type { Size } from "@/lib/leads/lead-desk";
import type { LeadSummary } from "@/lib/leads/leads";
import { sessionJson, sessionRemove, sessionSet } from "@/lib/storage";

type View = "day" | "week" | "month";
type Said = { n: number; text: string; undo?: () => void };
const SAID_MS = 7000;
/** Where he was when he opened a lead from here, so coming back lands on it. */
export const LEFT = "jg-deskcal-left";

export function DeskCalendar({
  leads,
  size,
  open,
  tab,
  setTab,
  toShoot,
  failed,
  Reads,
}: {
  leads: LeadSummary[];
  size: Size;
  open: (l: LeadSummary) => void;
  tab: "bookings" | "availability";
  setTab: (t: "bookings" | "availability") => void;
  /** Opens the Shoot day page, the third tab of the row. */
  toShoot?: () => void;
  /** Said over the grid when the leads did not load. */
  failed?: React.ReactNode;
  /** The calendars it reads, as the page before this one lists them. */
  Reads: React.ComponentType<{ extras?: Extra[]; post: (b: unknown) => Promise<boolean>; working: boolean }>;
}) {
  const daylit = React.useContext(Daylit);
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 6e4);
    return () => clearInterval(t);
  }, []);
  const clock = clockOf(now);
  const today = clock.day;
  const [left] = React.useState(() => sessionJson<{ view: View; day: string }>(LEFT));
  const [view, setView] = React.useState<View>(left?.view ?? (size === "phone" ? "day" : "week"));
  const [day, setDay] = React.useState(left?.day ?? today);
  React.useEffect(() => sessionRemove(LEFT), []);
  const [sel, setSel] = React.useState<string | null>(null);
  // Beside the grid when wide; a sheet from the bottom otherwise, only while asked for.
  const sheet = size !== "wide";
  // An iPad on its side is wide and still a finger.
  const coarse = useMediaQuery("(pointer: coarse)");
  const touch = sheet || coarse ? "" : undefined;
  const [up, setUp] = React.useState(false);
  const [toNote, setToNote] = React.useState(false);
  const [moving, setMoving] = React.useState<Moving | null>(null);
  const root = React.useRef<HTMLDivElement>(null);

  const [said, setSaid] = React.useState<Said | null>(null);
  const count = React.useRef(0);
  const say = (text: string, undo?: () => void) => setSaid({ n: ++count.current, text, undo });
  React.useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), SAID_MS);
    return () => clearTimeout(t);
  }, [said]);

  const week = weekOf(day);
  const days = view === "month" ? monthOf(day) : week;
  const cal = useCalendar(days[0], days[days.length - 1], say);
  const his = useHours(say);
  const { month } = cal;
  const { hours } = his;
  const items = React.useMemo(() => itemsOf(month, leads), [month, leads]);
  const openAt = (d: string): Window | null | undefined => (hours ? openOn(hours, d) : undefined);
  const starts = React.useMemo(() => {
    if (!month || !cal.ready || !hours) return null;
    return startsByDay(month, hours, view === "month" ? monthOf(day) : weekOf(day), now);
  }, [month, cal.ready, hours, view, day, now]);
  const shown = view === "day" ? [day] : week;
  const range = bounds(
    items.filter((i) => shown.includes(i.day)),
    shown.map((d) => openAt(d) ?? null),
  );

  const draftBy = (id: string | null) => {
    const ev = month?.events.find((e) => e.id === id);
    return ev ? draftOf(ev) : null;
  };
  const item = items.find((i) => i.id === sel);
  const draft = draftBy(sel);
  const canMove = (i: Item) => i.kind === "block" && !i.allDay && !!draftBy(i.id);

  const typed = React.useRef<string | null>(null);
  const close = () => {
    const note = typed.current?.trim();
    typed.current = null;
    if (sel && draft && note !== undefined && note !== draft.note) change(sel, draft, { ...draft, note }, "Note saved.");
    setSel(null);
    setUp(false);
    setToNote(false);
    if (moving) {
      setMoving(null);
      setSaid(null);
    }
    // What held the focus may be gone with the panel: the block takes it back, or the page, so the keys still work.
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const back = sel && root.current?.querySelector<HTMLElement>(`[data-ev="${CSS.escape(sel)}"]`);
      (back || root.current)?.focus({ preventScroll: true });
    });
  };
  const go = (d: string, v = view) => {
    const keep = daylit && !sheet && up && !sel;
    close();
    // Details he opened stay beside the grid from week to week.
    if (keep) setUp(true);
    setDay(d);
    setView(v);
  };
  const openItem = (i: Item) => {
    if (i.lead) {
      sessionSet(LEFT, JSON.stringify({ view, day }));
      return open(i.lead);
    }
    close();
    setSel(i.id);
    setUp(true);
    setToNote(false);
  };

  /* His own time: shown at once, sent in order, each with a way back. */
  const make = (d: Draft, byKey = false, more = "") => {
    if (d.to < today) return say("That day has passed.");
    if (!month) return say("The calendar has not loaded yet.");
    const id = cal.create(d);
    setSel(id);
    setUp(true);
    setToNote(byKey);
    say(`Blocked ${draftWhen(d)}.${more}`, () => {
      cal.remove(id);
      close();
    });
  };
  function change(id: string, was: Draft, d: Draft, text = `Now ${draftWhen(d)}.`) {
    cal.replace(id, d);
    if (d.from !== was.from && !shown.includes(d.from)) setDay(d.from);
    say(text, () => {
      cal.replace(id, was);
      if (d.from !== was.from) setDay(day);
    });
  }
  const unblock = (id: string, was: Draft) => {
    typed.current = null;
    cal.remove(id);
    close();
    say(`Unblocked ${draftWhen(was)}.`, () => void cal.create(was));
  };
  const hoursOn = (d: string, s: number, e: number): Draft => ({ from: d, to: d, s, e, allDay: false, note: "" });
  const daysOff = (from: string, to: string): Draft => ({ from, to, s: 0, e: WHOLE, allDay: true, note: "" });
  const place = (i: Item, d: string, s: number, was = draftBy(i.id)) => {
    if (!was || (d === was.from && s === was.s)) return;
    if (d < today) return say("That day has passed. Left where it was.");
    change(i.id, was, { ...was, from: d, to: d, s, e: s + was.e - was.s });
  };
  /** The first free hour of the day on show, from its first start, or from now when it is today. */
  const blockTime = () => {
    const free = (d: string) => {
      const w = openAt(d);
      const [, Z] = bounds([], [w ?? null]);
      const busy = items.filter((i) => i.day === d && !i.allDay);
      let s = Math.max(w?.[0] ?? 600, d === today ? Math.ceil(clock.min / 30) * 30 : 0);
      while (s <= Z - 60 && busy.some((b) => b.s < s + 60 && b.e > s)) s += 30;
      return s <= Z - 60 ? s : null;
    };
    let d = day < today ? today : day;
    // A day with no hour left hands over to the next.
    while (free(d) === null) d = plus(d, 1);
    const s = free(d)!;
    if (view === "month" || d !== day) go(d, view === "month" ? "day" : view);
    make(hoursOn(d, s, s + 60), true);
  };
  const saveHours = (h: Hours, text: string) => {
    const was = hours!;
    his.save(h);
    say(text, () => his.save(was));
  };
  const undo = () => {
    const back = said?.undo;
    if (!back) return;
    back();
    say("Put back.");
  };

  const step = (n: 1 | -1) => go(view === "month" ? monthStep(day, n) : plus(day, view === "week" ? n * 7 : n));

  // A move by keys: the arrows carry the block, Enter drops it.
  const carry = (e: React.KeyboardEvent, m: Moving) => {
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -15], ArrowDown: [0, 15] }[e.key] ?? [0, 0];
    if (dx || dy) {
      e.preventDefault();
      const d = plus(m.day, dx);
      setMoving({ ...m, day: d, s: clamp(m.s + dy, range[0], range[1] - (m.item.e - m.item.s)) });
      if (!shown.includes(d)) setDay(d);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setMoving(null);
      place(m.item, m.day, m.s, m.was);
    } else if (e.key === "Escape") {
      setMoving(null);
      say("Left where it was.");
    }
  };
  // Turning the week takes the block's own button away with the focus: the page keeps the keys.
  React.useEffect(() => {
    if (moving && !root.current?.contains(document.activeElement)) root.current?.focus();
  }, [moving]);

  const keys = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || tab !== "bookings") return;
    const at = e.target as HTMLElement;
    // Only from the block itself, or the page once its week has turned: Enter on a button beside it is that button's.
    if (moving && (at === root.current || at.dataset.ev === moving.item.id)) return carry(e, moving);
    // The sheet and the menus own their keys, and a field is for typing.
    if (at.closest("dialog, [role=dialog], [role=listbox], [popover]") || at.matches("input, textarea, select, [role=combobox]")) {
      if (e.key === "Escape" && at.matches("input")) close();
      return;
    }
    if (e.key === "Escape") return sel || moving ? close() : undefined;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const i = items.find((x) => x.id === at.dataset.ev);
    const was = i && canMove(i) ? draftBy(i.id) : null;
    if (e.key === "m" && i && was) {
      setMoving({ item: i, was, day: i.day, s: i.s });
      return say(`Moving ${i.title}. Arrows, then Enter. Escape leaves it.`);
    }
    const run = { d: () => go(day, "day"), w: () => go(day, "week"), t: () => go(today), z: undo, n: blockTime }[e.key];
    if (!run) return;
    e.preventDefault();
    run();
  };

  const daySide = () => {
    const w = openAt(day);
    const on = items.filter((i) => i.day === day);
    const n = starts?.[day];
    const open = day < today || n === undefined ? "" : `, ${n} portrait start${n === 1 ? "" : "s"} left`;
    const full = on.some((i) => i.kind === "block" && i.allDay);
    return (
      <>
        <Head title={fullDay(day)} sub={w === undefined ? "Pacific" : w ? `Open ${span(...w)}${open}` : "Closed"} />
        <div className="dkc-list">
          {on.map((i) => (
            <Row key={i.id} item={i} open={openItem} />
          ))}
          {on.length ? null : <p>{cal.ready ? "Nothing on this day." : cal.error ? "Could not read this day." : "Reading the calendar."}</p>}
        </div>
        <div className="dkc-acts">
          {day < today || full ? null : <Button label="Block the day" variant="primary" size="sm" onClick={() => make(daysOff(day, day))} />}
          {view === "month" ? (
            <Button label="Open the day" variant="secondary" size="sm" onClick={() => go(day, "day")} />
          ) : day < today ? null : (
            <Button label="Block some hours" variant="secondary" size="sm" onClick={blockTime} />
          )}
        </div>
      </>
    );
  };
  const weekSide = () => {
    const known = itemsOf(null, leads)
      .filter((i) => i.day > today || (i.day === today && (i.allDay || i.s >= clock.min)))
      .sort((a, b) => a.day.localeCompare(b.day) || a.s - b.s)
      .slice(0, 4);
    const sum = starts && Object.values(starts).reduce((a, b) => a + b, 0);
    return (
      <>
        <Head title={sum === null ? "Portrait starts" : `${sum} portrait start${sum === 1 ? "" : "s"} open`} sub={sum === null ? "Reading the calendar" : "This week, as clients see it"} />
        <section>
          <h3>Next</h3>
          <div className="dkc-list">
            {known.map((i) => {
              // The calendar's own event knows the kind better than the stage does, when it is on show.
              return <Row key={i.id} item={items.find((x) => x.id === i.id) ?? i} when={i.allDay ? monthDay(i.day) : `${monthDay(i.day)}, ${tm(i.s)}`} open={openItem} />;
            })}
            {known.length ? null : <p>Nothing booked.</p>}
          </div>
        </section>
      </>
    );
  };
  const side =
    item && draft && sel ? (
      <BlockPanel
        key={sel}
        draft={draft}
        range={range}
        today={today}
        focusNote={toNote}
        change={(d) => change(sel, draft, d, d.note !== draft.note ? "Note saved." : undefined)}
        remove={() => unblock(sel, draft)}
        done={close}
        typing={(note) => void (typed.current = note)}
      />
    ) : item ? (
      <ReadPanel item={item} />
    ) : view === "week" ? (
      weekSide()
    ) : (
      daySide()
    );

  const toast = said ? (
    <div key={said.n} className="dkc-said" role="status">
      <span>{said.text}</span>
      {said.undo ? (
        <button type="button" onClick={undo}>
          Undo
        </button>
      ) : null}
    </div>
  ) : null;

  const title = view === "month" ? monthYear(day) : view === "day" ? fullDay(day) : weekTitle(week);
  const allDay = items.filter((i) => i.day === day && i.allDay);
  // Daylight keeps the grid bare until he asks about something on it.
  const sideOn = !daylit || !!sel || up;
  const turn = (
    <>
      <Button label="Earlier" isIconOnly icon={<Prev />} variant="secondary" onClick={() => step(-1)} />
      <Button label="Today" variant="secondary" onClick={() => go(today)} />
      <Button label="Later" isIconOnly icon={<NextGlyph />} variant="secondary" onClick={() => step(1)} />
      {size === "phone" ? (
        <Button label="Block time" isIconOnly icon={<Plus />} variant="primary" isDisabled={!month} onClick={blockTime} />
      ) : (
        <Button label="Block time" variant="primary" isDisabled={!month} onClick={blockTime} />
      )}
    </>
  );
  const kinds = (
    <div className="dkc-kinds">
      <SegmentedControl label="View" value={view} onChange={(v) => go(day, v as View)} size={size === "phone" ? "lg" : "sm"}>
        <SegmentedControlItem value="day" label="Day" />
        <SegmentedControlItem value="week" label="Week" />
        <SegmentedControlItem value="month" label="Month" />
      </SegmentedControl>
      <Button label="Details" isIconOnly icon={<Info />} variant="ghost" aria-expanded={up || !!sel} onClick={() => (up || sel ? close() : setUp(true))} />
    </div>
  );
  const bookings = (
    <>
      {daylit ? null : (
        <div className="dkc-tools">
          <h2 aria-live="polite">{title}</h2>
          <Button label="Earlier" isIconOnly icon={<Prev />} variant="ghost" onClick={() => step(-1)} />
          <Button label="Today" variant="ghost" onClick={() => go(today)} />
          <Button label="Later" isIconOnly icon={<NextGlyph />} variant="ghost" onClick={() => step(1)} />
          <SegmentedControl label="View" value={view} onChange={(v) => go(day, v as View)}>
            <SegmentedControlItem value="day" label="Day" />
            <SegmentedControlItem value="week" label="Week" />
            <SegmentedControlItem value="month" label="Month" />
          </SegmentedControl>
          {sheet && view !== "month" ? <Button label="Details" isIconOnly icon={<Info />} variant="ghost" onClick={() => (close(), setUp(true))} /> : null}
        </div>
      )}
      {failed}
      {cal.error ? <FailedRetry what="the calendar" rows={1} onRetry={cal.retry} /> : null}
      {his.error ? <FailedRetry what="your hours" rows={1} onRetry={his.retry} /> : null}
      <div className="dkc-cw" data-bare={sideOn ? undefined : ""} aria-busy={!cal.ready && !cal.error}>
        <div className="dkc-main">
          {view === "day" ? (
            <>
              <div className="dkc-strip" role="group" aria-label="Days">
                {week.map((d) => {
                  const on = items.filter((i) => i.day === d);
                  const first = on.find((i) => !i.allDay);
                  return (
                    <button
                      key={d}
                      type="button"
                      className={d === today ? "dkc-today" : undefined}
                      aria-current={d === day ? "date" : undefined}
                      aria-label={`${fullDay(d)}, ${on.length} on it`}
                      onClick={() => go(d)}
                    >
                      <span>{shortDay(d)}</span>
                      {dateNo(d)}
                      <i data-has={on.length ? "" : undefined} style={daylit && first ? { background: `rgb(${skyAt(instant(d, first.s)).join(" ")})` } : undefined} />
                    </button>
                  );
                })}
              </div>
              {allDay.length ? (
                <div className="dkc-allr">
                  {allDay.map((i) => (
                    <button key={i.id} type="button" className={`dkc-ad dkc-k-${i.kind}`} data-ev={i.id} aria-pressed={sel === i.id} aria-label={spoken(i)} onClick={() => openItem(i)}>
                      {KIND[i.kind].icon}
                      <b>{`${i.title}, ${whole(i)}`}</b>
                    </button>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
          {view === "month" ? (
            <MonthGrid
              day={day}
              today={today}
              items={items}
              openAt={openAt}
              picked={!sel}
              onPick={(d) => {
                go(d);
                setUp(true);
              }}
              onWalk={(d) => go(d)}
              onDays={(from, to) => {
                const a = from < today ? today : from;
                const kept = new Set(items.filter((i) => i.day >= a && i.day <= to && (i.kind === "shoot" || i.kind === "call")).map((i) => i.day)).size;
                const twice = new Set(items.filter((i) => i.day >= a && i.day <= to && i.kind === "block" && i.allDay).map((i) => i.day)).size;
                make(
                  daysOff(a, to),
                  false,
                  `${kept ? ` ${kept} booked day${kept > 1 ? "s stay" : " stays"} as booked.` : ""}${twice ? ` ${twice} day${twice > 1 ? "s were" : " was"} blocked already.` : ""}`,
                );
              }}
            />
          ) : (
            <HoursGrid
              key={view}
              day={day}
              days={shown}
              items={items}
              range={range}
              openAt={openAt}
              starts={starts}
              now={clock}
              sel={sel}
              moving={moving}
              strip={view === "day"}
              canMove={canMove}
              onOpen={openItem}
              onMake={(d, s, e, byKey) => make(hoursOn(d, s, e), byKey)}
              onMove={place}
              onSize={(i, e) => {
                const was = draftBy(i.id);
                if (was) change(i.id, was, { ...was, e });
              }}
              onDay={(d) => go(d, "day")}
              onTurn={step}
            />
          )}
        </div>
        {sheet || !sideOn ? null : (
          <aside className="dkc-side" aria-label="Details">
            {sel || daylit ? (
              <div className="dkc-close">
                <Button label="Close" isIconOnly icon={<Close />} variant="ghost" size="sm" onClick={close} />
              </div>
            ) : null}
            {side}
            {view === "month" || sel ? null : <Legend touch={coarse} />}
          </aside>
        )}
      </div>
      {sheet ? (
        <BottomSheet isOpen={up} onOpenChange={(o) => !o && close()} label={item ? item.title : fullDay(day)} height="hug">
          <div className="dkc dkc-sheet" data-size={size} data-touch="">
            {up ? side : null}
            {up && !sel && view !== "month" ? <Legend touch /> : null}
            {up ? toast : null}
          </div>
        </BottomSheet>
      ) : null}
    </>
  );

  const reads = <Reads extras={month?.extras} post={cal.post} working={cal.working} />;
  return (
    // The keys work only while the focus is in here, so they never take a letter from the rest of the desk.
    <div ref={root} className="dkc dkc-page" data-size={size} data-touch={touch} tabIndex={-1} onKeyDown={keys}>
      <Layout
        height="fill"
        defaultHasDividers
        header={
          <SectionTabs.Provider value={null}>
            <PageHead
              title={!daylit ? "Calendar" : tab !== "bookings" ? "Availability" : <span aria-live="polite">{view === "month" && size === "phone" ? shortMonth(day) : title}</span>}
              meta={daylit ? undefined : "Pacific time"}
              actions={daylit ? (tab === "bookings" ? turn : undefined) : tab === "bookings" ? <Button label="Block time" icon={<Plus />} variant="primary" isDisabled={!month} onClick={blockTime} /> : undefined}
              tabs={
                <div className="dkc-tabs">
                <TabList value={tab} onChange={(v) => (close(), v === "shoot" ? toShoot?.() : setTab(v as typeof tab))} hasDivider layout="hug">
                  <Tab value="bookings" label="Bookings" />
                  <Tab value="availability" label="Availability" />
                  {toShoot ? <Tab value="shoot" label="Shoot day" /> : null}
                </TabList>
                {daylit && tab === "bookings" ? kinds : null}
                </div>
              }
            />
          </SectionTabs.Provider>
        }
        content={
          <LayoutContent role="main" label={tab === "bookings" ? "Bookings" : "Availability"} padding={0} isScrollable={false} className="dkc-body">
            {tab === "bookings" ? (
              bookings
            ) : hours ? (
              <HoursBoard
                rows={daylit && size === "phone"}
                hours={hours}
                today={today}
                save={saveHours}
                reads={reads}
                booked={(i, w) =>
                  itemsOf(null, leads).filter((x) => x.day >= today && weekday(x.day) === i && (!w || x.s < w[0] || x.s > w[1])).length
                }
              />
            ) : (
              <div className="dkc-wait">
                {his.error ? <FailedRetry what="your hours" rows={1} onRetry={his.retry} /> : <p role="status">Reading your hours.</p>}
                {reads}
              </div>
            )}
          </LayoutContent>
        }
      />
      {sheet && up ? null : toast}
    </div>
  );
}
