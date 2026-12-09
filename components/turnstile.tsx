"use client";

/* ── Turnstile in the button (Julian's option 2, 2026-12-02) ─────────
 * On for everyone (2026-12-03): the real widget on the live site;
 * elsewhere Cloudflare's test keys, which always pass unseen, or always
 * ask with ?turnstile=2 (the flagged path). A normal visitor sees nothing:
 * the widget runs while the button sends. When Cloudflare wants a tap,
 * the button grows from its own edges into an opaque panel holding the
 * box (spring 500ms), and closes back into it (ease-out 400ms) once the
 * box passes. Reduced motion crossfades. The server side is lib/turnstile.ts.
 * ─────────────────────────────────────────────────────────────────── */

import * as React from "react";
import { createPortal, flushSync } from "react-dom";
import { qflag } from "@/lib/flags/query";
import { SITEKEY, TEST_SITEKEY, isLiveHost } from "@/lib/turnstile";

type Api = {
  render: (el: HTMLElement, o: Record<string, unknown>) => string;
  execute: (el: HTMLElement | string) => void;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Api;
  }
}

let script: Promise<Api | null> | null = null;
const load = () =>
  (script ??= new Promise((done) => {
    if (window.turnstile) return done(window.turnstile);
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => done(window.turnstile ?? null);
    s.onerror = () => ((script = null), done(null));
    // A script that never answers (a blocker, a dropped request) must not hold the button: after 8 s the form sends without a
    // token, and the live server answers with the email link (lib/leads/enquiry-action.ts).
    window.setTimeout(() => {
      if (!window.turnstile) script = null;
      done(window.turnstile ?? null);
    }, 8000);
    document.head.append(s);
  }));

/** What a check ended in: a token for the server, nothing (Turnstile off or broken: the server lets it through), or the visitor backed out. */
export type Check = { token?: string; cancel?: boolean };

type Shape = { left: number; top: number; width: number; from: string; fill: string };

export function useTurnstile() {
  // On for everyone (2026-12-03); ?turnstile=0 turns the widget off in one browser, and the live server then refuses the post.
  const on = !qflag("turnstile", "0");
  // the real widget on the live site (there ?turnstile=2 is the same as 1: Cloudflare decides who is flagged); the test
  // keys everywhere else, where 2 forces the box
  const sitekey =
    typeof location !== "undefined" && isLiveHost(location.hostname)
      ? SITEKEY
      : qflag("turnstile", "2")
        ? TEST_SITEKEY.flagged
        : TEST_SITEKEY.pass;
  const [phase, setPhase] = React.useState<"" | "open" | "closing">("");
  const [shape, setShape] = React.useState<Shape | null>(null);
  // where the panel lives: the body, or the bar Send is pinned in (a phone's sticky bar)
  const [host, setHost] = React.useState<HTMLElement | null>(null);
  const hostRef = React.useRef<HTMLElement | null>(null);
  const slot = React.useRef<HTMLDivElement | null>(null);
  const panel = React.useRef<HTMLDivElement | null>(null);
  const button = React.useRef<HTMLElement | null>(null);
  const widget = React.useRef<string | null>(null);
  const settle = React.useRef<((c: Check) => void) | null>(null);
  // the form given room under the panel while it is open
  const roomFor = React.useRef<HTMLFormElement | null>(null);
  const drawn = React.useRef("");
  const extra = React.useRef(0);
  // per press: did Cloudflare ask for a tap (the widget is rendered once, its callbacks read this)
  const asked = React.useRef(false);

  React.useEffect(() => {
    if (on) void load();
  }, [on]);

  /** The panel's box: it takes the place of the button's row (Back and Send) and grows down from that row's top edge,
   *  never up over the fields. `open`: about to show, so a panel that would run off the bottom first scrolls the page up. */
  const measure = React.useCallback((open = false) => {
    if (!button.current) return;
    const h = panel.current?.offsetHeight ?? 220;
    // Send in a bar pinned to the screen (a phone's sticky bar): the panel lives inside that bar, so the browser moves
    // the two together (an iOS bounce fires no scroll events), and grows up from the Send row (its bottom on the
    // row's), the same place stuck or not, needing no room. Anywhere else it sits in the page's own coordinates, so it
    // scrolls with the page itself, never a frame behind (Safari).
    const bar = hostRef.current;
    const pinned = !!bar;
    // The form makes room under the panel, so it never lies over what follows the form (the footer): the page grows,
    // and scrolls it into view below (Julian's pick A, 2026-12-02).
    // only for a panel showing (or about to): a press that passes without a tap leaves the form alone
    const room = !pinned && (open || roomFor.current) ? button.current.closest("form") : null;
    if (room) {
      // worked out against the form without the room it already has, so nothing is taken off first (which would pull
      // a page scrolled to its end back up); in viewport terms on both sides, so the same at any scroll
      const had = extra.current;
      const need = Math.max(
        0,
        Math.ceil(button.current.getBoundingClientRect().top + h + 24 - (room.getBoundingClientRect().bottom - had)),
      );
      if (need !== had) room.style.paddingBottom = `${parseFloat(getComputedStyle(room).paddingBottom) - had + need}px`;
      extra.current = need;
      roomFor.current = room;
    }
    let b = button.current.getBoundingClientRect();
    const over = b.top + h - (innerHeight - 16);
    if (open && !pinned && over > 0) {
      scrollBy({ top: over, behavior: "instant" });
      b = button.current!.getBoundingClientRect();
    }
    // the row is the button and what sits beside it (Back): from the first one's left edge to the button's right edge,
    // never off screen
    const at = b;
    const row = Math.min(
      b.left,
      ...[...(button.current!.parentElement?.children ?? [])]
        .map((c) => c.getBoundingClientRect())
        .filter((r) => r.width && r.top < at.bottom && r.bottom > at.top)
        .map((r) => r.left),
    );
    const width = Math.min(Math.max(b.right - row, 340), innerWidth - 32);
    // widened to the right while it stays inside the form, else to the left from the button's right edge
    const end = Math.min(innerWidth - 16, button.current!.closest("form")?.getBoundingClientRect().right ?? innerWidth);
    const left = Math.max(16, row + width <= end ? row : b.right - width);
    // the page cannot scroll far enough (a short page, a phone's sticky bar): it rises to stay on screen, and then to the
    // top of the field it would land in, so no field is cut in half
    // pinned: 1px past the row's bottom, so no device pixel of its edge shows under it (iPhone, after a bounce)
    let top = pinned ? b.bottom + 1 - h : Math.min(b.top, innerHeight - 16 - h);
    const form = button.current!.closest("form");
    if (!pinned && top < b.top && form)
      for (const l of form.querySelectorAll("label, fieldset")) {
        // a field is its label's wrapper (label and input together) where it has one
        const r = (l.parentElement && l.parentElement !== form ? l.parentElement : l).getBoundingClientRect();
        if (r.top < top && r.bottom > top) top = r.top;
      }
    const t = b.top - top;
    const l = b.left - left;
    // it starts as the button: the button's own fill, then turns to the panel's ground as it opens
    const fill = getComputedStyle(button.current!).backgroundColor;
    // in the bar's own box when pinned, else the page's
    const o = bar ? bar.getBoundingClientRect() : null;
    const dx = o ? -o.left - bar!.clientLeft : scrollX;
    const dy = o ? -o.top - bar!.clientTop : scrollY;
    setShape({ left: left + dx, top: top + dy, width, fill, from: `inset(${t}px ${width - l - b.width}px ${h - t - b.height}px ${l}px)` });
  }, []);

  const finish = React.useCallback((c: Check) => {
    const go = settle.current;
    settle.current = null;
    go?.(c);
  }, []);

  /** Closes the panel back into the button; the check then resolves, so the button's own feedback carries on. */
  const close = React.useCallback(
    (c: Check) => {
      if (!settle.current) return;
      setPhase("closing");
      const ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 200 : 400;
      // the room closes with the panel, so a page scrolled to its end settles down with it instead of dropping at once
      const room = roomFor.current;
      // off the books now, so a scroll during the close does not give the room back
      roomFor.current = null;
      // driven frame by frame from this one (a CSS transition started a few frames late in Safari, then dropped at once)
      const had = extra.current;
      if (room && had) {
        const base = parseFloat(getComputedStyle(room).paddingBottom) - had;
        const t0 = performance.now();
        const step = (now: number) => {
          const k = Math.min(1, (now - t0) / ms);
          room.style.paddingBottom = k < 1 ? `${base + had * (1 - k) ** 3}px` : "";
          if (k < 1) requestAnimationFrame(step);
        };
        step(t0);
      } else if (room) room.style.paddingBottom = "";
      window.setTimeout(() => {
        setPhase("");
        roomFor.current = null;
        extra.current = 0;
        finish(c);
        // the button is still disabled until the form re-renders without the panel: focus it once it can take focus
        const el = button.current;
        const to = (n: number) => {
          if (!el?.isConnected) return;
          if (el.matches(":disabled") && n) requestAnimationFrame(() => to(n - 1));
          else el.focus({ preventScroll: true });
        };
        to(30);
      }, ms);
    },
    [finish],
  );

  /** A token for this press, from `el` (the submit button). Resolves at once with nothing when the flag is off. */
  const token = React.useCallback(
    async (el: HTMLElement | null): Promise<Check> => {
      if (!on || !el) return {};
      const api = await load();
      if (!api || !slot.current) return {};
      button.current = el;
      // the bar Send is pinned in, if any, holds the panel; a move there is a new slot, so the widget renders again
      let bar: HTMLElement | null = null;
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement)
        if (/sticky|fixed/.test(getComputedStyle(e).position)) {
          bar = e;
          break;
        }
      if (bar !== hostRef.current) {
        if (widget.current) api.remove(widget.current);
        widget.current = null;
        hostRef.current = bar;
        flushSync(() => setHost(bar));
        if (!slot.current) return {};
      }
      measure();
      return new Promise<Check>((done) => {
        settle.current = done;
        asked.current = false;
        const opts = {
          sitekey,
          // the site's own light or dark (the root's color-scheme), not the system's
          theme: getComputedStyle(document.documentElement).colorScheme.includes("light") ? "light" : "dark",
          appearance: "interaction-only",
          execution: "execute",
          callback: (token: string) => (asked.current ? close({ token }) : finish({ token })),
          "error-callback": () => (asked.current ? close({}) : finish({})),
          "expired-callback": () => widget.current && api.reset(widget.current),
          // Cloudflare wants a tap: the button opens into the panel.
          "before-interactive-callback": () => {
            asked.current = true;
            measure(true);
            requestAnimationFrame(() => setPhase("open"));
          },
        };
        // the theme is the widget's own from its first render: a flip since then renders it again
        if (widget.current && drawn.current !== opts.theme) {
          api.remove(widget.current);
          widget.current = null;
        }
        drawn.current = opts.theme;
        if (widget.current) api.reset(widget.current);
        else widget.current = api.render(slot.current!, opts);
        api.execute(slot.current!);
      });
    },
    [on, sitekey, measure, close, finish],
  );

  /** After every post, passed or not: a token is good once. */
  const reset = React.useCallback(() => {
    if (widget.current) window.turnstile?.reset(widget.current);
  }, []);

  const back = React.useCallback(() => {
    reset();
    close({ cancel: true });
  }, [reset, close]);

  // back from the back/forward cache with the panel up: put it away
  React.useEffect(() => {
    const shown = (e: PageTransitionEvent) => e.persisted && settle.current && back();
    addEventListener("pageshow", shown);
    return () => removeEventListener("pageshow", shown);
  }, [back]);

  React.useEffect(() => {
    if (!phase) return;
    const r = () => measure();
    addEventListener("resize", r);
    return () => removeEventListener("resize", r);
  }, [phase, measure]);

  // callback refs, not ref objects: the panel takes them while it renders
  const setSlot = React.useCallback((el: HTMLDivElement | null) => void (slot.current = el), []);
  const setPanel = React.useCallback((el: HTMLDivElement | null) => void (panel.current = el), []);
  return { on, token, reset, phase, shape, host, setSlot, setPanel, back };
}

const noop = () => () => {};

/** The panel the button opens into. Rendered once per form, under the flag only; the widget lives in it from the start. */
export function TurnstilePanel({ ts: { on, phase, shape: s, host, setSlot, setPanel, back } }: { ts: ReturnType<typeof useTurnstile> }) {
  // the page's body exists on the client only: nothing in the server's HTML, so hydration matches
  const mounted = React.useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const head = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => {
    if (phase === "open") head.current?.focus({ preventScroll: true });
  }, [phase]);
  if (!on || !mounted) return null;
  return createPortal(
    <div
      ref={setPanel}
      className="ts-pn"
      data-phase={phase || undefined}
      role="dialog"
      aria-modal="false"
      aria-labelledby="ts-h"
      aria-hidden={!phase || undefined}
      onKeyDown={(e) => e.key === "Escape" && back()}
      style={s ? ({ left: s.left, top: s.top, width: s.width, "--from": s.from, "--fill": s.fill } as React.CSSProperties) : undefined}
    >
      <div className="ts-in">
        <h3 id="ts-h" ref={head} tabIndex={-1}>
          Quick check.
        </h3>
        <p>One tap so Cloudflare knows you are not a bot. Then it sends.</p>
        <div ref={setSlot} className="ts-slot" />
        <button type="button" className="ts-back" onClick={back}>
          Back
        </button>
      </div>
    </div>,
    host ?? document.body,
  );
}
