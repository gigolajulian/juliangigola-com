"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { getImageProps } from "next/image";
import { DECEL } from "@/lib/motion/throw";
import { isTrackpad } from "@/lib/motion/wheel";
import { projectHref } from "@/lib/work/project-href";
import type { WorkItem } from "@/components/portfolio/work-tiles";
import { dsOn } from "@/lib/flags/ds";
import { qflag } from "@/lib/flags/query";

/* The canvas view: every frame
   of every project as one endless field you pan by dragging, flicking or
   scrolling. Columns loop on their own heights and starts, so the field
   repeats with no seam and no straight rows. A scale slider sets the size.
   Click a frame: it grows to the centre with its project's name and a link. */

const COLS = 16; // enough that 0.5× never shows a column twice on a wide screen
const GAP = 28;
const SCALE = { min: 0.5, max: 2, step: 0.05 };

/** One frame on the field: its project (index into `list`), photo, height / width, alt, colour. */
type Frame = { p: number; src: string; r: number; alt: string; color?: string };
type Col = { items: { i: number; y: number; h: number }[]; period: number; off: number };
/** A pooled cell: its frame (`i`), the place it shows (`key`), and the size and place last written, so a still cell writes nothing. */
type Cell = { f: HTMLElement; img: HTMLImageElement; cap: HTMLElement; i: number; key: string; w: number; h: number; tf: string };
type Opened = { f: Frame; from: DOMRect };
/** Covers mode: the project a cover opened, the cover's place on screen (its frames grow from and go back to it),
    and when the tap on it ended, so the phone's late click from that tap is let go. */
type Expanded = { p: number; from: DOMRect; at: number };
type Frames = Record<string, [string, number, string, string][]>;
// `/canvas.json` is kept after the first open, so the next one starts on every frame.
let kept: Frames | null = null;

/* Upright frames sit as 3:4 on the field, like the grid and strip; square and wide keep theirs. The opened frame shows the whole photo. */
const shape = (r: number) => (r > 1.02 ? 4 / 3 : r);
const mod = (a: number, b: number) => ((a % b) + b) % b;
/** A cell's width in px at a scale. */
const cellW = (scale = 1) => Math.round((innerWidth < 700 ? innerWidth * 0.42 : Math.min(260, Math.max(200, innerWidth / 6.4))) * scale);

/** ds: the canvas ahead of its opening. The frame list always (one request, kept), then up to `photos` of the frames a
    first look shows, at the cell's own width: the small files the grid asks for too, so most are in the cache already. */
/** Covers mode: a project's frames at the size its layer asks for, fetched and decoded before the layer opens, once each. */
const PF_SIZES = "(max-width:700px) 50vw, 260px";
const pfProps = (src: string, r: number) =>
  getImageProps({ src, alt: "", width: 400, height: Math.round(400 * r), sizes: PF_SIZES, loading: "eager" }).props;
const warmed = new Set<string>();
function warmProject(slug: string) {
  const fs = kept?.[slug];
  if (!fs || warmed.has(slug)) return;
  warmed.add(slug);
  for (const [src, r] of fs) {
    const p = pfProps(src, r);
    const im = new Image();
    im.sizes = PF_SIZES;
    if (p.srcSet) im.srcset = p.srcSet;
    im.src = p.src;
    im.decode().catch(() => {});
  }
}

/* The layer lives in a shadow root: an insert in the page restyled every element under the site's `:has()` rules
   (156ms at 4x CPU), one in a shadow root costs nothing. Global rules do not reach in, so it carries what it uses. */
const PROJ_CSS = `
*{box-sizing:border-box}
img{display:block;width:100%;height:100%;object-fit:cover;max-width:100%;-webkit-touch-callout:none;-webkit-user-drag:none;user-select:none}
a{color:inherit;text-decoration:none}
h2{margin:0;text-wrap:balance;word-spacing:.12em}
button{font:inherit;letter-spacing:inherit;color:inherit;text-transform:none;background-color:transparent;border:0;border-radius:0;margin:0;padding:0}
:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
@media (pointer:coarse){button{position:relative}button::after{content:"";position:absolute;left:50%;top:50%;width:max(100%,44px);height:max(100%,44px);translate:-50% -50%}}
.lbl{font:400 11px/1.2 var(--mono);letter-spacing:.14em;text-transform:uppercase}
.mute{color:var(--mute)}
.cv-q{background:none;border:0;padding:8px 0;color:var(--mute);font:inherit;letter-spacing:inherit;text-transform:inherit;cursor:pointer}
@media (hover:hover){.cv-q:hover{color:var(--ink)}}
.cv-proj-bg{position:absolute;inset:var(--cv-top,0px) 0 0;background:color-mix(in oklab,var(--bg) 94%,transparent);pointer-events:none}
.cv-proj{position:absolute;inset:var(--cv-top,0px) 0 0;overflow:auto;overscroll-behavior:contain;padding:12px var(--gr) 72px var(--g)}
.cv-proj-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:20px}
.cv-proj-head h2{font:900 clamp(28px,4vw,56px)/.9 var(--display);letter-spacing:-.045em;margin:6px 0 0;text-transform:uppercase}
.cv-proj-acts{display:flex;align-items:center;gap:20px;white-space:nowrap}
.cv-proj-acts a{color:var(--ink);text-decoration:none;border-bottom:1px solid var(--accent);padding-bottom:2px}
.cv-proj-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px;align-items:start}
.cv-pf{display:block;width:100%;padding:0;border:0;margin:0;cursor:zoom-in;transform-origin:0 0;overflow:hidden}
.cv-pf img{display:block;width:100%;height:100%;object-fit:cover}
@media (max-width:700px){.cv-proj-grid{grid-template-columns:1fr 1fr;gap:10px}.cv-proj-head{flex-direction:column;align-items:flex-start}}
`;
let projSheet: CSSStyleSheet | null = null;

export async function warmCanvas(list: WorkItem[], photos: number) {
  kept ??= await fetch("/canvas.json")
    .then((r) => (r.ok ? (r.json() as Promise<Frames>) : null))
    .catch(() => null);
  if (!kept || !photos) return;
  const W = cellW();
  const frames = list.flatMap((w) => kept?.[w.slug] ?? []);
  // a first look shows the top of the left columns: column c holds frames c, c + COLS, ...
  for (let i = 0, n = 0; i < frames.length && n < photos; i++) {
    if (i % COLS >= COLS / 2) continue;
    const [src, r] = frames[i];
    const { props } = getImageProps({ src, alt: "", width: W, height: Math.round(W * r), sizes: `${W}px` });
    const im = new Image();
    im.sizes = `${W}px`;
    if (props.srcSet) im.srcset = props.srcSet;
    im.src = props.src;
    n++;
  }
}

/** `onLeave`: Open project takes the canvas down. The canvas runs under the page's own title
    and toolbar: it is cut off above `top` px, comes in once its frames are laid out, and fades
    out while `out`. */
export function WorkCanvas({
  list,
  onClose,
  onLeave,
  out,
  top = 0,
}: {
  list: WorkItem[];
  onClose: () => void;
  onLeave: () => void;
  out?: boolean;
  top?: number;
}) {
  const field = React.useRef<HTMLDivElement>(null);
  /* Covers until `/canvas.json` lands, then every frame, projects in the page's order. */
  const [all, setAll] = React.useState<Frames | null>(kept);
  // The canvas waits for its frames (or for the fetch to fail) and then comes in once.
  const [ready, setReady] = React.useState(!!kept);
  // Two frames after the field is laid out, so building it does not land on the first frame of the motion.
  const [shown, setShown] = React.useState(false);
  /* Once the frames have landed their entrance is taken off: a cell that hides and shows again during a pan would
     play it again, a frame arriving late (perf survey, 2026-12-20). Last delay 360ms plus 500ms. */
  const [landed, setLanded] = React.useState(false);
  React.useEffect(() => {
    if (!ready) return;
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => setShown(true));
    });
    return () => cancelAnimationFrame(id);
  }, [ready]);
  React.useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => setLanded(true), 900);
    return () => clearTimeout(t);
  }, [shown]);
  React.useEffect(() => {
    /* The warm-up (work.tsx) can land between the first render and this effect: take its frames, or the canvas
       waited for a fetch it never made and stayed hidden (QA, 2026-12-20, Strip to Canvas at about 2.5s). */
    if (kept) {
      /* eslint-disable react-hooks/set-state-in-effect */
      setAll(kept);
      setReady(true);
      /* eslint-enable react-hooks/set-state-in-effect */
      return;
    }
    let live = true;
    fetch("/canvas.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: Frames | null) => {
        if (j) kept = j;
        if (live && j) setAll(j);
      })
      .catch(() => {})
      .finally(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);
  /* `?cvcovers=1`, off by default: one cover per project, and a cover opens its project's frames in place
     (Flight Deck brief, 2026-12-20). Waits for Julian's word after the recording. */
  const [covers] = React.useState(() => qflag("cvcovers", "1"));
  const frames = React.useMemo<Frame[]>(
    () =>
      // the cover is the first frame: its own shape, so Cover Art stays 1:1 and uprights sit 3:4
      covers ? list.map((w, p) => ({ p, src: w.cover, r: all?.[w.slug]?.[0]?.[1] ?? 4 / 3, alt: w.name, color: all?.[w.slug]?.[0]?.[3] })) :
      list.flatMap((w, p) =>
        all?.[w.slug]?.length
          ? all[w.slug].map(([src, r, alt, color]) => ({ p, src, r, alt, color }))
          : [{ p, src: w.cover, r: 4 / 3, alt: w.name }],
      ),
    [list, all, covers],
  );

  const [opened, setOpened] = React.useState<Opened | null>(null);
  const [grown, setGrown] = React.useState(false);
  const [hint, setHint] = React.useState(true);
  const [help, setHelp] = React.useState(false);
  const [scale, setScale] = React.useState(1);
  const [expanded, setExpanded] = React.useState<Expanded | null>(null);
  const openedRef = React.useRef(opened);
  const expandedRef = React.useRef(expanded);
  React.useEffect(() => {
    openedRef.current = opened;
    expandedRef.current = expanded;
  }, [opened, expanded]);
  // The field stands still under an open project; a gesture there belongs to the project's own layer.
  const busy = () => !!(openedRef.current || expandedRef.current);
  // The field's own handle on a new scale, so the camera survives a change.
  const rescale = React.useRef<(s: number) => void>(() => {});
  // The open project's way back to its cover (its layer plays it, then lets go).
  const collapseRef = React.useRef<() => void>(() => setExpanded(null));
  const scaleRef = React.useRef(scale);

  React.useEffect(() => {
    const el = field.current;
    if (!el || !frames.length) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ds = dsOn();
    let W = 0;
    let cols: Col[] = [];
    const srcs = new Map<number, { src: string; srcSet?: string }>();
    const layout = () => {
      W = cellW(scaleRef.current);
      srcs.clear();
      const per = Math.max(3, Math.ceil(frames.length / COLS));
      cols = Array.from({ length: COLS }, (_, c) => {
        let y = 0;
        const items = Array.from({ length: per }, (_, k) => {
          const i = (k * COLS + c) % frames.length,
            h = Math.round(W * shape(frames[i].r));
          const it = { i, y, h };
          y += h + GAP + ((c * 7 + k * 3) % 5) * 14;
          return it;
        });
        return { items, period: y, off: ((c * 137) % 260) - 130 };
      });
    };
    const props = (i: number) => {
      let p = srcs.get(i);
      if (!p) {
        const f = frames[i];
        const { props: ip } = getImageProps({ src: f.src, alt: "", width: W, height: Math.round(W * f.r), sizes: `${W}px` });
        p = { src: ip.src, srcSet: ip.srcSet };
        srcs.set(i, p);
      }
      return p;
    };

    /* Cells are kept by the place they show (column, loop, item), so a pan moves them and never hands their photo to
       another cell. Handed out by draw order, one frame leaving the top of a column passed every later photo along
       to the next cell: 2,200 new `src` a pan, each one fading in again (perf survey, 2026-12-20). */
    /* The cells sit at their place in the field, in one layer the camera moves: a pan writes one transform, not one
       per cell (each wrote restyled every cell, 20ms a frame at 2x CPU). */
    const world = document.createElement("div");
    world.className = "cv-world";
    el.appendChild(world);
    const pool: Cell[] = [];
    const placed = new Map<string, Cell>();
    const make = () => {
      const f = document.createElement("figure");
      f.className = "cv-cell";
      f.style.setProperty("--k", String(pool.length)); // the frames land in this order
      f.innerHTML = '<img alt="" draggable="false" decoding="async"><span class="cv-cap lbl"> </span>';
      world.appendChild(f);
      const c: Cell = { f, img: f.firstChild as HTMLImageElement, cap: f.lastChild as HTMLElement, i: -1, key: "", w: 0, h: 0, tf: "" };
      pool.push(c);
      return c;
    };

    // Camera position, velocity in px per ms, and a wheel notch's target.
    let x = 0,
      y = 0,
      vx = 0,
      vy = 0;
    let tx: number | null = null,
      ty: number | null = null;
    const draw = () => {
      // read once, before any write: a read of `innerHeight` after a style write lays the page out again (phones)
      const vw = innerWidth,
        vh = innerHeight;
      const cw = W + GAP;
      const c0 = Math.floor(x / cw) - 1,
        c1 = Math.ceil((x + vw) / cw) + 1;
      // what shows this frame, by place
      // `sx`, `sy`: a place in the field; the camera's offset is the world layer's
      const want: { key: string; it: Col["items"][number]; sx: number; sy: number }[] = [];
      world.style.transform = `translate3d(${-x}px,${-y}px,0)`;
      for (let ci = c0; ci <= c1; ci++) {
        const col = cols[mod(ci, COLS)],
          sx = ci * cw,
          base = y - col.off;
        const r0 = Math.floor(base / col.period) - 1,
          r1 = Math.ceil((base + vh) / col.period);
        for (let r = r0; r <= r1; r++)
          col.items.forEach((it, k) => {
            const sy = r * col.period + it.y - base;
            if (sy > vh + 40 || sy + it.h < -40) return;
            want.push({ key: `${ci}:${r}:${k}`, it, sx, sy: sy + y });
          });
      }
      // places that left free their cells; a new place takes a free cell, the one with its photo if there is one
      const keys = new Set(want.map((w) => w.key));
      const free: Cell[] = [];
      for (const [k, c] of placed)
        if (!keys.has(k)) {
          placed.delete(k);
          free.push(c);
        }
      for (const c of pool) if (!c.key) free.push(c);
      for (const { key, it, sx, sy } of want) {
        let p = placed.get(key);
        if (!p) {
          const same = free.findIndex((c) => c.i === it.i);
          p = (same >= 0 ? free.splice(same, 1)[0] : free.pop()) ?? make();
          p.key = key;
          placed.set(key, p);
        }
        if (p.i !== it.i) {
          p.i = it.i;
          const fr = frames[it.i],
            w = list[fr.p],
            ip = props(it.i);
          // ds: the cell says how wide it is, so the browser takes the small file and not the full photo
          if (ds) p.img.sizes = `${W}px`;
          if (ip.srcSet) p.img.srcset = ip.srcSet;
          else p.img.removeAttribute("srcset");
          p.img.src = ip.src;
          // A photo fades in over its colour when it lands, instead of popping.
          if (!p.img.complete) {
            const im = p.img;
            im.style.opacity = "0";
            im.onload = im.onerror = () => (im.style.opacity = "");
          }
          p.img.alt = fr.alt;
          // ds: a frame still on its way shows in the page tone (ds.css), never its own bright colour
          p.f.style.backgroundColor = ds ? "" : (fr.color ?? "");
          /* The caption's one text node is edited in place: a new node is a change to the tree, and every `html:has()`
             rule in the site's CSS then restyled the whole page under the canvas, each frame of a pan. */
          (p.cap.firstChild as Text).nodeValue = `${w.name} · ${w.disciplines.join(", ")}`;
          p.f.dataset.i = String(it.i);
        }
        if (p.w !== W) p.f.style.width = `${(p.w = W)}px`;
        if (p.h !== it.h) p.f.style.height = `${(p.h = it.h)}px`;
        const tf = `translate3d(${sx}px,${sy}px,0)`;
        if (p.tf !== tf) p.f.style.transform = p.tf = tf;
        if (p.f.style.display) p.f.style.display = "";
      }
      // Every spare cell hides. It keeps its photo, so a place that comes back soon takes it again with nothing to load.
      for (const c of free) {
        c.key = "";
        if (c.f.style.display !== "none") c.f.style.display = "none";
      }
    };

    let last = 0,
      raf = 0,
      held = false;
    const tick = (t: number) => {
      const dt = Math.min(48, t - (last || t));
      last = t;
      if (tx !== null && ty !== null) {
        // A wheel notch eases out to where it points.
        const k = 1 - Math.pow(0.0001, (dt / 1000) * 2.2);
        x += (tx - x) * k;
        y += (ty - y) * k;
        if (Math.abs(tx - x) < 0.3 && Math.abs(ty - y) < 0.3) {
          x = tx;
          y = ty;
          tx = ty = null;
        }
      } else if (!held && (vx || vy)) {
        // A flick runs out under iOS's deceleration, as a throw does on the strip.
        const f = Math.pow(DECEL, dt),
          s = (1 - f) / (1 - DECEL);
        x += vx * s;
        y += vy * s;
        vx *= f;
        vy *= f;
        if (Math.hypot(vx, vy) < 0.01) vx = vy = 0;
      }
      draw();
      if (held || tx !== null || vx || vy) raf = requestAnimationFrame(tick);
      else raf = last = 0;
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const quiet = () => setHint(false);

    // Drag: mouse, pen and finger alike. Speed from the last 80ms of the pull.
    let sx0 = 0,
      sy0 = 0,
      moved = false,
      pid = -1;
    let trail: [number, number, number][] = [];
    let downAt: HTMLElement | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || busy()) return;
      held = true;
      moved = false;
      vx = vy = 0;
      tx = ty = null;
      pid = e.pointerId;
      sx0 = e.clientX;
      sy0 = e.clientY;
      trail = [[e.timeStamp, e.clientX, e.clientY]];
      downAt = (e.target as Element).closest<HTMLElement>(".cv-cell");
      // covers: the project's frames start loading on the press, so they are decoded by the time the layer opens
      if (covers && downAt) warmProject(list[frames[Number(downAt.dataset.i)].p].slug);
      kick();
    };
    // covers, a mouse: a cover rested on for a moment warms its project too
    let dwell = 0;
    const onOver = (e: PointerEvent) => {
      clearTimeout(dwell);
      const c = e.pointerType === "mouse" && !held ? (e.target as Element).closest<HTMLElement>(".cv-cell") : null;
      if (c) dwell = window.setTimeout(() => warmProject(list[frames[Number(c.dataset.i)].p].slug), 120);
    };
    const onMove = (e: PointerEvent) => {
      if (!held || e.pointerId !== pid) return;
      const p = trail[trail.length - 1];
      if (!moved && Math.hypot(e.clientX - sx0, e.clientY - sy0) > 4) {
        moved = true;
        el.dataset.grab = "";
        el.setPointerCapture(e.pointerId);
        quiet();
      }
      if (!moved) return;
      x -= e.clientX - p[1];
      y -= e.clientY - p[2];
      trail.push([e.timeStamp, e.clientX, e.clientY]);
      while (trail.length > 2 && e.timeStamp - trail[0][0] > 80) trail.shift();
    };
    const onUp = (e: PointerEvent) => {
      if (!held || e.pointerId !== pid) return;
      held = false;
      delete el.dataset.grab;
      if (moved) {
        const a = trail[0],
          b = trail[trail.length - 1],
          dt = b[0] - a[0];
        // A hand that stopped before letting go does not throw.
        if (e.type === "pointerup" && dt > 0 && e.timeStamp - b[0] < 60 && !reduced) {
          vx = -(b[1] - a[1]) / dt;
          vy = -(b[2] - a[2]) / dt;
        }
      } else if (downAt && e.type === "pointerup") {
        const f = frames[Number(downAt.dataset.i)],
          from = downAt.getBoundingClientRect();
        if (covers) setExpanded({ p: f.p, from, at: e.timeStamp });
        else {
          setGrown(false);
          setOpened({ f, from });
        }
      }
      kick();
    };
    // Wheel: a trackpad pans one to one, a mouse notch glides.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (busy()) return;
      quiet();
      vx = vy = 0;
      let dx = e.deltaX,
        dy = e.deltaY;
      if (e.shiftKey && !dx) [dx, dy] = [dy, 0];
      if (e.deltaMode === 1) [dx, dy] = [dx * 40, dy * 40];
      if (isTrackpad(e, devicePixelRatio) || reduced) {
        tx = ty = null;
        x += dx;
        y += dy;
      } else {
        tx = (tx ?? x) + dx * 1.4;
        ty = (ty ?? y) + dy * 1.4;
      }
      kick();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (openedRef.current) setOpened(null);
        else if (expandedRef.current) collapseRef.current();
        else onClose();
        return;
      }
      if ((e.target as Element | null)?.closest?.("input")) return;
      const s = 240;
      const m = ({ ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] } as Record<string, number[]>)[e.key];
      if (!m || busy()) return;
      e.preventDefault();
      quiet();
      vx = vy = 0;
      tx = (tx ?? x) + m[0];
      ty = (ty ?? y) + m[1];
      kick();
    };
    const relayout = () => {
      for (const p of pool) {
        p.i = -1;
        p.key = "";
        p.w = p.h = 0;
        p.tf = "";
      }
      placed.clear();
      layout();
      draw();
    };
    // A new scale keeps the point at the screen's centre where it is.
    rescale.current = (s: number) => {
      const k = s / scaleRef.current,
        cx = innerWidth / 2,
        cy = innerHeight / 2;
      scaleRef.current = s;
      vx = vy = 0;
      tx = ty = null;
      x = (x + cx) * k - cx;
      y = (y + cy) * k - cy;
      relayout();
    };

    layout();
    draw();
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("wheel", onWheel, { passive: false });
    if (covers) el.addEventListener("pointerover", onOver);
    addEventListener("keydown", onKey);
    addEventListener("resize", relayout);
    const html = document.documentElement,
      was = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerover", onOver);
      clearTimeout(dwell);
      removeEventListener("keydown", onKey);
      removeEventListener("resize", relayout);
      html.style.overflow = was;
      world.remove();
    };
  }, [frames, list, onClose, covers]);

  /* covers: the layer's shadow root, made once with the canvas, so opening and closing a project never adds or
     removes a node in the page. */
  const host = React.useRef<HTMLDivElement>(null);
  const [shadow, setShadow] = React.useState<ShadowRoot | null>(null);
  React.useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const sr = el.shadowRoot ?? el.attachShadow({ mode: "open" });
    if (!projSheet) {
      projSheet = new CSSStyleSheet();
      projSheet.replaceSync(PROJ_CSS);
    }
    sr.adoptedStyleSheets = [projSheet];
    setShadow(sr);
  }, []);

  // The opened frame starts on its cell, then grows to the centre on the next frame.
  React.useEffect(() => {
    if (!opened) return;
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setGrown(true)));
    return () => cancelAnimationFrame(id);
  }, [opened]);

  const fr = opened?.f ?? null;
  const p = fr ? list[fr.p] : null;
  let box: React.CSSProperties | undefined;
  if (opened && fr) {
    const r = opened.from;
    if (!grown) box = { left: r.left, top: r.top, width: r.width, height: r.height, transition: "none" };
    else {
      // Centred in what the toolbar leaves of the window.
      const room = innerHeight - top;
      const h = Math.min(room * 0.78, innerWidth * 0.86 * fr.r),
        w = h / fr.r;
      box = { left: (innerWidth - w) / 2, top: top + (room - h) / 2, width: w, height: h };
    }
  }

  return (
    <div
      className={`cv ${shown ? "in" : "wait"}${landed ? " landed" : ""}${out ? " out" : ""}`}
      style={{ "--cv-top": `${top}px` } as React.CSSProperties}
      data-lenis-prevent
      role="dialog"
      aria-modal="true"
      aria-label="Portfolio canvas"
    >
      <div className="cv-field" ref={field} />
      <div className="cv-foot lbl mute">
        <span>{hint || !all ? "Drag to explore" : `${frames.length} frames`}</span>
        <label className="cv-scale">
          Scale
          <input
            type="range"
            min={SCALE.min}
            max={SCALE.max}
            step={SCALE.step}
            value={scale}
            onChange={(e) => {
              const s = Number(e.target.value);
              setScale(s);
              rescale.current(s);
            }}
            onDoubleClick={() => {
              setScale(1);
              rescale.current(1);
            }}
          />
          <output>{scale.toFixed(2)}×</output>
        </label>
        <button type="button" className="cv-q" aria-expanded={help} onClick={() => setHelp((h) => !h)}>
          ?
        </button>
      </div>
      {help ? (
        <div className="cv-help">
          <p>Drag, flick, or scroll in any direction. Every frame of every project, and the field never ends.</p>
          <p>Scale sets the size. Double-click it for 1×.</p>
          <p>{covers ? "Click a cover to see its project." : "Click a photo to open its project."}</p>
          <p>A discipline brings its frames to the front.</p>
          <p className="mute">Arrow keys pan. Esc goes back.</p>
        </div>
      ) : null}
      {covers ? <div className="cv-proj-host" ref={host} style={{ display: "contents" }} /> : null}
      {expanded && shadow
        ? createPortal(
            <CvProject
              key={expanded.p}
              w={list[expanded.p]}
              frames={all?.[list[expanded.p].slug]}
              from={expanded.from}
              at={expanded.at}
              collapseRef={collapseRef}
              onDone={() => setExpanded(null)}
              onFrame={(f, from) => {
                setGrown(false);
                setOpened({ f: { ...f, p: expanded.p }, from });
              }}
              onLeave={onLeave}
            />,
            shadow,
          )
        : null}
      {p && fr ? (
        <div
          className={grown ? "cv-open in" : "cv-open"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpened(null);
          }}
        >
          <figure style={box}>
            {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
            <img {...getImageProps({ src: fr.src, alt: fr.alt, fill: true, sizes: "80vh" }).props} />
          </figure>
          <div className="cv-meta">
            <div className="lbl mute">{p.disciplines.join(", ")}</div>
            <h2>{p.name}</h2>
            {/* The canvas comes down before the page crossing: WebKit crashed snapshotting the
                live field into the view transition (4 of 4, iPhone, iPad and desktop). */}
            <Link className="lbl" href={projectHref(p.slug)} onClick={onLeave}>
              Open project
            </Link>
          </div>
          {/* `absolute` opts out of work-view.css's touch rule, which sets every dialog button relative. */}
          <button type="button" className="cv-q cv-x lbl absolute" onClick={() => setOpened(null)}>
            Back
          </button>
        </div>
      ) : null}
    </div>
  );
}


const EASE_IN = "cubic-bezier(.23,1,.32,1)";
const EASE_BACK = "cubic-bezier(.4,0,.6,1)";

/** Covers mode: a project's frames, grown out of its cover into a grid under the toolbar. The grid scrolls on a phone.
    Close, Escape or a click beside the frames takes them back; a click while they go back opens them again. */
function CvProject({
  w,
  frames,
  from,
  at,
  collapseRef,
  onDone,
  onFrame,
  onLeave,
}: {
  w: WorkItem;
  frames?: [string, number, string, string][];
  from: DOMRect;
  at: number;
  collapseRef: React.RefObject<() => void>;
  onDone: () => void;
  onFrame: (f: Frame, from: DOMRect) => void;
  onLeave: () => void;
}) {
  const wrap = React.useRef<HTMLDivElement>(null);
  const bg = React.useRef<HTMLDivElement>(null);
  const root = React.useRef<HTMLDivElement>(null);
  const head = React.useRef<HTMLDivElement>(null);
  const close = React.useRef<HTMLButtonElement>(null);
  const done = React.useRef(onDone);
  React.useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  const [still] = React.useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  // wait (decoding, unseen), open, or closing
  const phase = React.useRef<"wait" | "open" | "closing">(still ? "open" : "wait");
  const reopen = React.useRef<() => void>(() => {});
  const list = React.useMemo<Frame[]>(
    () => (frames?.length ? frames.map(([src, r, alt, color]) => ({ p: 0, src, r, alt, color })) : [{ p: 0, src: w.cover, r: 4 / 3, alt: w.name }]),
    [frames, w],
  );
  /* FLIP on the compositor (WAAPI, transform and opacity only): each frame is drawn on the cover's place and lets go to
     its own, a few at a time. A class toggle lost the race with React's commit and the frames jumped (screencast,
     2026-12-20). Every reversal starts from the value on screen, so an interrupt never jumps. */
  React.useLayoutEffect(() => {
    const r0 = root.current!,
      wr = wrap.current!,
      pfs = [...r0.querySelectorAll<HTMLElement>(".cv-pf")];
    phase.current = still ? "open" : "wait";
    const focus = () => close.current?.focus({ preventScroll: true });
    if (still) {
      focus();
      collapseRef.current = () => done.current();
      return;
    }
    // Each frame's own place in the layer's content, measured before anything moves it.
    const R = r0.getBoundingClientRect();
    const boxes = pfs.map((f) => {
      const b = f.getBoundingClientRect();
      return { x: b.left - R.left, y: b.top - R.top + r0.scrollTop, w: b.width };
    });
    const cover = (k: number) =>
      `translate(${from.left - R.left - boxes[k].x}px,${from.top - R.top - boxes[k].y + r0.scrollTop}px) scale(${from.width / (boxes[k].w || 1)})`;
    let anims: Animation[] = [];
    let live = true;
    const fly = (open: boolean, first = false) => {
      // read every value on screen before any animation is cancelled, then start from them
      const now = first ? null : pfs.map((f) => getComputedStyle(f)).map((cs) => [cs.transform, cs.opacity]);
      const op = (el: HTMLElement | null) => (first ? "0" : getComputedStyle(el!).opacity);
      const hOp = op(head.current),
        bOp = op(bg.current);
      for (const a of anims) a.cancel();
      const d = open ? 550 : 360,
        easing = open ? EASE_IN : EASE_BACK,
        fill: FillMode = open ? "backwards" : "forwards";
      anims = pfs.map((f, k) =>
        f.animate(
          open
            ? [{ transform: now ? now[k][0] : cover(k), opacity: now ? now[k][1] : 1 }, { transform: "none", opacity: 1 }]
            : [{ transform: now![k][0], opacity: now![k][1] }, { transform: cover(k), opacity: 0 }],
          { duration: d, delay: first ? Math.min(k, 14) * 22 : 0, easing, fill },
        ),
      );
      anims.push(
        head.current!.animate([{ opacity: hOp }, { opacity: open ? 1 : 0 }], { duration: 300, delay: first ? 200 : 0, fill }),
        bg.current!.animate([{ opacity: bOp }, { opacity: open ? 1 : 0 }], { duration: 350, fill }),
      );
      if (!open) {
        const mine = anims;
        Promise.all(mine.map((a) => a.finished))
          .then(() => live && anims === mine && done.current())
          .catch(() => {}); // a reversal cancels these
      }
    };
    collapseRef.current = () => {
      if (phase.current === "closing") return;
      if (phase.current === "wait") return done.current();
      phase.current = "closing";
      fly(false);
    };
    reopen.current = () => {
      if (phase.current !== "closing") return;
      phase.current = "open";
      fly(true);
    };
    /* The flight is set up paused on its first frame while the first screen's photos decode (250ms at most; the press
       already warmed them): every frame lies under the cover, the cover's own photo on top, so nothing shows a change.
       Drawn there, the photos reach the GPU before take-off, not on its first frame (60-80ms at 1440). A frame still
       loading is clear, not its colour. It flies two frames after the decode. */
    wr.style.pointerEvents = "none";
    const tones = pfs.map((f) => f.style.backgroundColor);
    for (const f of pfs) f.style.backgroundColor = "transparent";
    fly(true, true);
    for (const a of anims) a.pause();
    const first = pfs.filter((_, k) => boxes[k].y < r0.clientHeight).map((f) => f.querySelector("img")!);
    let raf = 0;
    Promise.race([Promise.all(first.map((im) => im.decode().catch(() => {}))), new Promise((r) => setTimeout(r, 250))]).then(() => {
      raf = requestAnimationFrame(() =>
        (raf = requestAnimationFrame(() => {
          if (!live || phase.current !== "wait") return;
          phase.current = "open";
          pfs.forEach((f, k) => (f.style.backgroundColor = tones[k]));
          for (const a of anims) a.play();
          wr.style.pointerEvents = "";
          focus();
        })),
      );
    });
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      for (const a of anims) a.cancel();
      wr.style.pointerEvents = "";
    };
  }, [from, collapseRef, still]);
  /* A tap on a cover sends its click after the layer is up, to whatever is now under the finger: a click within 120ms
     of that tap is let go (phone, 2026-12-20: the tap opened a frame too). */
  const ghost = (e: React.MouseEvent) => e.timeStamp - at < 120;
  const closing = () => phase.current === "closing";
  return (
    <div ref={wrap} style={{ display: "contents" }}>
      <div ref={bg} className="cv-proj-bg" />
      <div
        ref={root}
        className="cv-proj"
        role="region"
        aria-label={w.name}
        onClick={(e) => {
          if (closing()) reopen.current();
          else if (!ghost(e) && e.target === e.currentTarget) collapseRef.current();
        }}
      >
        <div ref={head} className="cv-proj-head">
          <div>
            <div className="lbl mute">{w.disciplines.join(", ")}</div>
            <h2>{w.name}</h2>
          </div>
          <div className="cv-proj-acts lbl">
            <Link href={projectHref(w.slug)} onClick={(e) => (ghost(e) || closing() ? e.preventDefault() : onLeave())}>
              Open project
            </Link>
            <button ref={close} type="button" className="cv-q" onClick={(e) => !ghost(e) && !closing() && collapseRef.current()}>
              Close
            </button>
          </div>
        </div>
        <div className="cv-proj-grid" onClick={(e) => !ghost(e) && !closing() && e.target === e.currentTarget && collapseRef.current()}>
          {list.map((f, k) => (
            <button
              key={f.src}
              type="button"
              className="cv-pf"
              // the first frame is the cover: it lies on top while they sit on the cover's place, so nothing swaps at take-off
              style={{ aspectRatio: `1 / ${shape(f.r)}`, backgroundColor: f.color, zIndex: list.length - k }}
              aria-label={f.alt || w.name}
              onClick={(e) => !ghost(e) && !closing() && onFrame(f, e.currentTarget.getBoundingClientRect())}
            >
              {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
              <img {...pfProps(f.src, f.r)} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
