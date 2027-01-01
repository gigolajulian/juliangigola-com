"use client";

/* ── Availability: the weekly hours on the same grid ──────────────
 * One band a day from the first start to the last. Drag it, or either end; the list beside it does the same by hand.
 * Then the dates that differ, and the calendars it reads.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { DRIFT, HOLD_MS, Hours as HourNames, rgb, useStill } from "@/components/leads/desk-calendar/grid";
import { bounds, clamp, fullDay, openOn, plus, singleDates, snap, span, tm } from "@/components/leads/desk-calendar/model";
import { Head, timeOptions } from "@/components/leads/desk-calendar/side";
import type { Hours, Window } from "@/lib/booking/rules";

const WEEK = [1, 2, 3, 4, 5, 6, 0];
const NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const USUAL: Window = [600, 1140];

export function HoursBoard({
  hours,
  today,
  booked,
  save,
  reads,
  rows,
}: {
  /** A phone in Daylight: a row a day, its open hours lit under it, and no grid. */
  rows?: boolean;
  hours: Hours;
  today: string;
  /** How many bookings to come a weekday's new window would leave outside it. */
  booked: (weekday: number, w: Window | null) => number;
  save: (h: Hours, said: string) => void;
  reads: React.ReactNode;
}) {
  const [A, Z] = bounds([], [...hours.week, ...singleDates(hours, today).map(([, w]) => w)]);
  const [drag, setDrag] = React.useState<{ i: number; w: Window } | null>(null);
  const end = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => end.current?.(), []);
  const grid = React.useRef<HTMLDivElement>(null);
  useStill(grid, () => !!drag);
  const [pick, setPick] = React.useState(() => plus(today, 1));

  const setWeek = (i: number, w: Window | null) => {
    const n = booked(i, w);
    save(
      { ...hours, week: hours.week.map((x, j) => (j === i ? w : x)) },
      `${NAMES[i]} ${w ? span(...w) : "closed"}.${n ? ` ${n} booking${n > 1 ? "s stay" : " stays"} as booked.` : ""}`,
    );
  };
  const setDate = (d: string, w: Window | null) => save({ ...hours, days: { ...hours.days, [d]: w } }, `${fullDay(d)} ${w ? span(...w) : "closed"}.`);
  const dropDate = (d: string) =>
    save({ ...hours, days: Object.fromEntries(Object.entries(hours.days ?? {}).filter(([x]) => x !== d)) }, `${fullDay(d)} is back to the weekly hours.`);

  const begin = (e: React.PointerEvent<HTMLElement>, i: number, w: Window) => {
    if (e.button || !e.isPrimary || end.current) return;
    const edge = (e.target as HTMLElement).dataset.edge;
    const col = e.currentTarget.parentElement!.getBoundingClientRect();
    const [x0, y0, id] = [e.clientX, e.clientY, e.pointerId];
    let next = w;
    const ctl = new AbortController();
    // A finger holds first, so scrolling past the bands never changes the hours.
    let lifted = e.pointerType === "mouse";
    const hold = lifted
      ? undefined
      : setTimeout(() => {
          lifted = true;
          navigator.vibrate?.(8);
          setDrag({ i, w });
        }, HOLD_MS);
    const stop = () => (clearTimeout(hold), ctl.abort(), (end.current = null), setDrag(null));
    end.current = stop;
    addEventListener(
      "pointermove",
      (m) => {
        if (m.pointerId !== id) return;
        if (!lifted) return Math.hypot(m.clientX - x0, m.clientY - y0) > DRIFT ? stop() : undefined;
        const by = snap(((m.clientY - y0) / col.height) * (Z - A), 30);
        next =
          edge === "first"
            ? [clamp(w[0] + by, A, w[1]), w[1]]
            : edge === "last"
              ? [w[0], clamp(w[1] + by, w[0], Z)]
              : [w[0] + clamp(by, A - w[0], Z - w[1]), w[1] + clamp(by, A - w[0], Z - w[1])];
        setDrag({ i, w: next });
      },
      { signal: ctl.signal },
    );
    addEventListener(
      "pointerup",
      (m) => {
        if (m.pointerId !== id) return;
        stop();
        if (next[0] !== w[0] || next[1] !== w[1]) setWeek(i, next);
      },
      { signal: ctl.signal },
    );
    addEventListener("pointercancel", stop, { signal: ctl.signal });
  };

  const y = (m: number) => `calc(var(--h) * ${((m - A) / 60).toFixed(4)})`;
  const times = (name: string, w: Window, set: (w: Window) => void) => (
    <div className="dkc-times">
      <Selector label={`${name}, first start`} isLabelHidden size="sm" value={String(w[0])} options={timeOptions(A, Z, 30, w[0])} onChange={(v) => set([+v, Math.max(+v, w[1])])} />
      <Selector label={`${name}, last start`} isLabelHidden size="sm" value={String(w[1])} options={timeOptions(A, Z, 30, w[1])} onChange={(v) => set([Math.min(w[0], +v), +v])} />
    </div>
  );
  const dates = singleDates(hours, today);
  const part = (m: number) => ((m - A) / (Z - A)) * 100;
  const sky = `linear-gradient(90deg,${Array.from({ length: (Z - A) / 30 + 1 }, (_, i) => rgb(today, Math.min(A + i * 30, 1439))).join(",")})`;
  const bar = (w: Window | null) => (
    <div className="dkc-bar" aria-hidden="true">
      {w ? <i style={{ background: sky, clipPath: `inset(0 ${100 - part(Math.max(w[1], w[0] + 30))}% 0 ${part(w[0])}% round 6px)` }} /> : null}
    </div>
  );

  return (
    <div className="dkc-cw dkc-av" data-rows={rows ? "" : undefined}>
      <div ref={grid} className="dkc-gridw" hidden={rows}>
        <div className="dkc-gh" style={{ "--cols": 7 } as React.CSSProperties}>
          <div />
          {WEEK.map((i) => (
            <div key={i}>
              <b>{NAMES[i].slice(0, 3)}</b>
            </div>
          ))}
        </div>
        <div className="dkc-gb" style={{ "--cols": 7, "--n": (Z - A) / 60 } as React.CSSProperties}>
          <HourNames range={[A, Z]} />
          {WEEK.map((i) => {
            const saved = hours.week[i];
            const w = drag?.i === i ? drag.w : saved;
            return (
              <div key={i} className="dkc-dc">
                {w && saved ? (
                  <div
                    className="dkc-band"
                    data-band={i}
                    data-lift={drag?.i === i ? "" : undefined}
                    style={{ top: y(w[0]), height: `max(30px, calc(var(--h) * ${((w[1] - w[0]) / 60).toFixed(4)}))` }}
                    onPointerDown={(e) => begin(e, i, saved)}
                  >
                    <i data-edge="first" />
                    <b>{tm(w[0])}</b>
                    <span>to {tm(w[1])}</span>
                    <i data-edge="last" />
                  </div>
                ) : (
                  <span className="dkc-off">Closed</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <aside className="dkc-side" aria-label="Your hours">
        <section>
          <Head title="Every week" sub="First and last start, Pacific" />
          {rows ? (
            <div className="dkc-scale" aria-hidden="true">
              {[A, (A + Z) / 2, Z].map((m) => (
                <span key={m}>{tm(m)}</span>
              ))}
            </div>
          ) : null}
          {WEEK.map((i) => {
            const w = hours.week[i];
            return (
              <div key={i} className="dkc-hd">
                <Switch label={NAMES[i]} value={!!w} onChange={(on) => setWeek(i, on ? USUAL : null)} />
                {w ? times(NAMES[i], w, (x) => setWeek(i, x)) : <span className="dkc-s">Closed</span>}
                {rows ? bar(w) : null}
              </div>
            );
          })}
        </section>
        <section>
          <h3>Single dates</h3>
          {dates.map(([d, w]) => (
            <div key={d} className="dkc-hd dkc-date">
              <b>{fullDay(d)}</b>
              <Button label="Remove" variant="ghost" size="sm" aria-label={`Remove ${fullDay(d)}`} onClick={() => dropDate(d)} />
              {w ? times(fullDay(d), w, (x) => setDate(d, x)) : <span className="dkc-s">Closed</span>}
            </div>
          ))}
          {dates.length ? null : <p>None. Every day follows the week above.</p>}
          <div className="dkc-add">
            <DateInput label="A date to change" size="sm" min={today as never} value={(pick || undefined) as never} onChange={(v) => setPick(v ?? "")} />
            <Button label="Change it" variant="secondary" size="sm" isDisabled={!pick || pick < today} onClick={() => setDate(pick, openOn(hours, pick) ? null : USUAL)} />
          </div>
          <p>A day you work turns closed. A day off opens 10 AM to 7 PM.</p>
        </section>
        <section>{reads}</section>
      </aside>
    </div>
  );
}
