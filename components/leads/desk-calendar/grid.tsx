"use client";

/* ── Day and Week: the hours grid ─────────────────────────────────
 * Drag on empty hours blocks them; a tap blocks one hour. His own blocks move and stretch; a client's booking only opens.
 * Touch holds first, so a swipe still scrolls. Keys: a cursor walks the empty grid, and M on a block moves it (page.tsx).
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { clamp, dateNo, fullDay, instant, lanes, shortDay, snap, span, tm, type Draft, type Item } from "@/components/leads/desk-calendar/model";
import { KIND, spoken } from "@/components/leads/desk-calendar/parts";
import { Daylit } from "@/components/leads/page-head";
import type { Window } from "@/lib/booking/rules";
import { sun } from "@/lib/booking/sky";
import { skyAt } from "@/lib/leads/daylight";

export const HOLD_MS = 340;
/** How far a finger may drift while it holds, and a mouse before it is a drag, in px. */
export const DRIFT = 9;
const NUDGE = 4;

type Drag = { mode: "new" | "move" | "size"; id?: string; day: string; s: number; e: number };
/** A block carried by the keys, with what it was: the page may turn to a week that does not hold it. */
export type Moving = { item: Item; was: Draft; day: string; s: number };

/** While `lifted` says so, a finger moves the block and nothing else: neither a scroll nor the desk's pull to refresh. */
export function useStill(root: React.RefObject<HTMLElement | null>, lifted: () => boolean) {
  const ask = React.useEffectEvent(lifted);
  React.useEffect(() => {
    const el = root.current!;
    const still = (e: TouchEvent) => {
      if (!ask()) return;
      e.preventDefault();
      e.stopPropagation();
    };
    el.addEventListener("touchmove", still, { passive: false });
    return () => el.removeEventListener("touchmove", still);
  }, [root]);
}

export function HoursGrid({
  day,
  days,
  items,
  range: [A, Z],
  openAt,
  starts,
  now,
  sel,
  moving,
  strip,
  canMove,
  onOpen,
  onMake,
  onMove,
  onSize,
  onDay,
  onTurn,
}: {
  /** The picked day: where a phone's week opens. */
  day: string;
  days: string[];
  items: Item[];
  range: [number, number];
  /** The day's open window; null is closed, undefined is not known yet. */
  openAt: (day: string) => Window | null | undefined;
  /** Portraits starts left by day, or null until both the calendar and the hours are in. */
  starts: Record<string, number> | null;
  now: { day: string; min: number };
  sel: string | null;
  moving: Moving | null;
  /** Day view: the week strip above already names the day. */
  strip: boolean;
  canMove: (i: Item) => boolean;
  onOpen: (i: Item) => void;
  onMake: (day: string, s: number, e: number, byKey?: boolean) => void;
  onMove: (i: Item, day: string, s: number) => void;
  onSize: (i: Item, e: number) => void;
  onDay: (day: string) => void;
  onTurn: (n: 1 | -1) => void;
}) {
  const daylit = React.useContext(Daylit);
  const root = React.useRef<HTMLDivElement>(null);
  const cursor = React.useRef<HTMLButtonElement>(null);
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const [cur, setCur] = React.useState(() => ({ i: Math.max(0, days.indexOf(day)), m: 600, n: 30 }));
  // The drag under way, read by the listeners below; `lifted` once it is really one.
  const live = React.useRef<{ lifted: boolean; stop: () => void } | null>(null);
  const skip = React.useRef(false);

  const sunset = sun(day).set * 60;
  const y = (m: number) => `calc(var(--h) * ${((clamp(m, A, Z) - A) / 60).toFixed(4)})`;
  const tall = (a: number, b: number) => `calc(var(--h) * ${((clamp(b, A, Z) - clamp(a, A, Z)) / 60).toFixed(4)})`;
  const place = (m: number, n: number): React.CSSProperties => ({ top: y(m), height: `max(22px, ${tall(m, n)})` });
  const column = (i: number): React.CSSProperties => ({
    left: `calc(var(--g) + (100% - var(--g)) / ${days.length} * ${i} + 3px)`,
    width: `calc((100% - var(--g)) / ${days.length} - 8px)`,
  });

  useStill(root, () => !!live.current?.lifted);
  React.useEffect(() => () => live.current?.stop(), []);

  // Opens on 9 AM, and a phone's week on the picked day.
  const first = React.useRef({ A, at: days.indexOf(day) });
  React.useLayoutEffect(() => {
    const el = root.current!;
    const h = parseFloat(getComputedStyle(el).getPropertyValue("--h")) || 46;
    el.scrollTop = Math.max(0, (540 - first.current.A) / 60) * h;
    const col = el.querySelector<HTMLElement>(`[data-col="${first.current.at}"]`);
    if (col && el.scrollWidth > el.clientWidth) el.scrollLeft = col.offsetLeft - 44;
  }, []);

  // Something earlier than the grid's first hour adds rows on top: what he was looking at stays where it was.
  const top = React.useRef(A);
  React.useLayoutEffect(() => {
    const el = root.current!;
    el.scrollTop += ((top.current - A) / 60) * (parseFloat(getComputedStyle(el).getPropertyValue("--h")) || 46);
    top.current = A;
  }, [A]);

  React.useLayoutEffect(() => {
    if (moving) root.current?.querySelector("[data-moving]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [moving]);

  const begin = (ev: React.PointerEvent, mode: Drag["mode"], day: string, item?: Item) => {
    if (ev.button || !ev.isPrimary || live.current) return;
    const cols = [...root.current!.querySelectorAll<HTMLElement>("[data-d]")];
    const at = (col: HTMLElement, cy: number, step: number) => {
      const r = col.getBoundingClientRect();
      return clamp(snap(A + ((cy - r.top) / r.height) * (Z - A), step), A, Z);
    };
    const mine = cols.find((c) => c.dataset.d === day)!;
    const touch = ev.pointerType !== "mouse";
    const [x0, y0, id] = [ev.clientX, ev.clientY, ev.pointerId];
    const from = Math.floor(at(mine, y0, 5) / 30) * 30;
    const off = item ? at(mine, y0, 5) - item.s : 0;
    let next: Drag = { mode, id: item?.id, day, s: item?.s ?? Math.min(from, Z - 30), e: item?.e ?? Math.min(from, Z - 30) + 30 };
    const ctl = new AbortController();
    let hold: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(hold);
      ctl.abort();
      live.current = null;
      setDrag(null);
    };
    const lift = () => {
      live.current!.lifted = true;
      if (touch) navigator.vibrate?.(8);
      setDrag(next);
    };
    live.current = { lifted: false, stop };
    if (touch) hold = setTimeout(lift, HOLD_MS);
    const on = { signal: ctl.signal };
    addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerId !== id) return;
        const far = Math.hypot(e.clientX - x0, e.clientY - y0);
        if (!live.current?.lifted) {
          if (touch) return far > DRIFT ? stop() : undefined;
          if (far < NUDGE) return;
          lift();
        }
        const box = root.current!;
        const r = box.getBoundingClientRect();
        if (e.clientY > r.bottom - 30) box.scrollTop += 8;
        else if (e.clientY < r.top + 70) box.scrollTop -= 8;
        if (touch && e.clientX > r.right - 24) box.scrollLeft += 8;
        else if (touch && e.clientX < r.left + 50) box.scrollLeft -= 8;
        if (mode === "new") {
          const m = at(mine, e.clientY, 15);
          next = { ...next, s: Math.min(from, m), e: Math.max(from + (m > from ? 0 : 30), m, Math.min(from, m) + 30) };
        } else if (mode === "size") next = { ...next, e: Math.max(next.s + 15, at(mine, e.clientY, 15)) };
        else {
          const col = cols.find((c) => {
            const b = c.getBoundingClientRect();
            return e.clientX >= b.left && e.clientX < b.right;
          });
          const len = item!.e - item!.s;
          const s = clamp(snap(at(col ?? mine, e.clientY, 5) - off, 15), A, Math.max(A, Z - len));
          next = { ...next, day: col?.dataset.d ?? next.day, s, e: s + len };
        }
        setDrag(next);
      },
      on,
    );
    addEventListener(
      "pointerup",
      (e) => {
        if (e.pointerId !== id) return;
        const lifted = live.current?.lifted;
        stop();
        if (!lifted) return;
        // The click that follows a drag is not a tap.
        skip.current = true;
        setTimeout(() => (skip.current = false));
        if (mode === "new") onMake(next.day, next.s, Math.min(next.e, Z));
        else if (mode === "size") {
          if (next.e !== item!.e) onSize(item!, next.e);
        } else if (next.day !== item!.day || next.s !== item!.s) onMove(item!, next.day, next.s);
      },
      on,
    );
    addEventListener("pointercancel", (e) => e.pointerId === id && stop(), on);
    addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Escape" || !live.current?.lifted) return;
        e.stopPropagation();
        stop();
        // The button is still down: letting it go must not read as a click on the hour under it.
        skip.current = true;
        addEventListener("pointerup", () => setTimeout(() => (skip.current = false)), { once: true });
      },
      { ...on, capture: true },
    );
  };

  const walk = (e: React.KeyboardEvent) => {
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -30], ArrowDown: [0, 30] }[e.key] ?? [0, 0];
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onMake(days[at], cur.m, cur.m + cur.n, true);
      return setCur({ ...cur, n: 30 });
    }
    if (!dx && !dy) return;
    e.preventDefault();
    if (e.shiftKey && dy) return setCur({ ...cur, n: clamp(cur.n + dy, 30, Z - cur.m) });
    const i = at + dx;
    const turned = i < 0 || i >= days.length;
    if (turned) onTurn(dx as 1 | -1);
    setCur({ ...cur, i: turned ? (dx < 0 ? days.length - 1 : 0) : i, m: clamp(cur.m + dy, A, Z - cur.n) });
  };
  // Week to Day leaves the cursor on a column that is gone.
  const at = Math.min(cur.i, days.length - 1);
  const m = clamp(cur.m, A, Z - cur.n);
  React.useLayoutEffect(() => {
    if (document.activeElement === cursor.current) cursor.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [cur]);

  // shortcut: things that overlap share the width, so past three in Week only the icon is left; the Day view has the room.
  const face = (i: Item, small: boolean, s = i.s, e = i.e) => (
    <span className="dkc-in">
      {small ? KIND[i.kind].icon : null}
      <b>{i.title}</b>
      {small ? null : (
        <span>
          {KIND[i.kind].icon}
          <em>{i.kind === "other" ? KIND.other.word : `${KIND[i.kind].word}, ${drag?.mode === "size" && drag.id === i.id ? span(s, e) : tm(s)}`}</em>
        </span>
      )}
      {!small && e - s > 75 && i.sub ? (
        <span>
          <em>{i.sub}</em>
        </span>
      ) : null}
    </span>
  );
  const flown = drag?.mode === "move" ? items.find((i) => i.id === drag.id && i.day && !i.allDay) : undefined;

  return (
    <div
      ref={root}
      className="dkc-gridw"
      data-week={strip ? undefined : ""}
      onClickCapture={(e) => {
        if (!skip.current) return;
        e.stopPropagation();
        e.preventDefault();
      }}
      onContextMenu={(e) => live.current && e.preventDefault()}
    >
      {strip ? null : (
        <div className="dkc-gh" style={{ "--cols": days.length } as React.CSSProperties}>
          <div />
          {days.map((d) => {
            const all = items.filter((i) => i.day === d && i.allDay);
            const w = openAt(d);
            const n = starts?.[d];
            return (
              <div key={d}>
                <button type="button" className={d === now.day ? "dkc-today" : undefined} onClick={() => onDay(d)} aria-label={`${fullDay(d)}, open the day`}>
                  <span>{shortDay(d)}</span>
                  {dateNo(d)}
                </button>
                {all.map((i) => (
                  <button key={i.id} type="button" className={`dkc-ad dkc-k-${i.kind}`} data-ev={i.id} aria-pressed={sel === i.id} aria-label={spoken(i)} onClick={() => onOpen(i)}>
                    {KIND[i.kind].icon}
                    <b>{i.title}</b>
                  </button>
                ))}
                {all.some((i) => !i.free) || d < now.day ? null : (
                  <small className="dkc-m">{w === null ? "Closed" : n === undefined || w === undefined ? "" : n ? `${n} open` : "Full"}</small>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="dkc-gb" style={{ "--cols": days.length, "--n": (Z - A) / 60 } as React.CSSProperties}>
        <Hours range={[A, Z]} sky={daylit ? day : undefined} />
        {daylit && sunset > A && sunset < Z ? <div className="dkc-sun" aria-hidden="true" style={{ top: y(sunset), borderColor: rgb(day, sunset) }} /> : null}
        {days.map((d, i) => {
          const on = items.filter((x) => x.day === d && !x.allDay);
          const w = openAt(d);
          const shut = items.some((x) => x.day === d && x.allDay && !x.free);
          return (
            <div
              key={d}
              className="dkc-dc"
              data-on={d === day ? "" : undefined}
              data-d={d}
              data-col={i}
              onPointerDown={(e) => e.target === e.currentTarget && begin(e, "new", d)}
              onClick={(e) => {
                if (e.target !== e.currentTarget) return;
                const r = e.currentTarget.getBoundingClientRect();
                const s = clamp(Math.floor((A + ((e.clientY - r.top) / r.height) * (Z - A)) / 30) * 30, A, Z - 60);
                onMake(d, s, s + 60);
              }}
            >
              {w && !shut ? <div className="dkc-op" style={{ top: y(w[0]), height: tall(w[0], w[1] + 60) }} /> : null}
              {on
                .filter((x) => x.kind === "shoot" && !x.free)
                .map((x) => (
                  <React.Fragment key={x.id}>
                    <div className="dkc-tv" style={{ top: y(x.s - 60), height: tall(x.s - 60, x.s) }} />
                    <div className="dkc-tv" style={{ top: y(x.e), height: tall(x.e, x.e + 60) }} />
                  </React.Fragment>
                ))}
              {d === now.day && now.min >= A && now.min <= Z ? <div className="dkc-nl" style={{ top: y(now.min) }} /> : null}
              {lanes(on).map(({ item: x, lane, of }) => {
                const e = drag?.mode === "size" && drag.id === x.id ? drag.e : x.e;
                const small = e - x.s <= 45 || (of > 1 && !strip);
                const mine = canMove(x);
                return (
                  <button
                    key={x.id}
                    type="button"
                    className={`dkc-ev dkc-k-${x.kind}${small ? " dkc-sm" : ""}${small && e - x.s > 45 ? " dkc-thin" : ""}${flown && x.id === flown.id ? " dkc-ghost" : ""}`}
                    data-ev={x.id}
                    data-past={x.day < now.day || (x.day === now.day && x.e <= now.min) ? "" : undefined}
                    aria-pressed={sel === x.id}
                    aria-label={`${spoken(x)}, ${fullDay(x.day)}${mine ? ". Enter opens it, M moves it" : ""}`}
                    style={{ ...place(x.s, e), left: `calc(3px + (100% - 8px) / ${of} * ${lane})`, width: `calc((100% - 8px) / ${of} - ${of > 1 ? 2 : 0}px)` }}
                    onPointerDown={(p) => mine && begin(p, (p.target as Element).matches(".dkc-rz") ? "size" : "move", d, x)}
                    onClick={() => onOpen(x)}
                  >
                    {face(x, small, x.s, e)}
                    {mine ? <i className="dkc-rz" aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </div>
          );
        })}
        {drag?.mode === "new" ? (
          <div className="dkc-mk" style={{ ...place(drag.s, drag.e), ...column(days.indexOf(drag.day)) }}>
            {span(drag.s, drag.e)}
          </div>
        ) : null}
        {drag && flown ? (
          <div className={`dkc-ev dkc-lift dkc-k-${flown.kind}${flown.e - flown.s <= 45 ? " dkc-sm" : ""}`} style={{ ...place(drag.s, drag.e), ...column(days.indexOf(drag.day)) }}>
            {face(flown, flown.e - flown.s <= 45, drag.s, drag.e)}
          </div>
        ) : null}
        {moving && days.includes(moving.day) ? (
          <div data-moving="" className="dkc-mk" style={{ ...place(moving.s, moving.s + moving.item.e - moving.item.s), ...column(days.indexOf(moving.day)) }}>
            {shortDay(moving.day)} {tm(moving.s)}
          </div>
        ) : null}
        <button
          ref={cursor}
          type="button"
          className="dkc-cur"
          style={{ ...place(m, m + cur.n), ...column(at) }}
          aria-label={`${fullDay(days[at])}, ${span(m, m + cur.n)}. Arrows move, Shift and down makes it longer, Enter blocks it`}
          onKeyDown={walk}
        />
      </div>
    </div>
  );
}

export const rgb = (day: string, m: number) => `rgb(${skyAt(instant(day, m)).join(" ")})`;
/** The hours down the left, shared with the weekly hours. `sky`: the day whose light runs down beside them. */
export function Hours({ range: [A, Z], sky }: { range: [number, number]; sky?: string }) {
  const stops = sky ? Array.from({ length: (Z - A) / 30 + 1 }, (_, i) => rgb(sky, Math.min(A + i * 30, 1439))) : null;
  return (
    <div className="dkc-hrs" aria-hidden="true">
      {stops ? <i style={{ background: `linear-gradient(${stops.join(",")})` }} /> : null}
      {Array.from({ length: (Z - A) / 60 }, (_, i) => (
        <span key={i}>{tm(A + i * 60)}</span>
      ))}
    </div>
  );
}
