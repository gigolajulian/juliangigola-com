"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useDs } from "@/lib/flags/ds";
import { createPortal } from "react-dom";
import type { Flip as FlipT } from "gsap/Flip";
import { loadFlip } from "@/lib/motion/gsap-lazy";
import { whenIdle } from "@/lib/when-idle";
import { PageFoot } from "@/components/site/foot";
import DISC from "@/lib/work/discipline-order.json";
import { Drift } from "@/components/portfolio/drift";
import { useColorScope, type PickAt } from "@/components/portfolio/use-color-scope";
import { useStripScroll } from "@/components/portfolio/use-strip-scroll";
// The canvas view loads only when it opens, not with every /portfolio visit.
const WorkCanvas = dynamic(() => import("@/components/portfolio/canvas").then((m) => m.WorkCanvas), { ssr: false });
import { projectHref } from "@/lib/work/project-href";
import { Cap, STRIP_SIZES, Tile, altOf, named, workItem, type WorkItem, type WorkPayload } from "@/components/portfolio/work-tiles";
import { FrameTile, FrameView, type FrameItem } from "@/components/portfolio/frame-view";
import { useScopeDraw } from "@/components/portfolio/use-scope-draw";
import { useHeaderSearch } from "@/components/portfolio/use-header-search";
import { useCoverPreload } from "@/components/portfolio/use-cover-preload";
import { CROSS, LOUPE, SearchField, Views } from "@/components/portfolio/work-tools";
import { useWall } from "@/lib/flags/wall";
import { usePfIndex } from "@/lib/flags/pfindex";
import { WorkList } from "@/components/portfolio/work-list";
import { LENSES, ROOMS, roomForCat, type LensKey, type Room } from "@/lib/work/lenses";
import { LensBar, RoomBand, WallSections, jumpTo, useWallModel } from "@/components/portfolio/wall";

// project-viewer.tsx loads the viewer from here.
export { FrameView };

/* JG V3 Portfolio (/portfolio): search, discipline chips, and the
   Grid, Strip and Color views. Best first (lib's order: the vectorscope's
   DOPE list, then the site's running order). */

/* ds: photos the canvas may ask for before it is opened. */
const CV_AHEAD = 12;
const plural = (n: number) => `${n} ${n === 1 ? "project" : "projects"}`;

/** The covers on screen, for the view change below. */
const seen = () =>
  [...document.querySelectorAll<HTMLElement>("#p-work [data-flip-id]")].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  });

/** Writes or clears `?view=canvas` or `?view=strip` on the address in place, with no new history entry: Back from a project lands on the same view. */
const viewUrl = (v?: "canvas" | "strip") => {
  const u = new URL(location.href);
  if (v) u.searchParams.set("view", v);
  else u.searchParams.delete("view");
  if (u.href !== location.href) history.replaceState(history.state, "", u);
};
/* The strip's place, kept for the Back from a project: its filter and how far it was scrolled. */
const STRIP_AT = "portfolio-strip";

/** Writes or clears `?d=<slug>` in place: Back from a project, or a reload, lands on the same filter. */
const filterUrl = (slug?: string) => {
  const u = new URL(location.href);
  if (slug) u.searchParams.set("d", slug);
  else u.searchParams.delete("d");
  if (u.href !== location.href) history.replaceState(history.state, "", u);
};

/* A cold load builds the first FIRST tiles and the rest once idle: building all ~140 at once held the first frame
   (/portfolio profile, Julian: "do that", 2026-12-03). The server HTML carries the same first FIRST, so hydration
   matches; the sitemap still lists every project. Later mounts in the same document build them all at once. */
const FIRST = 24;
const LEFT_AT = "portfolio-y";
let cold = true;

export function WorkIndex({
  work: payload,
  chip = {},
  frames = {},
}: {
  work: WorkPayload[];
  chip?: Record<string, string>;
  frames?: Record<string, FrameItem[]>;
}) {
  /* The payload's one-letter keys as names, once: everything below reads `WorkItem`. */
  const ds = useDs();
  const work = React.useMemo(() => payload.map(workItem), [payload]);
  const [whole, setWhole] = React.useState(!cold);
  const restoreTo = React.useRef(0);
  React.useLayoutEffect(() => {
    cold = false;
    if (whole) return;
    const nav = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type;
    if (nav === "reload" || nav === "back_forward") {
      /* The browser restored scroll before hydration, clamped to the 24-tile page: build it all, then scroll to where
         the visitor left. shortcut: one saved position per tab, so Back to an older /portfolio entry could reuse a newer
         one; key it by history entry if that shows up. */
      const clamped = scrollY > 0 && scrollY >= document.documentElement.scrollHeight - innerHeight - 2;
      if (clamped)
        try {
          restoreTo.current = Number(sessionStorage.getItem(LEFT_AT)) || 0;
        } catch {}
      // eslint-disable-next-line react-hooks/set-state-in-effect -- must commit before paint; one extra render, only on those visits
      return setWhole(true);
    }
    return whenIdle(() => setWhole(true));
  }, [whole]);
  React.useLayoutEffect(() => {
    if (!whole) return;
    if (restoreTo.current > scrollY) scrollTo(0, restoreTo.current);
    restoreTo.current = 0;
    delete document.documentElement.dataset.pfHold;
  }, [whole]);
  React.useEffect(() => {
    const save = () => {
      try {
        sessionStorage.setItem(LEFT_AT, String(Math.round(scrollY)));
      } catch {}
    };
    addEventListener("pagehide", save);
    return () => removeEventListener("pagehide", save);
  }, []);
  const [filter, setFilter] = React.useState("All");
  /* The Wall (flag): the lens sits over the filter, which then holds the room's chip label (wall.tsx). */
  const wall = useWall();
  const index = usePfIndex();
  const [lens, setLens] = React.useState<LensKey>("all");
  const [slot, setSlot] = React.useState<HTMLElement | null>(null);
  const [at, setAt] = React.useState<number | null>(null);
  const closeView = React.useCallback(() => setAt(null), []);
  /* `?d=<slug>`: the retired discipline pages and the site's links land here
     with that chip on. Read after mount, so the page itself stays static. */
  React.useEffect(() => {
    const slug = new URLSearchParams(location.search).get("d") ?? "";
    const d = chip[slug];
    const w = wall ? roomForCat(slug) : null;
    /* eslint-disable react-hooks/set-state-in-effect */
    if (w) {
      // The Wall: that category's lens, and its room unless the lens has only that one.
      setLens(w.lens);
      setFilter(ROOMS[w.lens].length > 1 ? (d ?? "All") : "All");
    } else if (d) setFilter(d);
    else if (wall) {
      // Back to a lens with no room: the history entry kept it (pickLens), the address does not.
      const k = (history.state as { wallLens?: LensKey } | null)?.wallLens;
      if (k && LENSES.some((l) => l.k === k)) setLens(k);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [chip, wall]);
  const [view, setView] = React.useState<"grid" | "strip" | "color">("grid");
  const [back, setBack] = React.useState<"grid" | "strip">("grid");
  /* The canvas lies over whichever view is on, under the page's own title and
     toolbar, which stay where they are: leaving it lands
     where you were. `?view=canvas` opens on it. The address carries it while
     the canvas is on, so Back from a project it opened lands on the canvas again.
     `leaving` keeps it up for its fade out; `cvTop` is the toolbar's lower edge,
     where the canvas starts. */
  const [canvas, setCanvas] = React.useState(false);
  const [leaving, setLeaving] = React.useState(false);
  const [cvTop, setCvTop] = React.useState(0);
  React.useEffect(() => {
    const v = new URLSearchParams(location.search).get("view");
    /* eslint-disable react-hooks/set-state-in-effect */
    if (v === "canvas") setCanvas(true);
    else if (v === "strip") setView("strip");
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  const closeCanvas = React.useCallback(() => {
    viewUrl(view === "strip" ? "strip" : undefined);
    setCanvas(false);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setLeaving(true);
  }, [view]);
  // An effect, so unmounting mid-fade clears the timer.
  React.useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setLeaving(false), 260);
    return () => clearTimeout(t);
  }, [leaving]);
  /* The toolbar only sits in its usual place at the top of the page, so the
     canvas opens there, and starts under the toolbar's last row. */
  /* Canvas on: the title steps down and the toolbar rises under it (v3.css, `cv-on`), by transforms alone, so the
     page under the canvas never reflows and closing it shifts nothing. The canvas's top edge follows the toolbar. */
  React.useLayoutEffect(() => {
    const sec = page.current;
    if (!canvas || !sec) return;
    scrollTo(0, 0);
    /* The toolbar's lower edge as laid out, the lift it gets and the title's scale. `.whead` is a box on desktop and
       `display:contents` elsewhere, where the chips are the last row. Read through any lift already on, so a resize
       mid-slide measures the same. */
    const edge = () => {
      const ty = (e: Element) => parseFloat(getComputedStyle(e).translate.split(" ")[1] ?? "0") || 0;
      // the Wall's lens row (`.wlens`, after `.whead`) is the last row when it is there
      const lens = sec.querySelector<HTMLElement>(".wlens");
      if (lens?.getBoundingClientRect().height) return lens.getBoundingClientRect().bottom - ty(lens);
      /* Without it, the canvas meets the chips themselves (or the scroll bar under them on narrow screens), not
         `.whead`'s padding below them (Julian: no gap between the chips and the tint). */
      const head = sec.querySelector(".whead"),
        up = head && getComputedStyle(head).display !== "contents" ? ty(head) : 0;
      let b = 0;
      for (const e of sec.querySelectorAll<HTMLElement>(".whead > .chips, .whead > .chips-bar")) {
        const r = e.getBoundingClientRect();
        if (!r.height) continue;
        const pad = e.matches(".chips") ? parseFloat(getComputedStyle(e).paddingBottom) || 0 : 0;
        b = Math.max(b, r.bottom - ty(e) - up - pad);
      }
      return b;
    };
    const lift = () => {
      const t = sec.querySelector<HTMLElement>(".pg-head > .pg-t"),
        head = t?.parentElement;
      // Strip and Color have no title over the toolbar
      if (!t || !head || sec.matches(".strip-on, .color-on")) return { s: 1, a: 0, b: 0 };
      const s = Math.min(1, (innerWidth <= 700 ? 28 : 36) / parseFloat(getComputedStyle(t).fontSize)),
        a = Math.max(0, parseFloat(getComputedStyle(head).paddingTop) - 12);
      // and 24px of the space under the title, which was sized for the large one
      return { s, a, b: a + t.offsetHeight * (1 - s) + 24 };
    };
    const set = () => {
      const { s, a, b } = lift();
      sec.style.setProperty("--cv-s", String(s));
      sec.style.setProperty("--cv-a", `${-a}px`);
      sec.style.setProperty("--cv-b", `${-b}px`);
      setCvTop(Math.round(edge() - b));
    };
    // First paint: the canvas starts at the toolbar as it stands; the next frame both slide to their place together.
    setCvTop(Math.round(edge()));
    const id = requestAnimationFrame(set);
    addEventListener("resize", set);
    /* The Wall: opening from down the page scrolls to the top, and the lens bar settles after that first measure, by a
       transition or, under reduced motion, a frame after the header drops back in. Measure again then. */
    const lens = sec.querySelector<HTMLElement>(".wlens");
    let re = 0;
    // and the toolbar's own slide (`--cv-b`): a measure taken during it lands a few px low
    const head = sec.querySelector<HTMLElement>(".whead");
    const settled = (e: TransitionEvent) =>
      (e.target === lens || (e.propertyName === "translate" && (e.target === head || (e.target as Element).parentElement === head))) &&
      set();
    const scrolled = () => {
      cancelAnimationFrame(re);
      re = requestAnimationFrame(() => (re = requestAnimationFrame(set)));
    };
    lens?.addEventListener("transitionend", settled);
    head?.addEventListener("transitionend", settled);
    if (lens) addEventListener("scroll", scrolled, { passive: true });
    return () => {
      cancelAnimationFrame(id);
      cancelAnimationFrame(re);
      removeEventListener("resize", set);
      removeEventListener("scroll", scrolled);
      lens?.removeEventListener("transitionend", settled);
      head?.removeEventListener("transitionend", settled);
    };
  }, [canvas, filter, view]);
  // Open project: the canvas comes down, the address keeps `?view=canvas` for Back.
  const leaveCanvas = React.useCallback(() => setCanvas(false), []);
  /* Grid, strip and color views, and the discipline chips: the covers on
     screen fly from where they were to where they land, new ones fade in
     (GSAP Flip). */
  const flip = React.useRef<ReturnType<typeof FlipT.getState> | null>(null);
  const Flip = React.useRef<typeof FlipT | null>(null);
  // Once idle: gsap's chunks landing in <head> mid-commit restyled the whole page twice on load (/portfolio profile).
  React.useEffect(
    () =>
      whenIdle(() => {
        void loadFlip().then((F) => {
          Flip.current = F;
        });
      }),
    [],
  );
  const flipAt = React.useRef(0); // the page's scroll when the covers were read
  const gridWas = React.useRef<{ el: HTMLElement; r: DOMRect } | null>(null); // and the grid they sat in, for the ones that leave
  /* A chip or a view button answers the click first: `next` is what the visitor picked, painted on the control in this
     frame. The grid is rebuilt two frames later; the click used to hold the page still for 0.4 to 0.8s with nothing
     changed. Not a React transition: under the page boundary that starts a view transition, a page slide on a chip. `next` clears in the same commit as the grid. */
  const [next, setNext] = React.useState<{ filter?: string; view?: "grid" | "strip" | "color"; lens?: LensKey } | null>(null);
  const flipped = (pick: NonNullable<typeof next>, set: () => void) => {
    setNext((n) => ({ ...n, ...pick }));
    // Two frames: the first paints the control. One was not enough, React could commit the grid before that frame was shown.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (Flip.current && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
          const els = seen();
          /* simple: the covers are plain boxes, so Flip skips its matrix pass. That pass inserts and measures a helper
             node in the grid for every cover, a style recalculation each: 800ms on a phone at 4x with eight in view. */
          flip.current = Flip.current.getState(els, { simple: true });
          flipAt.current = scrollY;
          const el = document.querySelector<HTMLElement>("#p-work .wgrid:not(.wghost)");
          gridWas.current = el && { el, r: el.getBoundingClientRect() };
        }
        set();
        setNext(null);
      }),
    );
  };
  const go = (v: typeof view | "canvas") => {
    if (v === "canvas") {
      viewUrl("canvas");
      setCanvas(true);
    } else if (canvas) {
      closeCanvas();
      setView(v);
      viewUrl(v === "strip" ? "strip" : undefined);
    } else
      flipped({ view: v }, () => {
        setView(v);
        viewUrl(v === "strip" ? "strip" : undefined);
      });
  };
  const {
    raw,
    setRaw,
    q,
    rowOn,
    setRowOn,
    unfold,
    setUnfold,
    setTools,
    pin,
    hs,
    setHs,
    refocus: refocusRef,
    close,
  } = useHeaderSearch(canvas, at);
  const [pick, setPick] = React.useState<PickAt | null>(null);
  const page = React.useRef<HTMLElement>(null);
  const strip = React.useRef<HTMLDivElement>(null);
  const lastView = React.useRef(view);
  React.useLayoutEffect(() => {
    const st = flip.current,
      F = Flip.current;
    const swap = lastView.current !== view;
    lastView.current = view;
    if (!st || !F) return;
    flip.current = null;
    const w = strip.current;
    if (w) w.style.overflow = "visible"; // the strip would clip covers flying up into it
    /* A chip in the grid. What leaves is put back where it stood, in a layer of its own, and fades out; React has
       dropped those nodes, so they are free to move. They used to be cut, which left holes.
       - Covers that leave while others stay: each fades out in its place (150).
       - A grid replaced whole (a gallery chip to or from the projects, no cover in common): a plain crossfade, the
         old grid out (250) as the new covers come in (250). */
    const was = swap ? null : gridWas.current;
    gridWas.current = null;
    const here = new Set([...document.querySelectorAll<HTMLElement>("#p-work [data-flip-id]")].map((e) => e.dataset.flipId));
    const gone = st.elementStates.filter((s) => !s.element.isConnected && !here.has(s.id));
    const whole = !!was && !was.el.isConnected;
    /* Covers that stay and land on screen. From a small chip (Chroma) to All they land further down the page: with
       nothing travelling in view, new covers that waited left the grid empty for 120ms (JG - MAC). */
    const travels =
      !whole &&
      st.elementStates.some((s) => {
        if (!s.element.isConnected) return false;
        const r = s.element.getBoundingClientRect();
        return r.bottom > 0 && r.top < innerHeight;
      });
    const sec = page.current;
    let ghost: HTMLDivElement | null = null;
    if (sec && was && (whole || gone.length)) {
      const g = (ghost = document.createElement("div"));
      g.className = whole ? "wghost" : `wghost ${was.el.className}`;
      g.inert = true; // fading out: not for the keyboard or a screen reader
      g.setAttribute("aria-hidden", "true");
      sec.prepend(g);
      const o = g.getBoundingClientRect();
      const dy = flipAt.current - scrollY;
      const put = (e: HTMLElement, r: DOMRect, more: string) => {
        e.style.cssText = `position:absolute;margin:0;left:${r.left - o.left}px;top:${r.top - o.top + dy}px;width:${r.width}px;${more}`;
        g.append(e);
      };
      if (whole) put(was.el, was.r, `height:${was.r.height}px`);
      else
        for (const s of gone) {
          let e = s.element as HTMLElement; // the tile: the top of what React took out
          while (e.parentElement) e = e.parentElement;
          put(e, s.bounds, "");
        }
      g.querySelectorAll("[data-flip-id]").forEach((e) => e.removeAttribute("data-flip-id"));
      void g
        .animate({ opacity: [1, 0] }, { duration: whole ? 250 : 150, easing: "cubic-bezier(.23,1,.32,1)", fill: "forwards" })
        .finished.then(
          () => g.remove(),
          () => g.remove(),
        );
    }
    /* Motion plan item 9 (docs/decisions.md): grid and strip trade places as
       one move, photo 600 on `move`, no stagger, new covers fade in 250, in
       both directions; a chip slides the tiles to their new places, page 400
       on `move`. */
    const tl = F.from(st, {
      simple: true,
      targets: seen(),
      duration: swap ? 0.6 : 0.4,
      ease: "power3.inOut",
      scale: true,
      zIndex: 1, // a cover on its way passes over the ones arriving, not under them
      paused: true,
      // The vectorscope (Color view) opens 40ms apart, the seventh on together.
      stagger: swap && view === "color" ? (i: number) => Math.min(i, 5) * 0.04 : 0,
      // New covers wait 120ms while covers still travel in view, so they do not land on one that has not left its place yet.
      onEnter: (els) =>
        els.forEach((e) =>
          e.animate(
            { opacity: [0, 1] },
            { duration: 250, delay: travels ? 120 : 0, fill: "backwards", easing: "cubic-bezier(.23,1,.32,1)" },
          ),
        ),
      onComplete: () => {
        if (w) w.style.overflow = "";
      },
    });
    /* The caption under a cover does not slide with it: it fades in as the covers land, not alone at the new place. */
    const caps = travels || swap
      ? seen().flatMap((e) => {
          const c = e.parentElement?.querySelector(".wt-c");
          return c
            ? [c.animate({ opacity: [0, 1] }, { duration: 200, delay: swap ? 500 : 300, fill: "backwards", easing: "cubic-bezier(.23,1,.32,1)" })]
            : [];
        })
      : [];
    /* Started two frames after the commit: the frame that builds the new grid is a long one, and a timeline started
       inside it had run a third of its way before anything was drawn. */
    let raf = requestAnimationFrame(() => (raf = requestAnimationFrame(() => tl.play())));
    return () => {
      cancelAnimationFrame(raf);
      tl.progress(1);
      caps.forEach((c) => c.cancel());
      ghost?.remove();
    };
  }, [view, filter, lens]);
  const bar = React.useRef<HTMLDivElement>(null);
  const chips = React.useRef<HTMLDivElement>(null);
  const chipsBar = React.useRef<HTMLDivElement>(null);
  const cv = React.useRef<HTMLCanvasElement>(null);

  const counts = React.useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of work) for (const d of p.disciplines) c[d] = (c[d] ?? 0) + 1;
    return c;
  }, [work]);
  const order = React.useMemo(
    /* Julian's order from the Work Order page, then any new discipline by count. */
    () => {
      const rank = (d: string) => DISC.indexOf(d) + 1 || DISC.length + 1;
      return Object.keys(counts).sort((a, b) => rank(a) - rank(b) || counts[b] - counts[a]);
    },
    [counts],
  );
  // The Wall: its lens and room already chose the projects (and their order); the search narrows them.
  const wm = useWallModel(work, chip, frames, lens, filter, wall);
  const list = React.useMemo(
    () =>
      wm.list.filter(
        (p) =>
          (wall || filter === "All" || p.disciplines.includes(filter)) &&
          (!q || `${p.name} ${p.disciplines.join(" ")} ${p.credits}`.toLowerCase().includes(q)),
      ),
    [wm.list, wall, filter, q],
  );
  /* The canvas always shows every frame: a chip or a
     search sorts its projects to the front, the rest follow. */
  const field = React.useMemo(() => [...list, ...work.filter((p) => !list.includes(p))], [list, work]);
  /* A gallery chip with no search shows its frames, not its one cover. */
  const shown = !q ? frames[filter] : undefined;
  /* The Wall, under a lens with 2+ rooms: a room picked gets its band; none picked, the grid is one section per room. */
  const lensMulti = wall && wm.rooms.length > 1;
  const band = lensMulti && !q ? wm.room : null;
  const secs = lensMulti && !wm.room && !q && view === "grid";
  /* The strip runs a gallery out too: its chip shows every frame, and under
     All a gallery's project opens into its frames where it sits, its caption
     on the first. Cover Art stays one cell under All. */
  const cells = React.useMemo(
    (): ({ f: FrameItem; p?: WorkItem } | { f?: undefined; p: WorkItem })[] =>
      shown
        ? shown.map((f) => ({ f }))
        : list.flatMap((p): ({ f: FrameItem; p?: WorkItem } | { f?: undefined; p: WorkItem })[] => {
            const g = p.disciplines.find((d) => d !== "Cover Art" && frames[d]);
            const own = g ? frames[g].filter((f) => f.s === p.slug) : [];
            return own.length ? own.map((f, i) => ({ f, p: i ? undefined : p })) : [{ p }];
          }),
    [shown, list, frames],
  );
  const stripFrames = React.useMemo(() => cells.flatMap((c) => (c.f ? [c.f] : [])), [cells]);
  const warm = useCoverPreload(view, list, cells, shown, strip);
  /* ds: the canvas loads ahead (mock N9). Its code and frame list once the page has been idle a moment (two requests);
     the first photos only when the pointer or the keyboard reaches the view buttons (CV_AHEAD at most, once a visit).
     Save-Data and slow lines get neither. The site once hit the Workers request cap by loading ahead: keep this small. */
  const cvWarm = React.useRef(0);
  const warmCanvas = React.useCallback(
    (photos: number) => {
      const net = navigator.connection;
      if (!ds || cvWarm.current > photos || net?.saveData || /2g|3g/.test(net?.effectiveType ?? "")) return;
      cvWarm.current = photos + 1;
      void import("@/components/portfolio/canvas").then((m) => m.warmCanvas(field, photos)).catch(() => {});
    },
    [ds, field],
  );
  React.useEffect(() => {
    if (!ds) return;
    const t = setTimeout(() => warmCanvas(0), 2500);
    return () => clearTimeout(t);
  }, [ds, warmCanvas]);

  const { scope, scoreSet } = useColorScope(view, pick);
  const res =
    view === "color" && pick
      ? list
          .map((p) => [p, scoreSet(p.slug)] as const)
          .filter(([, sc]) => sc > 0.12)
          .sort((a, b) => b[1] - a[1])
          .map(([p]) => p)
      : list;

  const pickAt = useScopeDraw(view, list, scope, pick, setPick, cv);

  /* Strip: the progress bar follows the rail. */
  const stripBar = React.useCallback(() => {
    const s = strip.current,
      b = bar.current?.firstElementChild as HTMLElement | null;
    if (!s || !b) return;
    const m = s.scrollWidth - s.clientWidth;
    b.style.transform = `scaleX(${m > 0 ? s.scrollLeft / m : 1})`; // a scale, not a width: no layout per scroll frame
  }, []);
  useStripScroll(view, cells, strip, stripBar);
  /* Back from a project: the strip is where it was left. Declared after useStripScroll, which sends the rail to the start. */
  const stripLeft = React.useRef(0);
  const stripFor = React.useRef("");
  const stripWas = React.useRef<{ f?: string; x?: number } | null>(null);
  React.useEffect(() => {
    // only a visit that opened on the strip (Back, a reload) takes the saved place; a later pick of the view starts at the left
    if (new URLSearchParams(location.search).get("view") !== "strip") return;
    try {
      // `||`: development's second run of this effect finds the key already cleared by the first run's cleanup
      stripWas.current = JSON.parse(sessionStorage.getItem(STRIP_AT) ?? "null") || stripWas.current;
    } catch {}
  }, []);
  React.useEffect(() => {
    if (view !== "strip") stripLeft.current = 0;
    const s = strip.current;
    if (view !== "strip" || !whole || !s) return;
    stripFor.current = filter;
    const at = stripWas.current;
    if (at?.x && at.f === filter) {
      s.scrollLeft = at.x;
      if (s.scrollLeft >= at.x - 2) stripWas.current = null; // landed: used once
    }
    stripLeft.current = s.scrollLeft;
  }, [view, whole, filter, cells]);
  React.useEffect(
    () => () => {
      // the rail is gone by now: the last scroll seen stands in for it
      if (stripLeft.current > 0) sessionStorage.setItem(STRIP_AT, JSON.stringify({ f: stripFor.current, x: stripLeft.current }));
      else sessionStorage.removeItem(STRIP_AT);
    },
    [],
  );

  /* Chips: one row at every width, a fade on the cut chip, and a progress
     line up to tablets. */
  const syncChips = React.useCallback(() => {
    const c = chips.current,
      i = chipsBar.current?.firstElementChild as HTMLElement | null;
    if (!c || !i) return;
    const m = c.scrollWidth - c.clientWidth,
      f = m > 0 ? c.scrollLeft / m : 1,
      vis = m > 0 ? c.clientWidth / c.scrollWidth : 1;
    i.style.width = `${vis * 100}%`;
    i.style.marginLeft = `${f * (1 - vis) * 100}%`;
    c.classList.toggle("at-end", f > 0.98);
  }, []);
  React.useEffect(() => {
    syncChips();
    addEventListener("resize", syncChips);
    /* A mouse wheel has no sideways motion: over the row it scrolls the
       chips until they run out, then the page again. */
    const c = chips.current;
    const wheel = (e: WheelEvent) => {
      if (!c || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const m = c.scrollWidth - c.clientWidth;
      if (e.deltaY > 0 ? c.scrollLeft >= m - 1 : c.scrollLeft <= 0) return;
      e.preventDefault();
      c.scrollLeft += e.deltaY;
    };
    c?.addEventListener("wheel", wheel, { passive: false });
    return () => {
      removeEventListener("resize", syncChips);
      c?.removeEventListener("wheel", wheel);
    };
  }, [syncChips]);

  const viewOn = next?.view ?? view; // what the buttons show: the pick, then the view once it is up
  const filterOn = next?.filter ?? filter;
  const rep = canvas ? "canvas" : viewOn === "color" ? back : viewOn;
  const fold = (act: () => void) => {
    if (!unfold && matchMedia("(max-width: 700px)").matches) return setUnfold(true);
    act();
    setUnfold(false);
  };
  /* The Wall's controls: a tab, a room chip, a section's name. They go through `flipped`, so the covers fly as a chip's do.
     A pick from far down the page starts at the top of its list, just under the sticky bar. */
  const lensOn = next?.lens ?? lens;
  const roomOn = wall && lensOn !== "all" ? (wm.rooms.find((r) => wm.label(r) === filterOn) ?? null) : null;
  // Where the search and the view buttons ride once their row has scrolled away: the lens row, or the header.
  const dock = () => (wall ? slot : document.getElementById("hdr-tools"));
  const wallTop = () => {
    const t = (document.querySelector("#p-work .wtools")?.getBoundingClientRect().bottom ?? 0) + scrollY - (document.querySelector(".site-hdr")?.getBoundingClientRect().height ?? 0);
    if (scrollY > t) scrollTo(0, t);
  };
  const pickRoom = (r: Room | null) => {
    const d = r ? wm.label(r) : "All";
    if (d === filterOn) return;
    flipped({ filter: d }, () => {
      setFilter(d);
      wallTop();
    });
    filterUrl(r?.cats[0]);
  };
  const pickLens = (k: LensKey) => {
    if (k === lensOn) return filterOn === "All" ? undefined : pickRoom(null);
    flipped({ lens: k, filter: "All" }, () => {
      setLens(k);
      setFilter("All");
      wallTop();
    });
    filterUrl();
    history.replaceState({ ...history.state, wallLens: k }, "");
  };
  // A chip jumps to its section; once a room is picked it is a selector, and tapping the pressed one goes back to the sections.
  const pickChip = (r: Room) => {
    if (roomOn) pickRoom(roomOn === r ? null : r);
    else if (view !== "grid" || canvas || q || !jumpTo(r.k)) pickRoom(r);
  };
  /* 1 to 6 pick a lens, Esc steps back (out of a room first). Not in a field, the viewer or the canvas, nor with a modifier. */
  React.useEffect(() => {
    if (!wall) return;
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing || canvas || at !== null) return;
      if ((e.target as HTMLElement | null)?.closest?.("input,textarea,select,[contenteditable],dialog") || document.querySelector("dialog[open]")) return;
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= LENSES.length) pickLens(LENSES[n - 1].k);
      else if (e.key === "Escape" && (filterOn !== "All" || lensOn !== "all")) {
        if (roomOn) pickRoom(null);
        else pickLens("all");
      } else return;
      e.preventDefault();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });
  const searchField = (head: boolean) => <SearchField head={head} raw={raw} setRaw={setRaw} setRowOn={setRowOn} close={close} />;
  const views = (
    <Views
      canvas={canvas}
      view={viewOn}
      back={back}
      setBack={setBack}
      go={go}
      unfold={unfold}
      fold={fold}
      rep={rep}
      warm={warm}
      warmCanvas={() => warmCanvas(CV_AHEAD)}
    />
  );

  return (
    <div className="v3 contents">
      <Drift k={`${view}|${filter}|${q}|${list.length}|${whole}`} />
      <section
        ref={page}
        className={
          (view === "strip" ? "v3page strip-on" : view === "color" ? "v3page color-on" : "v3page") +
          // Canvas on: everything under the toolbar hides once the canvas has faded in over it.
          (canvas ? " cv-on" : "") +
          (wall ? " wall-on" : "")
        }
        id="p-work"
      >
        <div className="pg-head">
          <h1 className="pg-t">{wall || filter === "All" ? "Portfolio" : filter}</h1>
        </div>
        {/* One sticky glass bar on desktop; display:contents elsewhere. */}
        <div className="whead">
          <div className={rowOn ? "wtools lbl on" : "wtools lbl"} ref={setTools}>
            {searchField(false)}
            {views}
            {/* Touch only (v3.css): closes the search, as Cancel does on iOS. */}
            <button
              type="button"
              className="wclose"
              aria-label="Close search"
              tabIndex={rowOn ? 0 : -1}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                setRaw("");
                (document.activeElement as HTMLElement | null)?.blur();
                setRowOn(false);
              }}
            >
              {CROSS}
            </button>
          </div>
          <div className="chips lbl" ref={chips} role="group" aria-label="Filter by discipline" onScroll={syncChips}>
            {["All", ...order].map((d) =>
              // Cover art and Brand campaigns are pages of their own (next.config.ts sends the old `?d=` there).
              chip.coverart === d || chip.campaigns === d ? (
                <Link key={d} href={chip.coverart === d ? "/portfolio/coverart" : "/brand-campaigns"}>
                  {d}
                </Link>
              ) : (
                <button
                  key={d}
                  type="button"
                  aria-pressed={d === filterOn}
                  onClick={() => {
                    if (d === filterOn) return;
                    flipped({ filter: d }, () => setFilter(d));
                    filterUrl(Object.keys(chip).find((k) => chip[k] === d));
                  }}
                >
                  {d}
                  {/* The count only on the chip that is on (Julian). */}
                  {d === filterOn && (d === "All" || counts[d] > 1) ? <span>{d === "All" ? work.length : counts[d]}</span> : null}
                </button>
              ),
            )}
          </div>
          <div className="chips-bar" ref={chipsBar}>
            <i />
          </div>
        </div>
        {wall ? (
          <LensBar
            pressed={lensOn}
            lens={lens}
            counts={wm.counts!}
            rooms={wm.rooms}
            room={roomOn}
            count={wm.count}
            onLens={pickLens}
            onRoom={pickChip}
            setSlot={setSlot}
          />
        ) : null}
        {band ? <RoomBand lens={lens} room={band} n={shown ? shown.length : wm.count(band)} frames={!!shown} /> : null}
        {/* With the band up its count is the band's: the line stays for a screen reader. */}
        <p className={band ? "wnote lbl mute sr-only" : "wnote lbl mute"} aria-live="polite">
          {q ? `${plural(list.length)} matching “${q}”` : shown ? `${shown.length} frames` : plural(list.length - (wall ? list.filter((p) => wm.second.has(p.slug)).length : 0))}
        </p>
        {q && !list.length ? <p className="wnone mute">Nothing matches that search yet.</p> : null}
        {view === "grid" && shown ? (
          <div className={shown.every((f) => f.sq) ? "wgrid wframes square" : "wgrid wframes"}>
            {shown.map((f, n) => (
              <FrameTile key={f.src} f={f} first={n < 12} onOpen={() => setAt(n)} />
            ))}
          </div>
        ) : null}
        {view === "strip" ? (
          <FrameView list={stripFrames} at={at} onGo={setAt} onClose={closeView} />
        ) : shown ? (
          <FrameView list={shown} at={at} onGo={setAt} onClose={closeView} />
        ) : null}
        {view === "grid" && !shown && secs ? (
          <WallSections
            lens={lens as Exclude<LensKey, "all">}
            list={list}
            cats={wm.cats}
            second={wm.second}
            frames={frames}
            label={wm.label}
            count={wm.count}
            whole={whole}
            first={FIRST}
            onRoom={pickRoom}
          />
        ) : null}
        {view === "grid" && !shown && !secs && index ? <WorkList list={whole ? list : list.slice(0, FIRST)} /> : null}
        {view === "grid" && !shown && !secs && !index ? (
          <div className="wgrid">
            {(whole ? list : list.slice(0, FIRST)).map((p, n) => (
              /* Eight eager: every first-screen row at every width plus at most one more, all within 1.5 screens (12 put a
                 third row, 1.6 screens down, at 1440). The rest stay lazy; useCoverPreload asks for them ahead of the scroll. */
              <Tile key={p.slug} p={p} first={n < 8} dim={wm.second.has(p.slug)} />
            ))}
          </div>
        ) : null}
        {view === "strip" ? (
          <>
            {/* A new chip starts its own strip at the start: the frames it shares with All kept the old scroll. */}
            <div
              className="wstrip"
              key={filter}
              ref={strip}
              onScroll={(e) => {
                stripLeft.current = e.currentTarget.scrollLeft;
                stripBar();
              }}
            >
              {cells.map(({ f, p }, n) => {
                /* Name, then discipline, both on the photo, as in the grid. */
                const cap = p ? <Cap p={p} cls="sc-n" /> : null;
                if (!f)
                  return (
                    <figure key={p.slug} className="sc" data-flip-id={p.slug}>
                      <Link href={projectHref(p.slug)} aria-label={named(p)}>
                        <Image src={p.cover} alt={altOf(p)} fill sizes={STRIP_SIZES} decoding="sync" loading={n < 4 ? "eager" : "lazy"} />
                        {cap}
                      </Link>
                    </figure>
                  );
                const i = stripFrames.indexOf(f);
                return (
                  <figure key={f.src} className={f.wide ? "sc wide" : f.sq ? "sc sq" : "sc"} data-flip-id={f.src}>
                    {/* Opens full size, as in the grid. */}
                    <a
                      href={f.src}
                      onClick={(e) => {
                        e.preventDefault();
                        setAt(i);
                      }}
                    >
                      <Image src={f.src} alt={f.alt} fill sizes={STRIP_SIZES} loading={n < 4 ? "eager" : "lazy"} />
                      {/* Hover shows the back. The strip swipes sideways, so no label
                          here: the viewer's bar has the switch. */}
                      {f.back ? <Image className="bk" src={f.back.src} alt="" fill sizes={STRIP_SIZES} loading="lazy" /> : null}
                      {cap}
                    </a>
                  </figure>
                );
              })}
            </div>
            <div className="wbar" ref={bar}>
              <i />
            </div>
          </>
        ) : null}
        {view === "color" ? (
          <div className="wscope">
            <div className="sc-panel">
              <div className="sc-head lbl">
                <span>Color</span>
                <button type="button" className="sc-x mute" hidden={!pick} onClick={() => setPick(null)}>
                  All the work
                </button>
              </div>
              <canvas ref={cv} aria-label="Vectorscope of every cover. Click a color to find it in the work." onClick={pickAt} />
              <p className="lbl mute">{pick ? `${plural(res.length)} in this color` : "All the work, strongest light first"}</p>
              <p className="sc-tip">Click the scope to find a color in the work. Click the point again to let it go.</p>
            </div>
            <div className="sc-res">
              {res.slice(0, 8).map((p) => (
                <Tile key={p.slug} p={p} swatch={scope?.[p.slug]?.w} />
              ))}
              {!res.length ? <p className="mute">Nothing in this color yet.</p> : null}
            </div>
          </div>
        ) : null}
        {pin &&
          dock() &&
          createPortal(
            <div className={hs ? "htools lbl open" : "htools lbl"}>
              {hs ? (
                <>
                  {searchField(true)}
                  <button type="button" className="hbtn" aria-label="Close search" onClick={close}>
                    {CROSS}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="hbtn"
                  ref={(el) => {
                    if (el && refocusRef.current) {
                      refocusRef.current = false;
                      el.focus();
                    }
                  }}
                  aria-expanded={false}
                  data-on={q ? "" : undefined}
                  aria-label={q ? `Search the work, showing matches for ${q}` : "Search the work"}
                  title="Search the work"
                  onClick={() => setHs(true)}
                >
                  {LOUPE}
                </button>
              )}
              {views}
            </div>,
            dock()!,
          )}
        {canvas || leaving
          ? createPortal(
              <div className="v3">
                <WorkCanvas list={field} onClose={closeCanvas} onLeave={leaveCanvas} out={leaving} top={cvTop} />
              </div>,
              document.body,
            )
          : null}
        <PageFoot />
      </section>
    </div>
  );
}
