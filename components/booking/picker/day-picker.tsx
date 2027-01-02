"use client";

import * as React from "react";
import { Icon } from "@/components/site/icon";
import { rove } from "@/components/booking/flow";
import { Waitlist, waitsFor } from "@/components/booking/waitlist";
import { localDayKey } from "@/components/booking/picker/dates";
import { AHEAD, clock, fromIso, minutesOf, type PickedTime, type StepsSkin } from "@/components/booking/picker/parts";
import type { Full } from "@/components/booking/picker/use-picker";
import { hourLabel, longDay, monthWeeks, monthsBetween, nearest, shortWeekday, sundayOf } from "@/components/booking/picker/day-grid";
import { depositWith, DIGITALS_GETS, EDITORIAL_LOOKS, extraMinutes, extrasTotal, pairOf, promises } from "@/lib/booking/extras";
import { takesDeposit } from "@/lib/leads/deposit-terms";
import { duration } from "@/lib/booking/rules";
import { skyColors } from "@/lib/booking/sky";
import { morePhotos } from "@/lib/proofs/extra-photo";
import { SESSIONS } from "@/lib/booking/catalog";
import { DAY_MS } from "@/lib/time-zone";

/* ── the time picker, one month ───────────────────────────────────
 * Julian, 2026-12-26: "Month". A day tapped keeps its week, the other weeks fold away and its open times come under it;
 * the day again, or the month's name, brings the month back. Another day keeps the hour, or takes the nearest and says
 * so. On unless ?daypick=0 (lib/flags/daypick.ts).
 * It only shows and picks: the times, the pick and the booking stay `use-picker.tsx`'s.
 * ─────────────────────────────────────────────────────────────── */

/** The page on show ("2026-12"; "" is the pick's own), and whether the picked day's times are open. */
export type Shown = { month: string; open: boolean };

const tone = (start: string) => {
  const { dark, light } = skyColors(Date.parse(start));
  return { "--tc": dark, "--tcl": light } as React.CSSProperties;
};
const monthName = (ym: string, month: "short" | "long") => fromIso(`${ym}-01`).toLocaleDateString("en-US", { month });

/** The Time step's heading: the session and its price on one line, or the price under it beside the photos. */
export function SessionHead({ skin, slug, full, extras }: { skin: StepsSkin; slug: string; full?: Full; extras?: string }) {
  // on from this step only when the link that led here asked for it (`use-picker.tsx`); the other extras wait for the details step
  const on = pairOf(slug, extras) ? extras : undefined;
  const from = skin.from != null ? skin.from + extrasTotal(slug, on) : skin.from;
  const price = full
    ? `$${full.price}`
    : !takesDeposit(slug)
      ? "Free call"
      : from != null
        ? `$${from}`
        : `$${depositWith(slug, on)} deposit`;
  if (skin.wall)
    return (
      <span className="bw-h">
        <span>{skin.name}</span> <small>{price}</small>
      </span>
    );
  return (
    <span className="dp-h" style={{ "--n": skin.name.length } as React.CSSProperties}>
      <span>{skin.name}</span>{" "}
      <small>
        {price}
        {!full && takesDeposit(slug) && skin.from != null ? (
          <>
            {" "}
            <span>${depositWith(slug, on)} deposit</span>
          </>
        ) : null}
      </small>
    </span>
  );
}

/** "90 minutes, two looks. 15 retouched photos included. You can add more from your gallery for $25 each. Ready in 1 week." */
export function sessionLine(skin: StepsSkin, length: number, slug: string, full?: Full, extras?: string) {
  const pair = pairOf(slug, extras);
  if (pair === "modeltest")
    return `${duration(length + extraMinutes(slug, extras))}: your digitals, then a model test in one styled look. ${morePhotos(promises(slug, extras)) ?? ""} Ready in ${skin.turnaround}, the model test in ${SESSIONS["model-test"].turnaround}.`;
  if (pair === "editorial")
    return `${duration(length + extraMinutes(slug, extras))}: ${DIGITALS_GETS}, and portraits${EDITORIAL_LOOKS && ` in ${EDITORIAL_LOOKS}`}. ${morePhotos(promises(slug, extras)) ?? ""} Ready in ${skin.turnaround}, the portraits in ${SESSIONS.portraits.turnaround}.`;
  const long = length === 60 ? "One hour" : duration(length);
  if (full) return `${long}. ${full.place}`;
  const more = morePhotos(skin.includes);
  const gets = (skin.includes ?? [])
    .filter((x) => !/^(one hour|\d+ minutes)\b/i.test(x) && !x.includes(","))
    .slice(0, takesDeposit(slug) ? 2 : 1)
    // the photos have a sentence of their own
    .filter((x) => !more?.startsWith(x))
    .map((x) => x[0].toLowerCase() + x.slice(1));
  return `${[long, ...gets].join(", ")}.${more ? ` ${more}` : ""}${skin.turnaround ? ` Ready in ${skin.turnaround}.` : ""}`;
}

/** What the session gets and, under it, that a day opens its times: the first open one is already picked. */
export function SessionLine({ skin, length, slug, full, extras }: { skin: StepsSkin; length: number; slug: string; full?: Full; extras?: string }) {
  const line = sessionLine(skin, length, slug, full, extras);
  return (
    <p className="dp-inc">
      {/* each part on a line of its own beside the photos, no number apart from its word */}
      {skin.wall
        ? line
            .replace(/(\d+) (?=\w)/g, "$1\u00a0")
            .split(/(?<=\.) (?=\d|Ready in)/)
            .map((x) => <span key={x}>{x}</span>)
        : line}{" "}
      <b>Pick a day to see its times.</b>
    </p>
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

export function DayPicker({
  days,
  pick,
  shown,
  setShown,
  onPick,
  slug,
  full = false,
  away = false,
  lit: fresh = false,
}: {
  days: Record<string, string[]>;
  pick: PickedTime;
  /** Held by the step, so Back from the details finds the month as it was left. */
  shown: Shown;
  setShown: (s: Shown) => void;
  /** A time picked, and why it is not the hour asked for when the day does not have it. */
  onPick: (date: string, min: number, note: string) => void;
  slug: string;
  /** A mini session: no waitlist (the route refuses it). */
  full?: boolean;
  /** The times list on another clock than San Jose's, where the light is: no sky colors. */
  away?: boolean;
  /** First drawn, the dates already standing (`roll-in.tsx`): the open days light up. Off at the first tap. */
  lit?: boolean;
}) {
  const [lit, setLit] = React.useState(fresh);
  React.useEffect(() => {
    const t = setTimeout(() => setLit(false), 800);
    return () => clearTimeout(t);
  }, []);
  const open = React.useMemo(
    () =>
      Object.keys(days)
        .filter((k) => days[k].length)
        .sort(),
    [days],
  );
  /** The hour asked for, kept while days without it are looked at. */
  const want = React.useRef(pick.min);
  const box = React.useRef<HTMLDivElement>(null);
  /** The button just used leaves the page: the focus goes to the picked day. */
  const refocus = React.useRef(false);
  React.useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    box.current?.querySelector<HTMLElement>('[data-day][aria-pressed="true"]')?.focus({ preventScroll: true });
  });

  const waits = !full && waitsFor(slug);
  const [now] = React.useState(() => new Date());
  // a visitor ahead of San Jose may have a first open day that is their yesterday
  const today = [localDayKey(now), ...open.slice(0, 1)].sort()[0];
  const months = React.useMemo(() => {
    const last = localDayKey(new Date(+now + AHEAD * DAY_MS));
    return monthsBetween(today.slice(0, 7), (waits ? last : (open.at(-1) ?? last)).slice(0, 7));
  }, [now, today, open, waits]);
  const first = monthWeeks(months[0], today);
  const onFirst = first.flat().includes(pick.date);
  const page = shown.month || (onFirst ? months[0] : pick.date.slice(0, 7));
  const own = monthWeeks(page, today);
  const times = days[pick.date] ?? [];
  const isOpen = shown.open && times.length > 0 && own.flat().includes(pick.date);
  // a day the first page ran on to opens in its own month: that page's weeks stay under it, folded, so the week tapped
  // is the same row and slides up like any other, and nothing shows the swap
  const weeks = isOpen && onFirst ? [...first, ...own.filter((w) => !first.some((f) => sundayOf(f) === sundayOf(w)))] : own;
  const cells = weeks.flat().filter(Boolean);
  const empty = !cells.some((k) => days[k]?.length);
  const at = months.indexOf(page);
  /** The picked start, or "" when it is no longer open. */
  const on = times.find((x) => minutesOf(x) === pick.min) ?? "";
  const dayStop = times.length && cells.includes(pick.date) ? pick.date : cells.find((k) => days[k]?.length);

  const toDay = (date: string) => {
    if (isOpen && date === pick.date) return setShown({ month: page, open: false });
    const min = minutesOf(nearest(days[date], want.current));
    setShown({ month: date.slice(0, 7), open: true });
    onPick(date, min, min === want.current ? "" : `${hourLabel(want.current)} is not open this day. Nearest is ${hourLabel(min)}.`);
  };
  const turn = (dir: number) => months[at + dir] && setShown({ month: months[at + dir], open: false });
  const next = open.find((k) => k > cells.at(-1)!) ?? open[0];

  return (
    <div ref={box} className="dp" data-away={away || undefined} data-lit={(lit && fresh) || undefined}>
      <div className="dp-top">
        <button type="button" className="dp-mo" aria-disabled={!isOpen} onClick={() => isOpen && setShown({ month: page, open: false })}>
          <span aria-live="polite">{monthName(page, "long")}</span>
          {isOpen ? <span className="sr-only">, show the whole month</span> : null}
        </button>
        <button type="button" className="dp-ar" aria-label="Earlier month" aria-disabled={!months[at - 1]} onClick={() => turn(-1)}>
          <Icon name="left" />
        </button>
        <button type="button" className="dp-ar" aria-label="Later month" aria-disabled={!months[at + 1]} onClick={() => turn(1)}>
          <Icon name="right" />
        </button>
      </div>
      {empty ? (
        <div className="dp-gap">
          <p className="wl-none">No open times in {monthName(page, "long")}.</p>
          {next ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                refocus.current = true;
                toDay(next);
              }}
            >
              Next opening: {shortWeekday(next)}, {monthName(next.slice(0, 7), "short")} {fromIso(next).getDate()}
            </button>
          ) : null}
          {waits ? <Waitlist key={page} slug={slug} month={page} call /> : null}
        </div>
      ) : (
        <>
          <div className="dp-seven dp-wd" aria-hidden="true">
            {[..."SMTWTFS"].map((w, i) => (
              <span key={i}>{w}</span>
            ))}
          </div>
          <div
            className="dp-roll"
            data-open={isOpen || undefined}
            role="group"
            aria-label={monthName(page, "long")}
            onKeyDown={(e) => roveNear(e, (e.target as HTMLElement).dataset.day ? ".dp-fold:not([inert]) [data-day]" : "[data-slot]")}
          >
            {weeks.map((w, r) => (
              <div key={sundayOf(w)} className="dp-fold" inert={isOpen && !w.includes(pick.date)}>
                <div className="dp-seven">
                  {w.map((k, j) => {
                    if (!k) return <span key={j} />;
                    const n = fromIso(k).getDate();
                    const face = (
                      <i>
                        {n === 1 && k !== cells[0] ? <u>{monthName(k.slice(0, 7), "short")}</u> : null}
                        {n}
                      </i>
                    );
                    return days[k]?.length ? (
                      <button
                        key={k}
                        type="button"
                        className="dp-d"
                        data-day={k}
                        aria-pressed={k === pick.date}
                        aria-expanded={isOpen && k === pick.date}
                        aria-label={`${longDay(k)}, ${days[k].length} open`}
                        tabIndex={k === dayStop ? 0 : -1}
                        style={lit ? ({ "--w": r + j } as React.CSSProperties) : undefined}
                        onClick={() => toDay(k)}
                      >
                        {face}
                      </button>
                    ) : (
                      <span key={k} className="dp-d" aria-hidden="true">
                        {face}
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
            {/* kept while shut, so it closes with its times in it */}
            <div className="dp-fold" inert={!isOpen}>
              <div>
                <div className="dp-times" role="group" aria-label={`Open times, ${longDay(pick.date)}`}>
                  {times.map((x) => {
                    const m = minutesOf(x);
                    const [h, a] = clock(m);
                    return (
                      <button
                        key={x}
                        type="button"
                        className="dp-t"
                        data-slot={m}
                        aria-pressed={x === on}
                        aria-label={hourLabel(m)}
                        tabIndex={x === (on || times[0]) ? 0 : -1}
                        style={away ? undefined : tone(x)}
                        onClick={() => {
                          want.current = m;
                          onPick(pick.date, m, "");
                        }}
                      >
                        {h.replace(":00", "")}
                        <small>{a}</small>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
