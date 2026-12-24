"use client";

import * as React from "react";
import { dateNo, fullDay, monthOf, monthYear, plus, tm, type Item } from "@/components/leads/desk-calendar/model";
import { KIND, spoken } from "@/components/leads/desk-calendar/parts";
import type { Window } from "@/lib/booking/rules";

const NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SHOWN = 3;
/** 780 is "1pm": the month's chips have no room for more. */
const brief = (m: number) => tm(m).replace(" ", "").toLowerCase();

/** The month: a tap picks a day, a mouse drag blocks the days it crosses, arrows walk. */
export function MonthGrid({
  day,
  today,
  items,
  openAt,
  picked,
  onPick,
  onDays,
  onWalk,
}: {
  day: string;
  today: string;
  items: Item[];
  openAt: (day: string) => Window | null | undefined;
  /** Whether the picked day is ringed: not while one thing on it is open. */
  picked: boolean;
  onPick: (day: string) => void;
  onDays: (from: string, to: string) => void;
  onWalk: (day: string) => void;
}) {
  const [run, setRun] = React.useState<{ a: string; b: string } | null>(null);
  const skip = React.useRef(false);
  const root = React.useRef<HTMLDivElement>(null);
  const walked = React.useRef(false);
  React.useLayoutEffect(() => {
    if (walked.current) root.current?.querySelector<HTMLElement>(`[data-md="${day}"]`)?.focus();
    walked.current = false;
  }, [day]);
  const end = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => end.current?.(), []);

  const begin = (e: React.PointerEvent, a: string) => {
    if (e.button || e.pointerType !== "mouse") return;
    const ctl = new AbortController();
    let b = a;
    const stop = () => (ctl.abort(), (end.current = null), setRun(null));
    end.current = stop;
    addEventListener(
      "pointermove",
      (m) => {
        const over = document.elementFromPoint(m.clientX, m.clientY)?.closest<HTMLElement>("[data-md]")?.dataset.md;
        if (!over || over === b) return;
        b = over;
        setRun({ a, b });
      },
      { signal: ctl.signal },
    );
    addEventListener(
      "pointerup",
      () => {
        stop();
        if (a === b) return;
        skip.current = true;
        setTimeout(() => (skip.current = false));
        onDays(...([a, b].sort() as [string, string]));
      },
      { signal: ctl.signal },
    );
    addEventListener("pointercancel", stop, { signal: ctl.signal });
  };
  const [from, to] = run ? [run.a, run.b].sort() : ["", ""];

  return (
    <div className="dkc-gridw">
      <div ref={root} className="dkc-mth" role="group" aria-label={monthYear(day)}>
        {NAMES.map((n) => (
          <span key={n} className="dkc-m" aria-hidden="true">
            {n}
          </span>
        ))}
        {monthOf(day).map((d) => {
          const on = items.filter((i) => i.day === d);
          const shut = openAt(d) === null;
          return (
            <button
              key={d}
              type="button"
              data-md={d}
              className={["dkc-md", d.slice(0, 7) !== day.slice(0, 7) && "dkc-out", d === today && "dkc-now", shut && "dkc-shut", run && d >= from && d <= to && "dkc-rg"].filter(Boolean).join(" ")}
              tabIndex={d === day ? 0 : -1}
              aria-pressed={picked && d === day}
              aria-current={d === today ? "date" : undefined}
              aria-label={`${fullDay(d)}, ${on.length ? on.map(spoken).join("; ") : shut ? "closed" : "nothing on it"}`}
              onPointerDown={(e) => begin(e, d)}
              onClick={() => !skip.current && onPick(d)}
              onKeyDown={(e) => {
                const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
                if (!n) return;
                e.preventDefault();
                walked.current = true;
                onWalk(plus(d, n));
              }}
            >
              <span className="dkc-d">{dateNo(d)}</span>
              <span className="dkc-cs">
                {on.slice(0, SHOWN).map((i) => (
                  <span key={i.id} className={`dkc-ch dkc-k-${i.kind}`}>
                    {KIND[i.kind].icon}
                    <b>
                      {i.allDay ? "" : `${brief(i.s)} `}
                      {i.title}
                    </b>
                  </span>
                ))}
              </span>
              {on.length > SHOWN ? <span className="dkc-m">{on.length - SHOWN} more</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
