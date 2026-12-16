"use client";

/* ── hold a lead row: the peek (lib/flags/leadsios.ts) ────────────
 * A finger held PEEK.holdMs on a row lifts a card out of it: the lead's name, next step and last contact in two lines each, its
 * stage out of nine, what is paid and owed, with the menu under it (Write reply, Call, Move stage, Open). The finger need
 * not lift: slide it onto an action and let go. Astryx's `useMenuPress` is that press model (hold, tracking by pointer id,
 * the row under the release acts, the click that follows is swallowed). The card itself, its backdrop and the row-to-card
 * spring are drawn here, since Astryx's ContextMenu has no slot for a preview card. A mouse right-click opens it too.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { createPortal } from "react-dom";
import { useMenuPress } from "@astryxdesign/core/hooks";
import { useHoverCard } from "@astryxdesign/core/HoverCard";
import { WordFit } from "@/components/leads/word-fit";
import { glyph } from "@/components/desk/chrome";
import { DESK_HOVER } from "@/lib/flags/deskhover";
import { ago, deskCall, nextStep, now } from "@/lib/leads/lead-desk";
import { leadView } from "@/lib/leads/lead-view";
import { usdTrim } from "@/lib/leads/invoice";
import { STAGES, shootTag, type Lead, type LeadSummary } from "@/lib/leads/leads";
import { audioTick, canVibrate, hapticVariant, primeHaptic, switchTick, tick } from "@/lib/haptic";
import { frameDt, RESPONSE, stepSpring } from "@/lib/motion/spring";

/** Every timing of the hold and the open, in one place to tune. */
export const PEEK = {
  /** A finger held this long on a row opens the peek (was 500). */
  holdMs: 350,
  /** A finger that moves further than this, px, is a scroll or a swipe: the hold is off and the row springs back. */
  cancelPx: 10,
  /** The row under a held finger, from touch-down: its scale (left out under reduced motion) and its opacity. */
  pressScale: 0.97,
  pressDim: 0.82,
  /** The press in and the let-go, ms, and their curves. */
  pressMs: 200,
  releaseMs: 320,
  pressEase: "cubic-bezier(.2,.8,.2,1)",
  releaseEase: "cubic-bezier(.34,1.4,.64,1)",
  /** The open spring: response, seconds, and damping. 0.17 / 0.9 stops in about 200 ms with no overshoot. */
  openResponse: 0.17,
  openDamping: 0.9,
  /** The close spring: response and damping. 0.1 / 1 stops in about 150 ms. */
  closeResponse: 0.1,
  closeDamping: 1,
} as const;

/** The springs before Julian's "too slow" (2026-12-15): open stopped at about 420 ms, close at about 620 ms. Swap in to compare. */
export const PEEK_WAS = { openResponse: 0.3, openDamping: 0.78, closeResponse: 0.42, closeDamping: 1 } as const;

export type PeekAct = "reply" | "call" | "move" | "open";

/** The desk's answer to a peek action; a row outside the iPhone desk has none and shows no peek. */
export const PeekCtx = React.createContext<((a: PeekAct, l: LeadSummary) => void) | null>(null);

const ROAD = STAGES.filter((s) => s !== "Lost");
const ReplyGlyph = glyph(<path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 6 6v4" />);
const PhoneGlyph = glyph(<path d="M5 3h3.5l1.5 4.5-2 1.5a12 12 0 0 0 7 7l1.5-2 4.5 1.5V19a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2z" />);
const MoveGlyph = glyph(<path d="M4 7h13l-3-3M20 17H7l3 3" />);
const OpenGlyph = glyph(
  <>
    <path d="M14 4h6v6M20 4l-9 9" />
    <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </>,
);

const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** The card's spring, progress 0 to 1, on lib/motion/spring.ts. `response` is the period in seconds: lib/motion/spring.ts's own is 0.42, a shorter one steps the same spring faster. */
function run(from: number, to: number, zeta: number, upd: (p: number) => void, done?: () => void, response = RESPONSE) {
  if (calm() || from === to) {
    upd(to);
    done?.();
    return () => {};
  }
  let s = { x: from, v: 0 };
  let prev = 0;
  let id = 0;
  const tick = (t: number) => {
    s = stepSpring(s, to, zeta, (frameDt(t, prev) * RESPONSE) / response);
    prev = t;
    if (Math.abs(s.x - to) < 0.002 && Math.abs(s.v) < 0.02) {
      upd(to);
      done?.();
      return;
    }
    upd(s.x);
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}

const pkLabel: React.CSSProperties = { font: "400 12px var(--font-family-code)", color: "var(--color-text-secondary)", margin: "14px 0 3px" };
const pkText: React.CSSProperties = { margin: 0, fontSize: 15, lineHeight: 1.4 };

/** The lead's full record, read for the peek's money line and phone. `null` inside means the read failed. */
function usePeekLead(l: LeadSummary) {
  const [full, setFull] = React.useState<{ lead: Lead | null } | null>(null);
  React.useEffect(() => {
    let live = true;
    // Reading the lead marks nothing seen: the lead page does that when it opens.
    deskCall<{ lead: Lead }>({ path: `?id=${encodeURIComponent(l.id ?? "")}` })
      .then((o) => live && setFull({ lead: o.lead }))
      .catch(() => live && setFull({ lead: null }));
    return () => {
      live = false;
    };
  }, [l.id]);
  return full;
}

/** What the peek card says (name, stage road, next step, last contact, money), shared by the phone's held card and the desktop's hover card. `moreRef` is the part that fades in after the name. */
function PeekBody({ l, full, moreRef }: { l: LeadSummary; full: { lead: Lead | null } | null; moreRef?: React.Ref<HTMLDivElement> }) {
  const view = full?.lead ? leadView(full.lead, l, [], now()) : null;
  const paid = view?.invoiced != null ? view.invoiced - (view.owed ?? 0) : 0;
  const step = nextStep(l) ?? "Waiting on them";
  const heard = l.mail ? `${l.mail.in ? "They wrote" : "You wrote"} ${ago(l.mail.at)} ago${l.mail.in && l.snippet ? `: ${l.snippet}` : ""}` : `Last heard ${ago(l.lastAt)} ago`;
  const lost = l.stage === "Lost";
  const at9 = ROAD.indexOf(l.stage as (typeof ROAD)[number]);
  const money =
    view?.invoiced != null
      ? { a: `${usdTrim(paid)} paid`, b: `${usdTrim(view.owed ?? 0)} owed`, pct: (paid / view.invoiced) * 100 }
      : l.paid
        ? { a: "Deposit paid", b: l.quote ? `Quoted ${usdTrim(l.quote)}` : "", pct: 0 }
        : { a: l.quote ? `Quoted ${usdTrim(l.quote)}` : "Nothing billed", b: "", pct: 0 };
  return (
    <>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        <span
          aria-hidden="true"
          style={{ width: 8, height: 8, borderRadius: "50%", marginTop: 8, flex: "none", background: l.unread ? "var(--color-accent)" : "var(--color-text-secondary)", opacity: l.unread ? 1 : 0.5 }}
        />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 19, fontWeight: 600, lineHeight: 1.25 }}>
            <WordFit text={l.name || l.email} lines={2} />
          </div>
          <div style={{ font: "400 13px var(--font-family-code)", color: "var(--color-text-secondary)", marginTop: 2 }}>
            {[l.kind ? shootTag(l.kind) : null, l.stage].filter(Boolean).join(" · ")}
          </div>
        </div>
      </div>
      <div ref={moreRef}>
        <div style={{ display: "flex", gap: 3, margin: "14px 0 0" }} aria-hidden="true">
          {ROAD.map((s, i) => (
            <i
              key={s}
              style={{
                flex: 1,
                height: 4,
                borderRadius: 2,
                background: lost ? "color-mix(in oklab, var(--color-text-error, #d4493f) 40%, var(--color-background-muted))" : i <= at9 ? "var(--color-accent)" : "var(--color-background-muted)",
              }}
            />
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", font: "400 12px var(--font-family-code)", color: "var(--color-text-secondary)", marginTop: 6 }}>
          <span>{lost ? "Lost" : `Step ${at9 + 1} of ${ROAD.length}`}</span>
          <span>{l.stage}</span>
        </div>
        <div style={pkLabel}>Your next step</div>
        <p style={pkText}>
          <WordFit text={step} lines={2} />
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.2fr) minmax(0,1fr)", gap: 14 }}>
          <div>
            <div style={pkLabel}>Last contact</div>
            <p style={{ ...pkText, fontSize: 14.5 }}>
              <WordFit text={heard} lines={2} />
            </p>
          </div>
          <div>
            <div style={pkLabel}>Money</div>
            <p style={{ ...pkText, fontSize: 14.5, font: "400 14.5px/1.4 var(--font-family-code)" }}>
              {money.a}
              {money.b ? (
                <>
                  <br />
                  {money.b}
                </>
              ) : null}
            </p>
            {money.pct ? (
              <div style={{ height: 4, borderRadius: 2, background: "var(--color-background-muted)", overflow: "hidden", marginTop: 10 }}>
                <i style={{ display: "block", height: "100%", width: `${money.pct}%`, background: "var(--color-accent)" }} />
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}

/** The card, its backdrop and the menu, over the whole screen. `src` is the row it lifts from. */
export function PeekLayer({
  l,
  src,
  menuRef,
  menuProps,
  finished,
  act,
  close,
}: {
  l: LeadSummary;
  src: DOMRect;
  menuRef: React.RefObject<HTMLDivElement | null>;
  menuProps: object;
  /** The finger is up: a tap on the card opens the lead and one on the backdrop closes. */
  finished: boolean;
  act: (a: PeekAct) => void;
  close: () => void;
}) {
  const bd = React.useRef<HTMLDivElement>(null);
  const pc = React.useRef<HTMLDivElement>(null);
  const more = React.useRef<HTMLDivElement>(null);
  const set = React.useRef<(p: number) => void>(() => {});
  const at = React.useRef({ p: 0, stop: () => {} });
  const full = usePeekLead(l);

  // Open: the card grows out of the row (its place and width, only the row's height showing) while the rest fades in.
  React.useLayoutEffect(() => {
    const card = pc.current;
    const back = bd.current;
    const menu = menuRef.current;
    const rest = more.current;
    if (!card || !back || !menu || !rest) return;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const cw = W - 32;
    card.style.width = `${cw}px`;
    const ch = card.offsetHeight;
    const mh = menu.offsetHeight;
    const top = Math.max(68, Math.min((H - ch - 12 - mh) / 2, H - ch - 12 - mh - 40));
    card.style.top = `${top}px`;
    menu.style.top = `${top + ch + 12}px`;
    const dy = src.top - top;
    const cut = Math.max(0, ch - src.height);
    const sx = src.width / cw;
    set.current = (p) => {
      const q = clamp(p);
      at.current.p = p;
      back.style.opacity = String(q);
      card.style.transform = `translate3d(${(src.left - 16) * (1 - p)}px,${dy * (1 - p)}px,0) scale(${sx + (1 - sx) * p})`;
      card.style.clipPath = `inset(0 0 ${cut * (1 - q)}px 0 round 14px)`;
      rest.style.opacity = String(clamp((p - 0.25) / 0.5));
      menu.style.opacity = String(clamp((p - 0.2) / 0.8));
      menu.style.transform = `scale(${0.55 + 0.45 * p})`;
    };
    set.current(0);
    at.current.stop = run(0, 1, PEEK.openDamping, (p) => set.current(p), undefined, PEEK.openResponse);
    return () => at.current.stop();
    // The first frame only: the card's place is measured once, as the mock did.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Closing: the card settles back into its row, then the layer goes.
  const closing = React.useRef(false);
  const leave = React.useCallback(
    (then?: () => void) => {
      if (closing.current) return;
      closing.current = true;
      at.current.stop();
      at.current.stop = run(at.current.p, 0, PEEK.closeDamping, (p) => set.current(p), () => (close(), then?.()), PEEK.closeResponse);
    },
    [close],
  );
  const pick = (a: PeekAct) => {
    act(a);
    if (!closing.current) leave();
  };
  React.useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && leave();
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [leave]);

  const phone = full?.lead?.phone || (l.email.startsWith("tel:") ? l.email.slice(4) : "");

  const item = (a: PeekAct, label: string, sub: string | undefined, Icon: ReturnType<typeof glyph>, o: { gap?: boolean; off?: boolean } = {}) => (
    <button
      key={a}
      type="button"
      role="menuitem"
      {...(o.off ? { "aria-disabled": true } : { "data-peek-item": a })}
      onClick={() => !o.off && pick(a)}
      style={{
        display: "flex",
        width: "100%",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        minHeight: 46,
        padding: "8px 16px",
        border: 0,
        borderTop: o.gap ? "8px solid color-mix(in oklab, var(--color-background-body) 55%, transparent)" : "0.5px solid var(--color-border)",
        background: "none",
        color: o.off ? "var(--color-text-secondary)" : "var(--color-text-primary)",
        font: "inherit",
        fontSize: 17,
        textAlign: "left",
        touchAction: "none",
      }}
    >
      <span>
        {label}
        {sub ? <small style={{ display: "block", font: "400 12px var(--font-family-code)", color: "var(--color-text-secondary)", marginTop: 1 }}>{sub}</small> : null}
      </span>
      <Icon width={20} height={20} aria-hidden="true" />
    </button>
  );

  const layer = (
    <div className="jg-peek" style={{ position: "fixed", inset: 0, zIndex: 60 }}>
      <style>{".jg-peek-bd{background:color-mix(in oklab,oklch(.145 .003 70) 72%,transparent)}@media (prefers-color-scheme:light){.jg-peek-bd{background:color-mix(in oklab,oklch(.945 .003 250) 72%,transparent)}}.jg-peek [data-peek-item]:focus{outline:0}.jg-peek [data-hi]{background:color-mix(in oklab,var(--color-text-primary) 14%,transparent)!important}"}</style>
      <div
        ref={bd}
        className="jg-peek-bd"
        onClick={() => finished && leave()}
        style={{
          position: "absolute",
          inset: 0,
          opacity: 0,
          backdropFilter: "blur(16px) saturate(1.2)",
          WebkitBackdropFilter: "blur(16px) saturate(1.2)",
        }}
      />
      <div
        ref={pc}
        role="dialog"
        aria-label="Lead preview"
        onClick={() => finished && pick("open")}
        style={{
          position: "absolute",
          left: 16,
          borderRadius: 14,
          background: "var(--color-background-card, var(--color-background-surface))",
          padding: 16,
          transformOrigin: "0 0",
          boxShadow: "0 20px 50px -20px rgba(0,0,0,.65)",
          color: "var(--color-text-primary)",
          font: "400 16px/1.45 var(--font-family-body)",
          cursor: "pointer",
        }}
      >
        <PeekBody l={l} full={full} moreRef={more} />
      </div>
      <div
        ref={menuRef}
        role="menu"
        aria-label="Lead actions"
        {...menuProps}
        style={{
          position: "absolute",
          left: 16,
          width: 254,
          borderRadius: 14,
          overflow: "hidden",
          transformOrigin: "20px 0",
          background: "color-mix(in oklab, var(--color-background-card, var(--color-background-surface)) 97%, transparent)",
          backdropFilter: "blur(30px)",
          WebkitBackdropFilter: "blur(30px)",
          boxShadow: "0 20px 50px -20px rgba(0,0,0,.6)",
        }}
      >
        {item("reply", "Write reply", undefined, ReplyGlyph)}
        {item("call", "Call", full && !phone ? "No number" : phone || undefined, PhoneGlyph, { off: !!full && !phone })}
        {item("move", "Move stage", `Now ${l.stage}`, MoveGlyph)}
        {item("open", "Open", undefined, OpenGlyph, { gap: true })}
      </div>
    </div>
  );
  const root = document.querySelector("[data-astryx-desk]") ?? document.body;
  return createPortal(layer, root);
}

/**
 * The hold, for one row: `row` goes on the list item (its ref and pointer props), `layer` is drawn beside it.
 * A finger or pen holds PEEK.holdMs; the row presses in from touch-down. A mouse never holds, it right-clicks. `act` gets the chosen action.
 */
export function usePeek(l: LeadSummary, act: (a: PeekAct, l: LeadSummary) => void) {
  const rowRef = React.useRef<HTMLLIElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = React.useState<{ src: DOMRect; held: boolean } | null>(null);
  // a finger is down on the row and has not drifted: the row is pressed in
  const [hold, setHold] = React.useState(false);
  const from = React.useRef<[number, number] | null>(null);
  const stopHold = () => {
    from.current = null;
    setHold(false);
  };
  const press = useMenuPress({
    menuRef,
    itemSelector: "[data-peek-item]",
    longPressDelayMs: PEEK.holdMs,
    // the row under the finger lights; Astryx's default would only move focus
    onHighlight: (r) => {
      menuRef.current?.querySelectorAll("[data-hi]").forEach((e) => e.removeAttribute("data-hi"));
      r?.setAttribute("data-hi", "");
      r?.focus({ preventScroll: true });
    },
    onTriggerPress: (type) => {
      if (type === "mouse" || !rowRef.current) return false;
      stopHold();
      setOpen({ src: rowRef.current.getBoundingClientRect(), held: true });
      if (canVibrate()) tick();
      else if (hapticVariant() === 5) audioTick();
      // iOS plays the switch haptic only inside a touch event, never from this timer: it plays when the finger lifts.
      // Variant 4 is the visible switch in Setup; a lead row has none, so here it acts as 2.
      else if (hapticVariant() !== 1) {
        const lift = () => {
          document.removeEventListener("touchend", lift);
          document.removeEventListener("touchcancel", lift);
          switchTick();
        };
        document.addEventListener("touchend", lift);
        document.addEventListener("touchcancel", lift);
      }
      return true;
    },
    onActivate: (row) => {
      // the finger's release on an action: the same path as a tap
      setOpen((o) => o && { ...o, held: false });
      row.click();
    },
  });
  // the hidden switch exists before the first touch (iOS)
  React.useEffect(primeHaptic, []);
  // The finger lifts off anywhere but an action: the card stays, and now a tap on it opens the lead and a tap outside closes it.
  const held = !!open?.held;
  React.useEffect(() => {
    if (!held) return;
    const up = () => setOpen((o) => o && { ...o, held: false });
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    return () => {
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
    };
  }, [held]);
  // The row stays where it was while the peek is up, and is back when the peek closes.
  const row = {
    ref: rowRef,
    // iOS press feedback at touch-down (variants 1 and 3)
    onTouchStart: () => {
      if (!canVibrate() && [1, 3].includes(hapticVariant())) switchTick();
    },
    onPointerDown: (e: React.PointerEvent<HTMLLIElement>) => {
      if (e.pointerType === "mouse") return;
      from.current = [e.clientX, e.clientY];
      setHold(true);
      press.triggerProps.onPointerDown(e as React.PointerEvent<HTMLElement>);
    },
    onPointerMove: (e: React.PointerEvent<HTMLLIElement>) => {
      // a drag is a swipe or a scroll, not a hold
      if (from.current && Math.hypot(e.clientX - from.current[0], e.clientY - from.current[1]) > PEEK.cancelPx) {
        // Astryx lets a finger drift 13 px; the peek lets it drift cancelPx
        stopHold();
        press.cancel();
      }
    },
    onPointerUp: stopHold,
    onPointerCancel: stopHold,
    onContextMenu: (e: React.MouseEvent<HTMLLIElement>) => {
      press.triggerProps.onContextMenu(e as React.MouseEvent<HTMLElement>);
      // a mouse right-click opens it, with no finger to follow
      if (e.defaultPrevented || !rowRef.current) return;
      e.preventDefault();
      stopHold();
      setOpen({ src: rowRef.current.getBoundingClientRect(), held: false });
    },
    style: {
      WebkitTouchCallout: "none",
      WebkitUserSelect: "none",
      userSelect: "none",
      transform: hold && !calm() ? `scale(${PEEK.pressScale})` : undefined,
      opacity: hold ? PEEK.pressDim : undefined,
      transition: hold
        ? `transform ${PEEK.pressMs}ms ${PEEK.pressEase}, opacity ${PEEK.pressMs}ms ${PEEK.pressEase}`
        : `transform ${PEEK.releaseMs}ms ${PEEK.releaseEase}, opacity ${PEEK.releaseMs}ms ${PEEK.releaseEase}`,
      visibility: open ? ("hidden" as const) : undefined,
    },
  } as const;
  const layer = open ? (
    <PeekLayer
      l={l}
      src={open.src}
      menuRef={menuRef}
      menuProps={press.menuProps}
      finished={!open.held}
      act={(a) => act(a, l)}
      close={() => {
        press.cancel();
        setOpen(null);
      }}
    />
  ) : null;
  return { row, layer, clicked: press.isTriggerClickFromPress };
}

/* ── rest the mouse on a row: the desktop peek (lib/flags/deskhover.ts) ──
 * The same card as the phone's hold, without its menu, in Astryx's hover card beside the row. A pointer that can hover and is
 * fine (a mouse or trackpad) resting HOVER.delayMs opens it; leaving closes it after HOVER.graceMs, so moving onto the card
 * keeps it. Escape, a scroll or a press on the row close it. It stays shut while a button is down (a drag), while a menu or
 * dialog is open, and for a focused row (no open on focus). The hover card runs controlled: its own hover timers are off.
 * ─────────────────────────────────────────────────────────────── */

export const HOVER = {
  /** The pointer rests this long on a row before the card opens, ms. */
  delayMs: 500,
  /** The pointer may leave this long, ms, and cross to the card without it closing. */
  graceMs: 150,
  width: 340,
} as const;

const FINE = "(hover: hover) and (pointer: fine)";
const watchFine = (cb: () => void) => {
  const m = matchMedia(FINE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const finePointer = () => typeof matchMedia === "function" && matchMedia(FINE).matches;
/** A menu or a dialog is open: the card keeps out of its way. A closed <dialog> (the desk's search) still carries
    aria-modal, so a modal counts only outside a closed dialog (QA #2285). */
const covered = () =>
  !!document.querySelector('dialog[open],[role="menu"]') ||
  [...document.querySelectorAll('[aria-modal="true"]')].some((e) => !e.closest("dialog:not([open])"));

/** The card's fade: opacity only, and none under reduced motion. Written over Astryx's own slide and scale. */
const FADE = ".jg-hover-peek{animation:jg-hover-fade 150ms linear!important}@keyframes jg-hover-fade{from{opacity:0}to{opacity:1}}@media (prefers-reduced-motion:reduce){.jg-hover-peek{animation:none!important}}";

/**
 * The hover peek for one row: spread `row` on the list item, draw `layer` beside it. `enabled` is off where the phone's hold has the row.
 * `open` is the row's own tap, which a press on the card does too.
 */
export function useHoverPeek(l: LeadSummary, open: (l: LeadSummary) => void, enabled: boolean) {
  const fine = React.useSyncExternalStore(
    (cb) => (typeof matchMedia === "function" ? watchFine(cb) : () => {}),
    finePointer,
    () => false,
  );
  const [shown, setShown] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hide = React.useCallback(() => {
    clearTimeout(timer.current);
    setShown(false);
  }, []);
  const card = useHoverCard({ placement: "end", alignment: "start", isEnabled: false, isOpen: shown, onHide: hide, label: "Lead preview" });
  const on = DESK_HOVER && enabled && fine;
  const after = (ms: number, fn: () => void) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };
  React.useEffect(() => () => clearTimeout(timer.current), []);
  // a scroll under the card, or Escape, closes it
  React.useEffect(() => {
    if (!shown) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && hide();
    addEventListener("scroll", hide, { capture: true, passive: true });
    addEventListener("keydown", esc);
    return () => {
      removeEventListener("scroll", hide, { capture: true });
      removeEventListener("keydown", esc);
    };
  }, [shown, hide]);
  const row = {
    ref: card.ref,
    onMouseEnter: (e: React.MouseEvent) => {
      // a button already down is a drag coming through, not a rest
      if (!on || e.buttons) return;
      after(HOVER.delayMs, () => !covered() && setShown(true));
    },
    onMouseLeave: () => (shown ? after(HOVER.graceMs, hide) : clearTimeout(timer.current)),
    // a press is a click or the start of a drag: the card goes
    onPointerDown: hide,
  };
  const layer = on
    ? card.renderHoverCard(
        <div
          className="jg-hover-peek-body"
          role="presentation"
          onMouseEnter={() => clearTimeout(timer.current)}
          onMouseLeave={() => after(HOVER.graceMs, hide)}
          onClick={() => {
            hide();
            open(l);
          }}
          style={{ width: HOVER.width, cursor: "pointer", color: "var(--color-text-primary)", font: "400 16px/1.45 var(--font-family-body)" }}
        >
          <style>{FADE}</style>
          <HoverPeekBody l={l} />
        </div>,
        { className: "jg-hover-peek" },
      )
    : null;
  return { row, layer };
}

function HoverPeekBody({ l }: { l: LeadSummary }) {
  return <PeekBody l={l} full={usePeekLead(l)} />;
}
