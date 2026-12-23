"use client";

import * as React from "react";
import { Icon } from "@/components/site/icon";
import { rove } from "@/components/booking/flow";
import { Waitlist, waitsFor } from "@/components/booking/waitlist";
import { WEEKDAYS, localDayKey, monthCells } from "@/components/booking/picker/dates";
import { AHEAD, clock, fromIso, minutesOf, type PickedTime } from "@/components/booking/picker/parts";
import { headParts, hourGrid, hourLabel, longDay, monthsBetween, nearest, shortWeekday } from "@/components/booking/picker/day-grid";
import { partOf, PARTS, skyColors } from "@/lib/booking/sky";
import { clockLabel } from "@/lib/booking/clock";
import { DAY_MS } from "@/lib/time-zone";
import { noSubscribe } from "@/lib/utils";

/* ── the time picker, by day, week or month ───────────────────────
 * Julian, 2026-12-23: "Build all three". Day is the one it opens on: every open day on one strip, every hour in a fixed
 * place. The other two sit behind one small button. The time picked carries through all of them, and another day keeps
 * the hour, or takes the nearest and says so. On with ?daypick=1 (lib/flags/daypick.ts).
 * It only shows and picks: the times, the pick and the booking stay `use-picker.tsx`'s.
 * ─────────────────────────────────────────────────────────────── */

export type View = "day" | "week" | "month";
const VIEWS: [View, string, string][] = [
  ["day", "Day", "One day, every hour"],
  ["week", "Week", "Compare days side by side"],
  ["month", "Month", "Plan further ahead"],
];

/** The first of the page of `cols` days that holds day `i`. */
const pageOf = (i: number, cols: number) => Math.floor(Math.max(0, i) / cols) * cols;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const tone = (start: string) => {
  const { dark, light } = skyColors(Date.parse(start));
  return { "--tc": dark, "--tcl": light } as React.CSSProperties;
};
const monthName = (ym: string, month: "short" | "long") => fromIso(`${ym}-01`).toLocaleDateString("en-US", { month });

/** The Time step's heading: the time picked, its changed half rising in. */
export function PickHead({ pick }: { pick: PickedTime }) {
  const [day, hour] = headParts(pick);
  return (
    <span className="dp-h">
      <span className="dp-roll">
        <span key={day}>
          {day}
          <i>,</i>
        </span>
      </span>{" "}
      <span className="dp-roll">
        <span key={hour}>{hour}</span>
      </span>
    </span>
  );
}

/** Arrow keys by where the buttons sit on screen, for groups whose rows are not all as long; `rove` does the rest. */
function roveNear(e: React.KeyboardEvent<HTMLElement>, sel: string) {
  const dir = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (!dir) return rove(e, sel);
  const mid = (b: Element) => {
    const r = b.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  const [x, y] = mid(e.target as Element);
  const cost = (b: Element) => Math.abs(mid(b)[1] - y) + Math.abs(mid(b)[0] - x) * 4;
  const next = [...e.currentTarget.querySelectorAll<HTMLButtonElement>(sel)]
    .filter((b) => (mid(b)[1] - y) * dir > 8)
    .sort((a, b) => cost(a) - cost(b))[0];
  e.preventDefault();
  next?.focus();
}

/* The solid tile slides to a time in the same row; to another row it only appears there. */
function useGlide(box: React.RefObject<HTMLElement | null>, view: View, start: string) {
  const was = React.useRef<{ view: View; x: number; y: number } | null>(null);
  React.useLayoutEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[data-slot][aria-pressed="true"]');
    if (!box.current || !el) return void (was.current = null);
    const a = box.current.getBoundingClientRect(),
      r = el.getBoundingClientRect();
    const now = { view, x: r.left - a.left, y: r.top - a.top },
      from = was.current;
    was.current = now;
    if (!from || from.view !== view || Math.abs(from.y - now.y) > 2 || from.x === now.x || !el.animate || calm()) return;
    el.animate([{ transform: `translateX(${from.x - now.x}px)` }, { transform: "none" }], {
      duration: 200,
      easing: "cubic-bezier(0.23, 1, 0.32, 1)",
      pseudoElement: "::after",
    });
  }, [box, view, start]);
}

export function DayPicker({
  days,
  pick,
  view,
  setView,
  onPick,
  slug,
  full = false,
  away = false,
}: {
  days: Record<string, string[]>;
  pick: PickedTime;
  /** Held by the step, so Back from the details finds the view it left. */
  view: View;
  setView: (v: View) => void;
  /** A time picked, and why it is not the hour asked for when the day does not have it. */
  onPick: (date: string, min: number, note: string) => void;
  slug: string;
  /** A mini session: no waitlist (the route refuses it). */
  full?: boolean;
  /** The times list on another clock than San Jose's, where the light is: no sky colors. */
  away?: boolean;
}) {
  const open = React.useMemo(
    () =>
      Object.keys(days)
        .filter((k) => days[k].length)
        .sort(),
    [days],
  );
  /** The month on show with nothing open in it. */
  const [gap, setGap] = React.useState("");
  const [mon, setMon] = React.useState(pick.date.slice(0, 7));
  /** The week's first day, as its place among the open days. */
  const [at, setAt] = React.useState(() => pageOf(open.indexOf(pick.date), 5));
  /** The hour asked for, kept while days without it are looked at. */
  const want = React.useRef(pick.min);
  const box = React.useRef<HTMLDivElement>(null);
  const strip = React.useRef<HTMLDivElement>(null);
  const [cols, setCols] = React.useState(5);
  // a week that gains or loses columns (a tablet turned) keeps the picked day on show if it was
  const [was, setWas] = React.useState(cols);
  if (was !== cols) {
    setWas(cols);
    const i = open.indexOf(pick.date);
    setAt(pageOf(i >= at && i < at + was ? i : at, cols));
  }
  /** The button just used leaves the page: the focus goes to the picked day, or the week's times. */
  const refocus = React.useRef(false);
  React.useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    box.current?.querySelector<HTMLElement>('[data-day][aria-pressed="true"],[data-slot][tabindex="0"]')?.focus({ preventScroll: true });
  });
  React.useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setCols(e.contentRect.width >= 560 ? 7 : 5));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useGlide(box, view, pick.start);

  const waits = !full && waitsFor(slug);
  const [now] = React.useState(() => new Date());
  const months = React.useMemo(() => {
    const last = localDayKey(new Date(+now + AHEAD * DAY_MS));
    return monthsBetween(localDayKey(now).slice(0, 7), (waits ? last : (open.at(-1) ?? last)).slice(0, 7));
  }, [now, open, waits]);
  /** The picked start, or "" when it is no longer open. */
  const on = days[pick.date]?.some((x) => minutesOf(x) === pick.min) ? pick.start : "";
  const page = open.slice(at, at + cols);
  const month = gap || (view === "month" ? mon : view === "week" ? page[0]?.slice(0, 7) : pick.date.slice(0, 7));

  const time = (date: string, min: number) => {
    want.current = min;
    onPick(date, min, "");
  };
  const toDay = (date: string) => {
    const min = minutesOf(nearest(days[date], want.current));
    onPick(date, min, min === want.current ? "" : `${hourLabel(want.current)} is not open this day. Nearest is ${hourLabel(min)}.`);
  };
  const scrollTo = (date: string, behavior: ScrollBehavior = "auto") => {
    const st = strip.current,
      b = st?.querySelector<HTMLElement>(`[data-day="${date}"]`);
    if (st && b) st.scrollTo?.({ left: b.offsetLeft, behavior });
  };
  const jump = (ym: string) => {
    const i = open.findIndex((k) => k.startsWith(ym));
    setGap(i < 0 ? ym : "");
    setMon(ym);
    if (i < 0) return;
    if (view === "week") return setAt(i);
    toDay(open[i]);
    scrollTo(open[i]);
  };
  const turn = (dir: number) => {
    if (!canTurn(dir)) return;
    const st = strip.current;
    if (view === "day" && st) return st.scrollBy({ left: dir * st.clientWidth * 0.84 });
    if (view === "week" && !gap) return setAt(Math.max(0, at + dir * cols));
    jump(months[months.indexOf(month) + dir]);
  };
  const [ends, setEnds] = React.useState([true, false]);
  const canTurn = (dir: number) => {
    if (gap || view === "month") return !!months[months.indexOf(month) + dir];
    if (view === "week") return dir < 0 ? at > 0 : at + cols < open.length;
    return !ends[dir < 0 ? 0 : 1];
  };
  const swap = (v: View) => {
    setView(v);
    setGap("");
    setMon(pick.date.slice(0, 7));
    setAt(pageOf(open.indexOf(pick.date), cols));
  };

  /* A sideways swipe turns the week's page; the tap it ends in picks nothing. */
  const swipe = React.useRef<{ x: number; y: number; done?: boolean } | null>(null);
  const next = gap ? (open.find((k) => k > gap) ?? open[0]) : "";

  return (
    <div ref={box} className="dp" data-view={view}>
      <div className="dp-top">
        <div className="dp-mo" role="group" aria-label="Months">
          {months.map((m) => (
            <button key={m} type="button" aria-label={monthName(m, "long")} aria-pressed={m === month} onClick={() => jump(m)}>
              {monthName(m, "short")}
            </button>
          ))}
        </div>
        <div className="dp-arr">
          <button type="button" aria-label="Earlier" aria-disabled={!canTurn(-1)} onClick={() => turn(-1)}>
            <Icon name="left" />
          </button>
          <button type="button" aria-label="Later" aria-disabled={!canTurn(1)} onClick={() => turn(1)}>
            <Icon name="right" />
          </button>
        </div>
        <ViewMenu view={view} pick={swap} />
      </div>
      {gap ? (
        <div className="dp-gap">
          <p className="wl-none">No open times in {monthName(gap, "long")}.</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              refocus.current = true;
              jump(next.slice(0, 7));
            }}
          >
            Next opening: {shortWeekday(next)}, {monthName(next.slice(0, 7), "short")} {fromIso(next).getDate()}
          </button>
          {waits ? <Waitlist key={gap} slug={slug} month={gap} call /> : null}
        </div>
      ) : view === "day" ? (
        <>
          <Strip ref={strip} open={open} picked={pick.date} toDay={toDay} setEnds={setEnds} find={() => scrollTo(pick.date)} />
          <Hours days={days} date={pick.date} on={on} time={time} away={away} />
        </>
      ) : view === "week" ? (
        <div
          className="dp-wk"
          role="group"
          aria-label={page.length ? `Open times, ${longDay(page[0])} to ${longDay(page.at(-1)!)}` : "Open times"}
          style={{ "--c": cols } as React.CSSProperties}
          onKeyDown={(e) => roveNear(e, "[data-slot]")}
          onPointerDown={(e) => (swipe.current = e.pointerType === "mouse" ? null : { x: e.clientX, y: e.clientY })}
          onPointerUp={(e) => {
            const s = swipe.current;
            if (!s) return;
            const dx = e.clientX - s.x;
            if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(e.clientY - s.y) * 2) return;
            s.done = true;
            turn(dx < 0 ? 1 : -1);
          }}
          onClickCapture={(e) => {
            if (swipe.current?.done) e.stopPropagation();
            swipe.current = null;
          }}
        >
          <WeekCells days={days} page={page} on={on} time={time} away={away} cols={cols} />
        </div>
      ) : (
        <MonthGrid key={mon} days={days} month={mon} pick={pick} on={on} time={time} toDay={toDay} away={away} />
      )}
    </div>
  );
}

/** The one view button and its menu: each view with its picture and what it is for. */
function ViewMenu({ view, pick }: { view: View; pick: (v: View) => void }) {
  const [open, setOpen] = React.useState(false);
  const root = React.useRef<HTMLDivElement>(null);
  const button = React.useRef<HTMLButtonElement>(null);
  const id = React.useId();
  React.useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const name = VIEWS.find(([v]) => v === view)![1];
  return (
    <div ref={root} className="dp-view">
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`View: ${name}`}
        onClick={() => setOpen(!open)}
      >
        <Icon name={view} size={20} />
        {name}
        <Icon name="down" />
      </button>
      {open ? (
        <div
          id={id}
          role="menu"
          aria-label="View"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              close();
            } else if (e.key === "Tab") close();
            else rove(e, "button", 1);
          }}
        >
          {VIEWS.map(([v, n, what]) => (
            <button
              key={v}
              type="button"
              role="menuitemradio"
              aria-checked={v === view}
              tabIndex={-1}
              onClick={() => {
                pick(v);
                close();
              }}
            >
              <Icon name={v} size={24} />
              <b>{n}</b>
              <span>{what}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Every open day in one row that scrolls. */
function Strip({
  ref,
  open,
  picked,
  toDay,
  setEnds,
  find,
}: {
  ref: React.RefObject<HTMLDivElement | null>;
  open: string[];
  picked: string;
  toDay: (date: string) => void;
  setEnds: (v: [boolean, boolean]) => void;
  find: () => void;
}) {
  /** The picked day is scrolled out of the row. */
  const [lost, setLost] = React.useState(false);
  const read = React.useCallback(() => {
    const st = ref.current,
      b = st?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!st) return;
    const x = st.scrollLeft,
      w = st.clientWidth;
    setLost(!!b && (b.offsetLeft + b.offsetWidth <= x + 8 || b.offsetLeft >= x + w - 8));
    setEnds([x < 4, x + w > st.scrollWidth - 4]);
  }, [ref, setEnds]);
  // opens on the picked day; later moves are the visitor's own
  React.useLayoutEffect(() => {
    const b = ref.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (b && b.offsetLeft + b.offsetWidth > ref.current!.clientWidth) ref.current!.scrollTo?.({ left: b.offsetLeft, behavior: "instant" });
  }, [ref]);
  React.useLayoutEffect(read, [read, picked, open]);
  // the picked day leaves the strip when its last time is taken: the first one is the Tab stop then
  const stop = open.includes(picked) ? picked : open[0];
  return (
    <div className="dp-days">
      <div ref={ref} className="dp-strip" role="group" aria-label="Open days" onScroll={read} onKeyDown={(e) => rove(e, "[data-day]")}>
        {open.map((k, i) => (
          <React.Fragment key={k}>
            {i && k.slice(0, 7) !== open[i - 1].slice(0, 7) ? (
              <span className="dp-mn lbl" aria-hidden="true">
                {monthName(k.slice(0, 7), "short")}
              </span>
            ) : null}
            <button
              type="button"
              data-day={k}
              aria-pressed={k === picked}
              aria-label={longDay(k)}
              tabIndex={k === stop ? 0 : -1}
              onClick={() => toDay(k)}
            >
              <span className="lbl">{shortWeekday(k)}</span>
              <b>{fromIso(k).getDate()}</b>
            </button>
          </React.Fragment>
        ))}
      </div>
      {lost ? (
        <button
          type="button"
          className="dp-find lbl"
          onClick={() => {
            find();
            ref.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
          }}
        >
          Back to {shortWeekday(picked)} {fromIso(picked).getDate()}
        </button>
      ) : null}
    </div>
  );
}

type Cells = { days: Record<string, string[]>; on: string; time: (date: string, min: number) => void; away: boolean };

/** One open time. `stop`: the group's one Tab stop. */
function Slot({
  date,
  x,
  on,
  stop,
  time,
  away,
  label,
  children,
}: { date: string; x: string; stop: boolean; label: string; children: React.ReactNode } & Omit<Cells, "days">) {
  return (
    <button
      type="button"
      className="dp-t"
      data-slot=""
      aria-pressed={x === on}
      aria-label={label}
      tabIndex={stop ? 0 : -1}
      style={away ? undefined : tone(x)}
      onClick={() => time(date, minutesOf(x))}
    >
      {children}
    </button>
  );
}

/** A day's hours under Morning, Afternoon, Evening, each in its own place on every day. */
function Hours({ days, date, on, time, away }: Cells & { date: string }) {
  const grid = React.useMemo(() => hourGrid(days, [date]), [days, date]);
  const list = days[date] ?? [];
  const stop = on || list[0];
  /* Press and slide across the hours: the pick follows. A tap is the button's own. */
  const slide = React.useRef<{ x: number; on: boolean } | null>(null);
  const end = () => (slide.current = null);
  return (
    <div
      className="dp-hours"
      role="group"
      aria-label={`Open times, ${longDay(date)}`}
      onKeyDown={(e) => roveNear(e, "[data-slot]")}
      onPointerDown={(e) => (slide.current = { x: e.clientX, on: false })}
      onPointerMove={(e) => {
        const s = slide.current;
        if (!s || !e.buttons) return;
        if (!s.on && Math.abs(e.clientX - s.x) > 10) {
          s.on = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        const min = s.on
          ? document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(".dp-hours [data-min]")?.dataset.min
          : undefined;
        if (min && (!on || +min !== minutesOf(on))) time(date, +min);
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {PARTS.map((p, k) => {
        const mins = grid.filter((m) => partOf(m) === k);
        return mins.length ? (
          <div key={p.name} className="dp-part" role="group" aria-label={p.name}>
            <p className="lbl mute" aria-hidden="true">
              {p.name}
            </p>
            <div>
              {mins.map((m) => {
                const x = list.find((s) => minutesOf(s) === m);
                return x ? (
                  <span key={m} data-min={m}>
                    <Slot date={date} x={x} on={on} stop={x === stop} time={time} away={away} label={clockLabel(m)}>
                      {clock(m)[0]}
                    </Slot>
                  </span>
                ) : (
                  <span key={m} className="dp-t no">
                    <s aria-hidden="true">{clock(m)[0]}</s>
                    <span className="sr-only">{clockLabel(m)}, not open</span>
                  </span>
                );
              })}
            </div>
          </div>
        ) : null;
      })}
    </div>
  );
}

/** The next open days side by side, the hours down the side. */
function WeekCells({ days, page, on, time, away, cols }: Cells & { page: string[]; cols: number }) {
  const grid = React.useMemo(() => hourGrid(days, page), [days, page]);
  const flat = page.flatMap((k) => days[k]);
  const stop = flat.includes(on) ? on : grid.map((m) => flat.find((x) => minutesOf(x) === m)).find(Boolean);
  const half = grid.some((m) => m % 60 === 30) && grid.length > 12;
  const blank = Array.from({ length: cols - page.length }, (_, i) => <span key={`b${i}`} />);
  return (
    <>
      <div className="dp-row dp-heads" aria-hidden="true">
        <span />
        {page.map((k) => (
          <span key={k} className={days[k].includes(on) ? "on" : undefined}>
            <span className="lbl mute">{shortWeekday(k)}</span>
            <b>{fromIso(k).getDate()}</b>
          </span>
        ))}
        {blank}
      </div>
      {grid.map((m) => (
        <div key={m} className={grid.length > 11 ? "dp-row low" : "dp-row"}>
          <span className="dp-ax mute" aria-hidden="true">
            {half && m % 60 ? "" : hourLabel(m)}
          </span>
          {page.map((k) => {
            const x = days[k].find((s) => minutesOf(s) === m);
            return x ? (
              <Slot key={k} date={k} x={x} on={on} stop={x === stop} time={time} away={away} label={`${longDay(k)}, ${clockLabel(m)}`}>
                {clock(m)[0]}
              </Slot>
            ) : (
              <span key={k} />
            );
          })}
          {blank}
        </div>
      ))}
    </>
  );
}

/** The month, the picked day's times opening under its own week. */
function MonthGrid({
  days,
  month,
  pick,
  on,
  time,
  toDay,
  away,
}: Cells & { month: string; pick: PickedTime; toDay: (date: string) => void }) {
  const today = React.useSyncExternalStore(
    noSubscribe,
    () => localDayKey(new Date()),
    () => "",
  );
  const cells = monthCells(fromIso(`${month}-01`)).map((d) => (d ? localDayKey(d) : ""));
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) => cells.slice(i * 7, i * 7 + 7))
    // weeks already gone are left out
    .filter((w) => w.at(-1)! >= today);
  const list = days[pick.date] ?? [];
  const stop = weeks.flat().includes(pick.date) ? pick.date : weeks.flat().find((k) => days[k]?.length);
  return (
    <div
      className="dp-month"
      role="group"
      aria-label={monthName(month, "long")}
      onKeyDown={(e) => roveNear(e, (e.target as HTMLElement).dataset.day ? "[data-day]" : "[data-slot]")}
    >
      <div className="dp-seven lbl mute" aria-hidden="true">
        {WEEKDAYS.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      {weeks.map((w, i) => (
        <React.Fragment key={w.find(Boolean) ?? i}>
          <div className="dp-seven dp-week">
            {w.map((k, j) =>
              !k ? (
                <span key={j} />
              ) : days[k]?.length ? (
                <button
                  key={k}
                  type="button"
                  data-day={k}
                  aria-pressed={k === pick.date}
                  aria-label={`${longDay(k)}, ${days[k].length} open`}
                  tabIndex={k === stop ? 0 : -1}
                  onClick={() => toDay(k)}
                >
                  <b>{fromIso(k).getDate()}</b>
                </button>
              ) : (
                <span key={k} className="no" aria-hidden="true">
                  <b>{fromIso(k).getDate()}</b>
                </span>
              ),
            )}
          </div>
          {w.includes(pick.date) && list.length ? (
            <div className="dp-un" role="group" aria-label={`Open times, ${longDay(pick.date)}`}>
              <div className="dp-seven">
                {list.map((x) => {
                  const m = minutesOf(x);
                  return (
                    <Slot key={x} date={pick.date} x={x} on={on} stop={x === (on || list[0])} time={time} away={away} label={clockLabel(m)}>
                      {clock(m)[0]}
                      <small>{clock(m)[1]}</small>
                    </Slot>
                  );
                })}
              </div>
            </div>
          ) : null}
        </React.Fragment>
      ))}
    </div>
  );
}
