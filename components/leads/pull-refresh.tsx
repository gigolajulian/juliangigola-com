"use client";

/* ── pull to refresh, and the ↻ on the title line ────────────────
 * Touch only (iPhone, iPad): at the top of the desk a finger pulled down drags
 * the page with growing resistance, and a thin ring fills in the gap above it,
 * full at `ARM`, with one line under it ("Pull to check mail", then "Release to
 * check"). Released past ARM, the page holds while the reload runs and the ring
 * turns ("Checking hello@ and Stripe"), then the line says what came in, by
 * name, held briefly before the page springs back. Released short, it springs
 * back at once. A mouse wheel or trackpad never pulls: on a PC the ↻ button on
 * the title line (`RefreshButton`) does the same check and says the result in a
 * line under the title. The drag writes styles straight to the elements, so a
 * pull never re-renders the desk. Reduced motion: no spring, no spin; the text
 * still updates.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { TZ } from "@/lib/time-zone";

/** Pull (after resistance) at which a release refreshes. */
export const ARM = 64;
/** Where the page holds while the reload runs. */
const HOLD = 52;
/** The most the page moves, however far the finger goes. */
const MAX = 140;
const SPRING = "transform 420ms cubic-bezier(.2,.9,.25,1)";
const TEAL = "oklch(.72 .095 195)";
const RING = 22;
const R = (RING - 2) / 2;
const ARC = 2 * Math.PI * R;
/** How long the result line holds before the page springs back: a little longer when nothing came in. */
const HOLD_MS = 900;
const HOLD_NOTHING_MS = 1300;

/** The page's offset for a finger `d` px down: one to one at first, then slower, never past MAX. */
export const resist = (d: number) => (d <= 0 ? 0 : MAX * (1 - Math.exp(-d / MAX)));
/** How full the ring is for a pull: 0 to 1, full at ARM. */
export const ringFor = (off: number) => Math.max(0, Math.min(1, off / ARM));

const clock = (ms: number) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(ms);
/** What a check found: the new rows by name ("2 new · Maya R., Ana W."), or since when nothing has. */
export function refreshLine(added: { name?: string; email: string }[], since: number | null): string {
  if (!added.length) return since ? `Nothing new since ${clock(since)}` : "Nothing new";
  const names = added.map((l) => l.name || l.email);
  return `${added.length} new · ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}`;
}
export const isNothing = (line: string) => line.startsWith("Nothing new");

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Whether nothing between the touched element and the page is scrolled down: only then is a pull a refresh. */
const atTop = (el: Element | null) => {
  for (; el; el = el.parentElement) if (el.scrollTop > 0) return false;
  return true;
};

/** The desk's check, shared by the pull and the ↻ button: `run` reloads and resolves with the result line. */
export type Refresh = { run: (note?: boolean) => Promise<string>; checking: boolean; note: string | null };
export const RefreshContext = React.createContext<Refresh | null>(null);

const SPIN = "@keyframes jg-pull-spin{to{transform:rotate(360deg)}}";

function Ring({ spin, svg }: { spin: boolean; svg?: React.Ref<SVGSVGElement> }) {
  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${RING} ${RING}`}
      width={RING}
      height={RING}
      aria-hidden
      style={{ animation: spin && !reduced() ? "jg-pull-spin 0.7s linear infinite" : undefined }}
    >
      <circle cx={RING / 2} cy={RING / 2} r={R} fill="none" stroke="#26262b" strokeWidth={2} />
      <circle
        cx={RING / 2}
        cy={RING / 2}
        r={R}
        fill="none"
        stroke={TEAL}
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray={ARC}
        // the arc starts at 12 o'clock; full while checking, a quarter gap so the turn reads
        strokeDashoffset={spin ? ARC * 0.25 : ARC}
        transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
      />
    </svg>
  );
}

/**
 * The desk's page with pull to refresh around it. `enabled` is read as each touch starts (off with a lead open,
 * which may hold typing). The check itself comes from `RefreshContext`.
 */
/** The peek or a sheet (a modal dialog) is up: a drag there is never a pull of the page under it. */
const overlay = () => !!document.querySelector(".jg-peek, dialog[open]");

export function PullRefresh({ enabled, children }: { enabled: React.RefObject<boolean>; children: React.ReactNode }) {
  const refresh = React.useContext(RefreshContext);
  const page = React.useRef<HTMLDivElement>(null);
  const top = React.useRef<HTMLDivElement>(null);
  const svg = React.useRef<SVGSVGElement>(null);
  const [line, setLine] = React.useState("Pull to check mail");
  const [spinning, setSpinning] = React.useState(false);
  const busy = React.useRef(false);

  React.useEffect(() => {
    let x0 = 0,
      y0 = -1,
      off = 0,
      armed = false;
    const draw = (o: number, animate: boolean) => {
      off = o;
      const p = page.current,
        t = top.current;
      if (!p || !t) return;
      const move = animate && !reduced() ? SPRING : "none";
      p.style.transition = move;
      t.style.transition = move === "none" ? "none" : `${SPRING}, opacity 200ms`;
      // No transform at rest: a transformed page would hold the desk's fixed sheets and menus inside it.
      p.style.transform = o > 0 ? `translate3d(0,${o}px,0)` : "";
      t.style.transform = `translate3d(-50%,${Math.max(0, o / 2 - 22)}px,0)`;
      t.style.opacity = String(Math.min(1, o / 24));
      const arc = svg.current?.querySelectorAll("circle")[1];
      if (arc && !busy.current) arc.style.strokeDashoffset = String(ARC * (1 - ringFor(o)));
      if (!busy.current && armed !== o >= ARM) {
        armed = o >= ARM;
        setLine(armed ? "Release to check" : "Pull to check mail");
        if (armed && "vibrate" in navigator) navigator.vibrate(8);
      }
    };
    const start = (e: TouchEvent) => {
      if (busy.current) return;
      y0 = enabled.current && e.touches.length === 1 && !overlay() && atTop(e.target as Element) ? e.touches[0].clientY : -1;
      x0 = e.touches[0].clientX;
    };
    const move = (e: TouchEvent) => {
      if (y0 < 0) return;
      // A hold that opened the peek, or a slide onto one of its actions that opened a sheet: the finger is theirs now.
      if (overlay()) {
        y0 = -1;
        if (off) draw(0, true);
        return;
      }
      const d = e.touches[0].clientY - y0;
      // A sideways swipe (the week strip, a tab row, the edge back) is not a pull; nor is a scroll up.
      if (Math.abs(e.touches[0].clientX - x0) > Math.max(24, d) || (d < 0 && off === 0)) {
        y0 = -1;
        if (off) draw(0, true);
        return;
      }
      // While pulling, the scroll area under the finger must not bounce on its own as well.
      if (d > 0 && e.cancelable) e.preventDefault();
      draw(resist(d), false);
    };
    // Past the line: hold while the check runs, say what it found, hold that briefly, then spring back.
    const release = () => {
      if (off < ARM || !refresh) return draw(0, true);
      busy.current = true;
      const arc = svg.current?.querySelectorAll("circle")[1];
      if (arc) arc.style.strokeDashoffset = String(ARC * 0.25);
      setSpinning(true);
      setLine("Checking hello@ and Stripe");
      draw(HOLD, true);
      refresh
        .run(false)
        .catch(() => "Did not load. Pull again.")
        .then((result) => {
          // the ring closes on the result
          if (arc) arc.style.strokeDashoffset = "0";
          setSpinning(false);
          setLine(result);
          setTimeout(
            () => {
              busy.current = false;
              armed = false;
              draw(0, true);
              setLine("Pull to check mail");
            },
            isNothing(result) ? HOLD_NOTHING_MS : HOLD_MS,
          );
        });
    };
    const end = (e: TouchEvent) => {
      if (y0 < 0) return;
      y0 = -1;
      if (e.type === "touchend") release();
      else draw(0, true);
    };
    addEventListener("touchstart", start, { passive: true });
    addEventListener("touchmove", move, { passive: false });
    addEventListener("touchend", end);
    addEventListener("touchcancel", end);
    return () => {
      removeEventListener("touchstart", start);
      removeEventListener("touchmove", move);
      removeEventListener("touchend", end);
      removeEventListener("touchcancel", end);
    };
  }, [refresh, enabled]);

  return (
    <div style={{ position: "relative", height: "100%", overflow: "hidden" }}>
      <div
        ref={top}
        style={{
          position: "absolute",
          zIndex: 5,
          top: 0,
          left: "50%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 4,
          opacity: 0,
          pointerEvents: "none",
        }}
      >
        <Ring spin={spinning} svg={svg} />
        <span aria-live="polite" style={{ font: "11px/1.3 var(--font-mono), monospace", color: "#8b8e96", whiteSpace: "nowrap" }}>
          {line}
        </span>
        <style>{SPIN}</style>
      </div>
      <div ref={page} style={{ height: "100%" }}>
        {children}
      </div>
    </div>
  );
}

/** The ↻ on a desk screen's title line: the same check as the pull, turning while it runs. */
export function RefreshButton() {
  const r = React.useContext(RefreshContext);
  if (!r) return null;
  return (
    <>
      <Button
        label="Refresh"
        isIconOnly
        variant="ghost"
        size="sm"
        isDisabled={r.checking}
        onClick={() => void r.run()}
        icon={
          <span
            aria-hidden
            style={{ display: "inline-block", animation: r.checking && !reduced() ? "jg-pull-spin 0.7s linear infinite" : undefined }}
          >
            ↻
          </span>
        }
      />
      <style>{SPIN}</style>
    </>
  );
}

/** The ↻'s result, one line under the title. */
export function RefreshNote() {
  const r = React.useContext(RefreshContext);
  if (!r?.note && !r?.checking) return null;
  return (
    <Text type="code" size="xsm" color="secondary" aria-live="polite">
      {r.checking ? "Checking hello@ and Stripe" : r.note}
    </Text>
  );
}
