"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { FlowShell, type Shell } from "@/components/enquiry/flow";
import { SESSIONS, type Session } from "@/lib/booking/catalog";
import {
  KINDS,
  MINIMUM,
  NOT_SURE,
  PRICED,
  STOPS,
  WHENS,
  fits,
  handAnswers,
  money,
  monthName,
  monthPT,
  type Answers,
  type Kind,
  type When,
} from "@/lib/booking/call-questions";
import { frameDt, springSettled, stepSpring } from "@/lib/motion/spring";
import { cn, noSubscribe } from "@/lib/utils";

/* ── before the free call: kind of shoot, budget, when ─────────────
 * The first step of /book/consultation and of the call card on Inquire (lib/flags/callquestions.ts). A fit goes on to
 * the calendar with its answers; a budget under the kind's minimum gets a page with two ways on; portraits, headshots
 * and graduation go to online booking, where the price already is.
 * ─────────────────────────────────────────────────────────────── */

const PHOTO: Record<Kind, string> = {
  "Brand campaign": "/work/oakley-x-nike/cover.jpg",
  Editorial: "/work/aegis/02.jpg",
  Wedding: "/work/weddings/03.jpg",
  Event: "/work/events/01.jpg",
  Portraits: "/work/channel-orange/05.jpg",
  Headshots: SESSIONS.headshots.photo.d,
  Grad: SESSIONS.graduation.photo.d,
  "Cover art": "/covers/the-description.jpg",
};
const photoOf = (k: Kind): Session["photo"] => ({ d: PHOTO[k], l: PHOTO[k], at: { d: "50% 30%", l: "50% 30%" } });

type Stage = "ask" | "poor" | "times";
type Budget = number | typeof NOT_SURE | null;

export function CallQuestions({
  h1,
  photo,
  shell,
  times,
}: {
  h1: boolean;
  /** The call's own photo, until a kind is picked. */
  photo: Session["photo"];
  /** The booking page's shell; `over` replaces what the questions change in it. */
  shell: (p: Parameters<Shell>[0], over: Partial<React.ComponentProps<typeof FlowShell>>) => React.ReactNode;
  /** The calendar, drawn in `shell`, with the answers its booking sends. */
  times: (shell: Shell, answers: Answers) => React.ReactNode;
}) {
  const root = React.useRef<HTMLDivElement>(null);
  const [kind, setKind] = React.useState<Kind | null>(null);
  const [budget, setBudget] = React.useState<Budget>(null);
  const [when, setWhen] = React.useState<When | null>(null);
  // the photos picked so far stay mounted, so one fades over the last
  const [seen, setSeen] = React.useState<Kind[]>([]);
  // Read once, so the names stay what the visitor picked from if the month turns while the page is open.
  const [month] = React.useState(() => monthPT());
  const { stage, go, back } = useStage(root);

  const answers: Answers | null =
    kind && budget && when ? { kind, budget: budget === NOT_SURE ? NOT_SURE : money(budget), when, month } : null;
  const left = [kind, budget, when].filter((x) => !x).length;

  let page: React.ReactNode;
  if (stage === "times" && answers) {
    page = times((p) => {
      const pick = p.at === 1;
      return shell(
        { ...p, sum: [...p.sum, ["Shoot", answers.kind], ["Budget", answers.budget], ["When", answers.when]] },
        {
          steps: ["The shoot", ...p.steps],
          at: p.at + 1,
          lead: undefined,
          photo: photoOf(answers.kind),
          name: answers.kind,
          ...(pick
            ? {
                bar: (
                  <>
                    <button type="button" className="btn cq-back" onClick={back}>
                      Back
                    </button>
                    {p.bar}
                  </>
                ),
              }
            : {}),
        },
      );
    }, answers);
  } else {
    const poor = stage === "poor" && answers;
    const slug = kind && PRICED[kind];
    const priced = slug && SESSIONS[slug];
    page = (
      <FlowShell
        h1={h1}
        over
        steps={poor ? [] : ["The shoot", "Time", "You", "Booked"]}
        at={1}
        head={poor ? "Not a fit for a call yet" : "The shoot"}
        sub={poor ? undefined : "Free call, 15 min. Three answers first, so I come prepared."}
        photo={photo}
        fades={seen.map((k) => ({ src: PHOTO[k], on: k === kind }))}
        name={kind ?? "Consultation"}
        sum={[]}
        includes={[priced ? "Books online, set price" : "Phone or video, 15 min"]}
        body={
          poor ? (
            <div className="cq cq-poor">
              <p>
                {poor.kind}s start at {money(MINIMUM[poor.kind] ?? 0)} with me. If your budget changes, come back to this page and pick a
                time.
              </p>
              <p>For one person, portraits {SESSIONS.portraits.from ? `are $${SESSIONS.portraits.from} and ` : ""}book online today.</p>
            </div>
          ) : (
            <div className="cq">
              <div role="group" aria-label="What are you planning?">
                <span className="lbl mute">What are you planning?</span>
                <Kinds
                  picked={kind}
                  onPick={(k) => {
                    setKind(k === kind ? null : k);
                    if (!seen.includes(k)) setSeen([...seen, k]);
                  }}
                />
              </div>
              {priced ? (
                <p className="cq-priced">Set price{priced.from ? `, from $${priced.from}` : ""}. Books online, no call needed.</p>
              ) : (
                <>
                  <div role="group" aria-label="Budget" data-private="">
                    <span className="lbl mute">Budget</span>
                    <div className="cq-amt">
                      <b className={budget === null ? "mute" : undefined}>
                        <Amount value={budget} />
                      </b>
                      <button
                        type="button"
                        className="lbl"
                        aria-pressed={budget === NOT_SURE}
                        onClick={() => setBudget(budget === NOT_SURE ? null : NOT_SURE)}
                      >
                        {NOT_SURE}
                      </button>
                    </div>
                    <Dial value={budget} onSet={setBudget} />
                  </div>
                  <Whens month={month} picked={when} onPick={(w) => setWhen(w === when ? null : w)} />
                </>
              )}
            </div>
          )
        }
        bar={
          poor ? (
            <>
              <button type="button" className="btn" onClick={back}>
                Change my answers
              </button>
              <Link
                className="btn"
                href="/contact/form"
                prefetch={false}
                // in this tab's memory: a budget never goes in a URL
                onClick={() => handAnswers(poor)}
              >
                Write to me instead
              </Link>
              <Link className="btn fill" href="/book/portraits" prefetch={false}>
                Book portraits
              </Link>
            </>
          ) : (
            <>
              <p className="lbl mute f-hint" role="status">
                {priced ? "No questions to answer" : left ? `${left} left` : "All set"}
              </p>
              {priced ? (
                <Link className="btn fill" href={`/book/${slug}`} prefetch={false}>
                  Book {priced.name.toLowerCase()}
                </Link>
              ) : (
                <button
                  type="button"
                  className="btn fill"
                  disabled={!answers}
                  onClick={() => answers && go(fits(answers.kind, budget === NOT_SURE ? null : budget) ? "times" : "poor")}
                >
                  Continue
                </button>
              )}
            </>
          )
        }
      />
    );
  }
  return (
    <div ref={root} className="contents">
      {page}
    </div>
  );
}

/* ── the stage, in the browser's history ──
   Going on adds one entry (state only, no URL), so the browser's Back returns to the questions as it steps back through
   the calendar's own steps (`useStepHistory`, picker/use-picker.tsx), whose entries sit on top of this one. */
type Mark = { cq?: Stage; cf?: string; bk?: string };
function useStage(root: React.RefObject<HTMLDivElement | null>) {
  const [id] = React.useState(() => Math.random().toString(36).slice(2));
  const [stage, setStage] = React.useState<Stage>("ask");
  const pushed = React.useRef(false);
  const mine = React.useCallback(
    (state: unknown): Mark | undefined => ((state as Mark | null)?.cf === id ? (state as Mark) : undefined),
    [id],
  );
  React.useEffect(() => {
    const pop = (e: PopStateEvent) => {
      const to = mine(e.state)?.cq;
      // booked is final: Back leaves the page
      if (root.current?.querySelector(".rail li:last-child.cur")) return void (!to && pushed.current && history.back());
      // a send under way finishes first
      if (root.current?.querySelector("form [type=submit]:disabled")) return;
      setStage(to ?? "ask");
    };
    addEventListener("popstate", pop);
    const path = location.pathname;
    return () => {
      removeEventListener("popstate", pop);
      if (!pushed.current) return;
      // Gone with the entry still there (the call card closed): taken back, after the calendar has taken back its own.
      setTimeout(() => {
        const at = mine(history.state);
        if (!at || location.pathname !== path) return;
        if (at.bk) addEventListener("popstate", () => history.back(), { once: true });
        else history.back();
      });
    };
  }, [mine, root]);

  /* Each stage opens at its top with its heading focused, as the calendar's own steps do. */
  const was = React.useRef(stage);
  React.useLayoutEffect(() => {
    if (was.current === stage) return;
    was.current = stage;
    const h = root.current?.querySelector<HTMLElement>(":is(h1,h2)");
    if (!h) return;
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
    const top = root.current?.querySelector(".rail") ?? h;
    if (top.getBoundingClientRect().top < 64) top.scrollIntoView({ block: "start" });
  }, [stage, root]);

  return {
    stage,
    go: (to: Stage) => {
      history.pushState({ ...history.state, bk: undefined, cq: to, cf: id }, "");
      pushed.current = true;
      setStage(to);
    },
    back: () => {
      const at = mine(history.state);
      if (at && !at.bk) history.back();
      else setStage("ask");
    },
  };
}

function Kinds({ picked, onPick }: { picked: Kind | null; onPick: (k: Kind) => void }) {
  const row = React.useRef<HTMLDivElement>(null);
  // Back from the calendar: the phone's row opens on the tile picked before.
  React.useLayoutEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (on) row.current!.scrollLeft = on.offsetLeft - 16;
  }, []);
  // A finger and a trackpad scroll the row themselves; a mouse drags it, and the drag's own click picks nothing.
  const drag = React.useRef<{ x: number; left: number; moved: boolean } | null>(null);
  return (
    <div
      ref={row}
      className="cq-kinds"
      data-lenis-prevent
      onPointerDown={(e) => {
        drag.current = e.pointerType === "mouse" && !e.button ? { x: e.clientX, left: e.currentTarget.scrollLeft, moved: false } : null;
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !e.buttons) return;
        const by = e.clientX - d.x;
        if (!d.moved && Math.abs(by) < 6) return;
        // held from here on, so the drag goes on outside the row
        if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId);
        d.moved = true;
        e.currentTarget.scrollLeft = d.left - by;
      }}
      onClickCapture={(e) => {
        // a key press is a click too, with no pointer before it
        if (drag.current?.moved && e.detail) e.stopPropagation();
        drag.current = null;
      }}
    >
      {KINDS.map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={k === picked}
          onClick={(e) => {
            onPick(k);
            // to the middle, so a cut tile comes in whole and the next ones show
            const r = row.current!;
            const left = e.currentTarget.offsetLeft - r.offsetLeft - (r.clientWidth - e.currentTarget.offsetWidth) / 2;
            r.scrollTo?.({ left, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
          }}
        >
          <Image src={PHOTO[k]} alt="" fill sizes="(max-width: 800px) 138px, 240px" loading="eager" draggable={false} />
          <b>{k}</b>
        </button>
      ))}
    </div>
  );
}

const said = (v: Budget) => (v === null ? "Slide to set" : v === NOT_SURE ? "Open" : money(v));
/** One place of the amount, and what it last rolled from. `n` counts its rolls, so a new one starts over. */
type Place = { now: string; was?: string; up?: boolean; n: number };
const places = (v: Budget): Place[] => (typeof v === "number" ? [...said(v).replace("+", "")] : [said(v)]).map((now) => ({ now, n: 0 }));

/** The amount rolls as it changes: only the places that changed, up for more and down for less, and the old ones blur
    out. A place still rolling from the last stop is left to finish. Words are swapped in place. */
function Amount({ value }: { value: Budget }) {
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
const MARKS = [1000, 2000, 5000, 10000, 15000, 20000];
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
function Dial({ value, onSet }: { value: Budget; onSet: (n: number) => void }) {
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

function Whens({ month, picked, onPick }: { month: string; picked: When | null; onPick: (w: When) => void }) {
  // The page is prerendered, so the month is only right here: the cells keep their size without it until then.
  const here = React.useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const names = here ? [monthName(month, 0), monthName(month, 1), `${monthName(month, 2)}...`, "Open"] : [];
  return (
    <div role="group" aria-label="When">
      <span className="lbl mute">When</span>
      <div className="cq-when">
        {WHENS.map((w, i) => (
          <button key={w} type="button" aria-pressed={w === picked} onClick={() => onPick(w)}>
            <span className="lbl">{w}</span> <b>{names[i] ?? "\u00a0"}</b>
          </button>
        ))}
      </div>
    </div>
  );
}
