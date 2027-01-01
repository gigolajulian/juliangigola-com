"use client";

import * as React from "react";
import type { Box, Lens } from "@/components/effects/lens-glass";
import { Year } from "./year";

/* ── the copyright notice ─────────────────────────────────────────
 * Right-clicking a photograph says who owns it instead of offering to
 * save it, and dragging one off the page does nothing.
 *
 * What this is: a deterrent and a statement of ownership. It raises the
 * effort of casually pocketing a frame, and it puts the claim in front of
 * somebody at the moment they reach for one.
 *
 * What it is not: protection. Every image on a web page has already been
 * downloaded by the time it is visible — devtools, the network tab, view
 * source, a screenshot and "save page as" all still work, and nothing a
 * page can do changes that. Treating this as security would be a mistake;
 * the enforceable protection is the copyright itself, which is what the
 * message asserts.
 *
 * One delegated pair of listeners on the document rather than handlers on
 * every `<Image>`. Frames are rendered by the cover, the work index, the
 * band, the galleries and the lightbox — and the lightbox mounts its own
 * after the fact — so anything per-call-site would be a rule that five
 * components have to remember and a sixth will forget.
 * ─────────────────────────────────────────────────────────────── */

/** Long enough to read, short enough not to be in the way (Julian: 3s). */
const DWELL_MS = 3000;
/** Two right clicks this close together are one ask:
    the notice answers the second, the first only keeps the menu shut. */
const AGAIN_MS = 500;
/** The pane, and how far from the pointer it lands. */
const W = 236;
const H = 108;
const GAP = 12;
const MARGIN = 16;
/** Springs as [seconds, bounce]: a new click turns them round from where they are, speed and all. */
const SPRING = { x: [0.4, 0], y: [0.4, 0], w: [0.42, 0.2], h: [0.38, 0.15] } as const;
type Pane = Record<keyof typeof SPRING, number>;
const AXES = Object.keys(SPRING) as (keyof Pane)[];
/** The side blur and color split: at rest, and as the pane forms or leaves. */
const LENS = { rest: 0.6, peak: 2.1 };

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const ease = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 3;

/** Narrower where the screen is: a phone at 200% zoom. */
const widthIn = (screen: number) => Math.min(W, screen - MARGIN * 2);

/** What crops the photo: every box round it that cuts off what hangs out. */
function croppers(img: HTMLElement) {
  const found: HTMLElement[] = [];
  for (let up = img.parentElement; up && up !== document.body; up = up.parentElement)
    if (getComputedStyle(up).overflow !== "visible") found.push(up);
  return found;
}
/** The part of the photo the page shows. */
function seenOf(img: HTMLElement, crops: HTMLElement[]): Box {
  const r = img.getBoundingClientRect();
  let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
  for (const crop of crops) {
    const c = crop.getBoundingClientRect();
    [left, top, right, bottom] = [Math.max(left, c.left), Math.max(top, c.top), Math.min(right, c.right), Math.min(bottom, c.bottom)];
  }
  return { x: left, y: top, w: Math.max(0, right - left), h: Math.max(0, bottom - top) };
}

/** The pane's middle. Below and right of the pointer, like the menu it replaces; on the other side of it where that runs out of
    room, so it never lands under the hand and holds itself up. It stays on the photo when the photo is big enough. */
export function restAt(x: number, y: number, photo: Box, view: { w: number; h: number }) {
  const along = (at: number, size: number, from: number, to: number, screen: number) => {
    let lo = Math.max(MARGIN, from + 8);
    let hi = Math.min(screen - MARGIN, to - 8);
    if (hi - lo < size) [lo, hi] = [MARGIN, screen - MARGIN];
    const start = at + GAP + size <= hi ? at + GAP : at - GAP - size;
    return clamp(start, lo, Math.max(lo, hi - size)) + size / 2;
  };
  return { x: along(x, widthIn(view.w), photo.x, photo.x + photo.w, view.w), y: along(y, H, photo.y, photo.y + photo.h, view.h) };
}

type Raise = {
  at: number;
  x: number;
  y: number;
  img: HTMLImageElement;
  /** Down again, kept where it was so it fades out there. */
  open: boolean;
};

export function PhotoNotice() {
  /**
   * When it was raised, and where.
   *
   * A timestamp rather than a boolean: right-clicking a second photograph
   * while the notice is already up has to restart the clock, and setting a
   * flag that is already `true` changes nothing and re-runs no effect.
   *
   * The point is the click, so the notice appears where the menu would have
   * — answering the gesture where it was made, rather than making somebody
   * look to the corner of the screen to find out why nothing happened.
   */
  const [raised, setRaised] = React.useState<Raise | null>(null);

  const box = React.useRef<HTMLDivElement>(null);
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const face = React.useRef<HTMLDivElement>(null);
  /** The renderer, fetched on the first right click: null once it is known not to work here. */
  const lens = React.useRef<Promise<Lens | null> | null>(null);
  /** What the frames read: where it is going, and what it is made of. Outlives a raise, so a second one carries on from it. */
  const live = React.useRef<{ up: boolean; stop: () => void; aim: (r: Raise, glass: Lens | null) => void } | null>(null);
  const ready = React.useCallback(async (img: HTMLImageElement) => {
    lens.current ??= import("@/components/effects/lens-glass").then(
      (m) => canvas.current && m.createLens(canvas.current),
      () => null,
    );
    const glass = await lens.current;
    return glass && (await glass.take(img)) ? glass : null;
  }, []);

  React.useEffect(() => {
    let first = 0;
    const onContextMenu = (e: MouseEvent) => {
      // `closest`, not `tagName`: a frame is often behind a link or a figure,
      // and the event target is whatever sits on top of it.
      const target = e.target as HTMLElement | null;
      if (!target) return;
      /* No menu on the page around them either. Text
         fields keep theirs for copy and paste, and a link keeps its own
         (open in a new tab). Only a photograph raises the notice. */
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      const img = target.closest("img");
      if (!img) {
        if (!target.closest("a")) e.preventDefault();
        return;
      }

      e.preventDefault();
      const now = e.timeStamp;
      if (now - first > AGAIN_MS) {
        first = now;
        // The second click finds it waiting. Not while one is up: that one still needs the photo it has.
        if (!live.current?.up) void ready(img);
        return;
      }
      first = 0;
      setRaised({
        at: Date.now(),
        x: e.clientX,
        y: e.clientY,
        img,
        open: true,
      });
    };

    // The one path that actually moves a file: dragging a frame to the
    // desktop copies it without ever opening a menu.
    const onDragStart = (e: DragEvent) => {
      if ((e.target as HTMLElement | null)?.closest("img")) e.preventDefault();
    };

    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("dragstart", onDragStart);
    return () => {
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("dragstart", onDragStart);
    };
  }, [ready]);

  /* The hand on it holds it up. Let go, it stays its full time. */
  const [held, setHeld] = React.useState(false);

  React.useEffect(() => {
    if (!raised?.open || held) return;
    const id = window.setTimeout(() => setRaised((r) => r && { ...r, open: false }), DWELL_MS);
    return () => window.clearTimeout(id);
  }, [raised, held]);

  const shown = raised?.open === true;

  React.useEffect(() => {
    const el = box.current;
    const words = face.current;
    if (!el || !words) return;
    const lines = [...words.querySelectorAll<HTMLElement>("[data-line]")];
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const now: Pane = { x: 0, y: 0, w: 0, h: 0 };
    const speed: Pane = { x: 0, y: 0, w: 0, h: 0 };
    let rest = { x: 0, y: 0 };
    let from = { x: 0, y: 0 };
    let glass: Lens | null = null;
    let photo: HTMLImageElement;
    let crops: HTMLElement[] = [];
    let wide = W;
    let [alpha, said, bend, tint, last, frame] = [0, 0, 0, 0.62, 0, 0];

    const step = (time: number) => {
      const dt = clamp(time - last, 0, 48);
      last = time;
      // The photo under it went away or changed: so does the notice.
      if (glass && !glass.holds()) me.up = false;
      if (glass?.lost()) {
        glass = null;
        el.setAttribute("data-plain", "");
      }
      const going = !me.up;
      const back = going && !calm.matches ? 0.12 : 0; // out the way it came, toward the click
      const to: Pane = { x: rest.x + (from.x - rest.x) * back, y: rest.y + (from.y - rest.y) * back, w: wide * (1 - back), h: H * (1 - back) };
      if (calm.matches) Object.assign(now, to);
      else
        for (let left = dt; left > 0; left -= 4) {
          const s = Math.min(left, 4) / 1000;
          for (const k of AXES) {
            const w = (2 * Math.PI) / SPRING[k][0];
            speed[k] += (-w * w * (now[k] - to[k]) - 2 * (1 - SPRING[k][1]) * w * speed[k]) * s;
            now[k] += speed[k] * s;
          }
        }
      alpha = clamp(alpha + (going ? -dt / 180 : dt / 100), 0, 1);
      if (!going) said += dt;
      bend = calm.matches ? LENS.rest : bend + ((going ? LENS.peak : LENS.rest) - bend) * (1 - Math.exp(-dt / (going ? 90 : 210)));

      el.style.transform = `translate(${now.x - wide / 2}px, ${now.y - H / 2}px)`;
      el.style.opacity = String(ease(alpha));
      // It forms under the pointer: only once landed can a hand be said to hold it.
      el.style.pointerEvents = !going && Math.hypot(now.x - rest.x, now.y - rest.y) < 2 ? "auto" : "none";
      // Words and plate are cut to the pane as it grows, and keep to its top left corner.
      const [dx, dy] = [(wide - now.w) / 2, (H - now.h) / 2];
      words.style.transform = `translate(${dx}px, ${dy}px)`;
      words.style.clipPath = `inset(0 ${dx * 2}px ${dy * 2}px 0 round ${Math.min(30, now.w / 2, now.h / 2)}px)`;
      lines.forEach((line, i) => {
        const e = ease((said - 90 - i * 40) / 200);
        line.style.opacity = String(e);
        line.style.transform = calm.matches ? "none" : `translateY(${(1 - e) * 8}px)`;
      });
      if (glass) {
        const seen = seenOf(photo, crops);
        tint += (glass.tintAt(now.x, now.y, seen) - tint) * Math.min(1, dt / 120);
        glass.draw({ ...now, seen, lens: bend, tint });
      }
      if (going && alpha <= 0) {
        el.style.visibility = "hidden";
        frame = 0;
      } else frame = requestAnimationFrame(step);
    };

    const me = {
      up: false,
      stop: () => cancelAnimationFrame(frame),
      aim(r: Raise, next: Lens | null) {
        from = { x: r.x, y: r.y };
        photo = r.img;
        crops = croppers(photo);
        const seen = seenOf(photo, crops);
        rest = restAt(r.x, r.y, seen, { w: window.innerWidth, h: window.innerHeight });
        wide = widthIn(window.innerWidth);
        el.style.width = `${wide}px`;
        glass = next;
        el.toggleAttribute("data-plain", !glass);
        me.up = true;
        if (!frame) {
          Object.assign(now, { x: r.x, y: r.y, w: 40, h: 40 });
          Object.assign(speed, { x: 0, y: 0, w: 0, h: 0 });
          [alpha, said, bend] = [0, 0, LENS.peak];
          tint = glass?.tintAt(rest.x, rest.y, seen) ?? 0.62;
          last = performance.now();
          frame = requestAnimationFrame(step);
        } else {
          bend = Math.max(bend, 1.6);
          if (calm.matches) alpha = 0; // it does not glide, so it fades in again there
        }
      },
    };
    live.current = me;
    return me.stop;
  }, []);

  /* In: a drop forms at the click and settles into the pane, and the lines follow. Raised again while it is up, it glides over.
     Out: back toward the click. */
  React.useEffect(() => {
    const pane = live.current;
    if (!raised || !pane) return;
    if (!raised.open) {
      pane.up = false;
      return;
    }
    // At once, though nothing is drawn yet: a screen reader skips words that land in a hidden region.
    if (box.current) box.current.style.visibility = "visible";
    let current = true;
    // Slow to come, or not coming: the plain plate says it now.
    const late = new Promise<null>((done) => window.setTimeout(done, 250, null));
    void Promise.race([ready(raised.img), late]).then((glass) => current && pane.aim(raised, glass));
    return () => {
      current = false;
    };
  }, [raised, ready]);

  return (
    <div
      // `status`, not `alert`: this is a remark about what just happened, and
      // an assertive live region would cut off whatever a screen reader was
      // already saying. Rendered always so the region exists before it has
      // anything to say — one mounted at the same moment as its text is not
      // reliably announced.
      role="status"
      aria-live="polite"
      ref={box}
      style={{ visibility: "hidden", opacity: 0, pointerEvents: "none", width: W, height: H }}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      // Over the viewers too (z-50). On a photo it is always night: the same dark glass and white words in both themes.
      className="group/notice fixed left-0 top-0 z-[60] text-white"
    >
      <canvas ref={canvas} aria-hidden className="pointer-events-none absolute -inset-12 size-[calc(100%+6rem)] max-w-none group-data-[plain]/notice:hidden" />
      {/* Said once per raise; the lines below stay through the fade out. */}
      {shown ? (
        <span className="sr-only">
          This photo is copyright &copy; <Year /> Julian Gigola. All rights reserved.
        </span>
      ) : null}
      <div
        ref={face}
        aria-hidden
        className="absolute inset-0 flex flex-col justify-center px-[1.375rem] max-[299.98px]:px-4 group-data-[plain]/notice:bg-[#0b0a09]/75 group-data-[plain]/notice:backdrop-blur-xl"
      >
        <span data-line className="label block text-white">
          &copy; Copyright <Year />
        </span>
        <span
          data-line
          className="mt-0.5 mb-1 block whitespace-nowrap font-[family-name:var(--font-wordmark)] text-[1.75rem] max-[299.98px]:text-[1.3rem] font-black normal-case leading-[1.15] tracking-[-0.045em]"
        >
          Julian Gigola
        </span>
        <span data-line className="label block text-white">
          All rights reserved
        </span>
      </div>
    </div>
  );
}
