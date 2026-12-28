"use client";

import * as React from "react";
import { NOT_SURE, STOPS, money, type BudgetValue } from "@/lib/booking/call-questions";
import { frameDt, springSettled, stepSpring } from "@/lib/motion/spring";
import { cn } from "@/lib/utils";

/* The budget question: the free call's, /brand-inquiry's and /contact/form's. Its look is in app/styles/call-questions.css. */
export function Budget({ value, onSet }: { value: BudgetValue; onSet: (v: BudgetValue) => void }) {
  return (
    <div className="cq-budget" role="group" aria-label="Budget" data-private="">
      <span className="lbl mute">Budget</span>
      <div className="cq-amt">
        <b className={value === null ? "mute" : undefined}>
          <Amount value={value} />
        </b>
        <button type="button" className="lbl" aria-pressed={value === NOT_SURE} onClick={() => onSet(value === NOT_SURE ? null : NOT_SURE)}>
          {NOT_SURE}
        </button>
      </div>
      <Dial value={value} onSet={onSet} />
    </div>
  );
}

const said = (v: BudgetValue) => (v === null ? "Slide to set" : v === NOT_SURE ? "Open" : money(v));
/** One place of the amount, and what it last rolled from. `n` counts its rolls, so a new one starts over. */
type Place = { now: string; was?: string; up?: boolean; n: number };
const places = (v: BudgetValue): Place[] => (typeof v === "number" ? [...said(v).replace("+", "")] : [said(v)]).map((now) => ({ now, n: 0 }));

/** The amount rolls as it changes: only the places that changed, up for more and down for less, and the old ones blur
    out. A place still rolling from the last stop is left to finish. Words are swapped in place. */
function Amount({ value }: { value: BudgetValue }) {
  const [at, setAt] = React.useState(() => ({ value, row: places(value) }));
  if (at.value !== value) {
    const next = places(value);
    const cash = typeof at.value === "number";
    const up = cash && typeof value === "number" ? value > (at.value as number) : true;
    const off = at.row.length - next.length;
    setAt({
      value,
      row:
        typeof value !== "number"
          ? next
          : next.map((p, i) => {
              // counted from the right, so $900 to $1,000 keeps its last two zeros still
              const old = cash ? at.row[i + off] : undefined;
              if (old?.now === p.now) return old;
              return { now: p.now, was: cash ? old?.now : i ? undefined : said(at.value), up, n: (old?.n ?? 0) + 1 };
            }),
    });
  }
  return (
    <>
      <span className="sr-only">{said(value)}</span>
      <span aria-hidden>
        {at.row.map((p, i) => (
          <span key={`${at.row.length - i}.${p.n}`} className="cq-place" data-roll={p.n ? (p.up ? "up" : "down") : undefined} data-was={p.was}>
            <span>{p.now}</span>
          </span>
        ))}
        {said(value).endsWith("+") && "+"}
      </span>
    </>
  );
}

/** Pixels between two stops: `.cq-ruler i` in call-questions.css. */
const TICK = 16;
/** Where the dial rests before it is set. */
const REST = STOPS.indexOf(2000);
const MARKS = [1000, 2000, 5000, 10000, 15000, 20000, 30000, 40000, 50000];
/** The wheel travel that moves one stop on a trackpad; a mouse's notch is always one. */
const NOTCH = 40;
const KEYS: Record<string, (i: number) => number> = {
  ArrowRight: (i) => i + 1,
  ArrowUp: (i) => i + 1,
  ArrowLeft: (i) => i - 1,
  ArrowDown: (i) => i - 1,
  PageUp: (i) => i + 5,
  PageDown: (i) => i - 5,
  Home: () => 0,
  End: () => STOPS.length - 1,
};

/** The squeeze, in thousandths: its limit, the push a pixel of travel gives it, the most pixels one
    event counts for (End jumps the whole row), and how loosely it springs back. */
const SQUEEZE = { max: 180, push: 70, cap: 48, zeta: 0.38 };

/** Squeezes the ticks towards the mark as they travel, and springs them back once they stop. Only what is drawn moves
    (`--sq` and `--at` in call-questions.css): a scale on the row or a tick would move the stops, or how far a finger scrolls. */
function squeezer(r: HTMLElement) {
  let s = { x: 0, v: 0 };
  let raf = 0;
  let prev = 0;
  const frame = (now: number) => {
    s = stepSpring(s, 0, SQUEEZE.zeta, frameDt(now, prev));
    prev = now;
    const done = springSettled(s, 0);
    if (done) s = { x: 0, v: 0 };
    r.style.setProperty("--at", String(r.scrollLeft / TICK));
    r.style.setProperty("--sq", String(Math.min(s.x, SQUEEZE.max) / 1000));
    raf = done ? 0 : requestAnimationFrame(frame);
  };
  return {
    push: (px: number) => {
      if (!px || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      // less the tighter it already is, so a flick leans on the limit and does not hit it
      s.v += SQUEEZE.push * Math.min(Math.abs(px), SQUEEZE.cap) * Math.max(0, 1 - s.x / SQUEEZE.max);
      if (raf) return;
      prev = 0;
      raf = requestAnimationFrame(frame);
    },
    stop: () => cancelAnimationFrame(raf),
  };
}

/** The budget as a row of ticks under a fixed mark: swipe it, drag it, or use the keys. The control itself is a range input
    laid over it unseen, since VoiceOver on an iPhone moves only a real one. */
function Dial({ value, onSet }: { value: BudgetValue; onSet: (n: number) => void }) {
  const el = React.useRef<HTMLDivElement>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const at = React.useRef(typeof value === "number" ? STOPS.indexOf(value) : REST);
  // Nothing is set until a person moves it: a scroll the page made (the first placing, a resize) is not one.
  const armed = React.useRef(false);
  const drag = React.useRef<{ x: number; left: number } | null>(null);
  const set = React.useRef(onSet);
  React.useEffect(() => {
    set.current = onSet;
  });
  const move = React.useCallback((i: number) => {
    at.current = Math.max(0, Math.min(STOPS.length - 1, i));
    set.current(STOPS[at.current]);
    if (el.current) el.current.scrollLeft = at.current * TICK;
  }, []);

  React.useLayoutEffect(() => {
    const r = el.current!;
    const squeeze = squeezer(r);
    let seen = 0;
    const place = () => {
      if (!drag.current) r.scrollLeft = at.current * TICK;
      // the page's own placing is not travel
      seen = r.scrollLeft;
    };
    const travel = () => {
      squeeze.push(r.scrollLeft - seen);
      seen = r.scrollLeft;
    };
    place();
    // The call card opens after this runs, and only then has a width to scroll in.
    const ro = new ResizeObserver(place);
    ro.observe(r);
    let run = 0;
    // By hand: React's onWheel is passive.
    const wheel = (e: WheelEvent) => {
      // Sideways always moves the dial. Up and down is the page's, unless the dial has the focus.
      const side = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      const by = side ? e.deltaX : document.activeElement === input.current ? e.deltaY : 0;
      if (e.ctrlKey || !by) return;
      const dir = Math.sign(by);
      // At either end the wheel is the page's again.
      if (!side && !STOPS[at.current + dir]) return;
      e.preventDefault();
      if (Math.sign(run) !== dir) run = 0;
      const step = side ? TICK : NOTCH;
      run += e.deltaMode ? dir * step : side ? by : Math.max(-NOTCH, Math.min(NOTCH, by));
      const n = Math.trunc(run / step);
      run -= n * step;
      if (n) move(at.current + n);
    };
    r.addEventListener("wheel", wheel, { passive: false });
    r.addEventListener("scroll", travel, { passive: true });
    // A scroll that set nothing goes back to the value.
    r.addEventListener("scrollend", place);
    return () => {
      ro.disconnect();
      squeeze.stop();
      r.removeEventListener("wheel", wheel);
      r.removeEventListener("scroll", travel);
      r.removeEventListener("scrollend", place);
    };
  }, [move]);

  const drop = () => {
    if (!drag.current) return;
    drag.current = null;
    delete el.current!.dataset.grab;
    el.current!.scrollLeft = at.current * TICK;
  };
  return (
    <div className="cq-dial">
      <input
        ref={input}
        type="range"
        min={0}
        max={STOPS.length - 1}
        value={typeof value === "number" ? STOPS.indexOf(value) : REST}
        aria-label="Budget"
        aria-valuetext={value === null ? "Not set" : value === NOT_SURE ? NOT_SURE : money(value)}
        onChange={(e) => move(Number(e.currentTarget.value))}
        // By hand: a browser's own Page keys move another distance, and its keys set nothing where the thumb already is.
        onKeyDown={(e) => {
          delete e.currentTarget.dataset.pressed;
          const to = KEYS[e.key];
          if (!to || e.altKey || e.ctrlKey || e.metaKey) return;
          e.preventDefault();
          move(to(at.current));
        }}
        // a window that loses the focus blurs it too, and gives it back: still a press
        onBlur={(e) => {
          if (document.activeElement !== e.currentTarget) delete e.currentTarget.dataset.pressed;
        }}
      />
      <div
        ref={el}
        className="cq-ruler"
        aria-hidden
        // a row that scrolls takes the Tab key in Chrome
        tabIndex={-1}
        data-lenis-prevent
        // a press puts the focus on the input, not on this hidden row, and draws no ring: a browser can take a script's focus for the keyboard's
        onMouseDown={(e) => {
          e.preventDefault();
          input.current!.dataset.pressed = "";
          input.current!.focus({ preventScroll: true });
        }}
        onScroll={(e) => {
          const i = Math.max(0, Math.min(STOPS.length - 1, Math.round(e.currentTarget.scrollLeft / TICK)));
          if (!armed.current || i === at.current) return;
          at.current = i;
          onSet(STOPS[i]);
        }}
        onPointerDown={(e) => {
          armed.current = true;
          // a finger scrolls the row itself, where the row scrolls (call-questions.css)
          if (e.button || (e.pointerType !== "mouse" && getComputedStyle(e.currentTarget).overflowX !== "hidden")) return;
          drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft };
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.dataset.grab = "";
        }}
        onPointerMove={(e) => {
          if (drag.current) e.currentTarget.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
        }}
        onPointerUp={drop}
        onPointerCancel={drop}
      >
        <div>
          {STOPS.map((n, i) => (
            <i key={n} style={{ "--i": i } as React.CSSProperties} className={cn(MARKS.includes(n) && "big", n === STOPS[REST] && "rest")}>
              {MARKS.includes(n) ? <em>${n / 1000}k</em> : null}
            </i>
          ))}
        </div>
      </div>
    </div>
  );
}
