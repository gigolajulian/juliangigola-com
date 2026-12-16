import { bake, foreign } from "@/components/site/nav-ink";
import { heroSettleLite } from "@/lib/flags/hero-settle";
import { homefix } from "@/lib/flags/homefix";
import { clamp, type Ctx, type Driver } from "./engine";

/* Hero wall travel (spec 3.2). Held (D): the wall travels up through the hold,
   each column trailing by its lag A, and the name block leaves once at the end.
   Not held: the page scrolls the wall itself and the columns only drift. */

const WALL = 2640; // wall height with four rows, design px (mtscroll.css); measured off the columns below, since wide screens show six
const TAIL = 264; // ground left under the last row when the travel ends, so "See the work" sits under the photos with room above it
const LAG_MAX = 2400;
const END_D = [280, 0, 70]; // how far each of the three locked columns has dropped behind when the travel ends, design px: mirrors the ends 0.12, 0, 0.2 gave at 1440x900
const DRIFT = [40, 22]; // phone drift caps, px, per column
const FLIP = 1300; // the idle wall's card turn, ms

type Part = { el: HTMLElement; lag: number; col: number; lastY: number };

type State = {
  cols: Part[];
  figs: Part[];
  caps: HTMLElement[];
  letters: HTMLElement[];
  wall: HTMLElement | null;
  texts: HTMLElement[];
  ctas: HTMLElement | null;
  more: HTMLElement | null;
  /** `?homefix`: See the work's top in page px, measured on the engine's rebox, so sink() reads no layout a frame */
  moreY: number;
  name: HTMLElement | null;
  scroll: number;
  mode: "" | "d" | "p" | "t";
  exit: number;
  unit: number;
  sizeKey: string;
  wallH: number;
  out: boolean;
  toned: number;
  tonedY: number;
  /** `?settle=1`: while the splash is up only the retone's landing and follow passes tone the captions (the engine's frames do not) */
  lite?: boolean;
};

const ink = (n: Node) => {
  const r = document.createRange();
  r.selectNodeContents(n);
  return r.getBoundingClientRect();
};

/* Gone, but still there for a screen reader. VoiceOver in Safari scrolls the page far down when it lands on the name (the stage is sticky), and
   visibility:hidden would take the tagline and the buttons out of its tree before its next step, reading the name, then the wall.
   So a gone block is see-through, takes no clicks and leaves the tab order, and nothing more. */
function park(ctas: HTMLElement | null, on: boolean, why: "out" | "past" = "out") {
  if (!ctas) return;
  // two reasons, either is enough: the name has left (out), or the whole hero is above the window (past: a phone's name never leaves)
  ctas.toggleAttribute("data-park-" + why, on);
  const out = ctas.hasAttribute("data-park-out") || ctas.hasAttribute("data-park-past");
  ctas.style.pointerEvents = out ? "none" : "";
  for (const a of ctas.querySelectorAll("a,button")) {
    if (out) a.setAttribute("tabindex", "-1");
    else a.removeAttribute("tabindex");
  }
}

/* The name's way out, the same on every layout: the whole block fades as one piece, no lift, and is gone as See the work's top edge enters the window.
   It takes the last three quarters of the scroll up to that point,
   a soft start and then an even pace (t*t*(2-t)), not the s-curve whose middle ran at 1.5 times the scroll. */
function sink(st: State, ctx: { vh: number; vw: number; top: number; y: number; fresh: boolean }) {
  // a phone's masthead scrolls away in the flow (mtscroll.css): no fade, it is out once the name has passed under the bar
  if (ctx.vw < 600 && st.name) {
    const bar = document.querySelector(".site-hdr")?.getBoundingClientRect().bottom ?? 56;
    const out = (st.texts[0]?.getBoundingClientRect().bottom ?? 0) <= bar;
    st.name.style.opacity = "";
    if (out === st.out) return;
    st.out = out;
    park(st.ctas, out);
    document.documentElement.toggleAttribute("data-mt-nameout", out);
    return;
  }
  // `?homefix`: the button sits still in the page (held, it is pinned to the hero's foot), so its box is kept between reboxes
  if (st.more && homefix() && (ctx.fresh || Number.isNaN(st.moreY))) st.moreY = st.more.getBoundingClientRect().top + ctx.y;
  const gap = st.more ? (homefix() ? st.moreY - ctx.y : st.more.getBoundingClientRect().top) - ctx.vh : 0;
  const t = clamp(1 - gap / Math.max(1, 0.75 * (gap - ctx.top)));
  const e = Math.round(t * t * (2 - t) * 1000) / 1000;
  if (!st.name || e === st.exit) return;
  st.exit = e;
  st.out = e >= 1;
  st.name.style.opacity = e ? String(1 - e) : "";
  park(st.ctas, st.out);
  // the bar's wordmark comes in as the big name is out, and goes as it comes back (mtscroll.css)
  document.documentElement.toggleAttribute("data-mt-nameout", st.out);
}

/* No photo caption runs through the name, the tagline or the buttons: a caption whose box overlaps any of them hides
   (hero.css fades it) and comes back once clear. No margin round them, so a caption only near the name stays (Julian,
   2026-12-04, "Captions only hide when the name actually touches them"). Held layout only. */
const PAD = 0;

/* The tagline's colour, a letter at a time: black or white with what is under it, grey over the white page (mtscroll.css holds the
   colours). Each wall photo is read once into a 12 by 16 grid of brightness; a letter looks up the cells under it. No blend mode, so no Safari layer rules. */
const GW = 12,
  GH = 16,
  LIGHT = 120; // LIGHT: a cell this bright (0 to 255) takes black text
/** `?homefix`: photos being shrunk; a letter over one keeps the tone it has until the grid lands. */
const BAKING = new WeakSet<HTMLImageElement>();
/** The mounted hero's retone: a grid that lands after its pass gets one more pass. */
let baked: (() => void) | null = null;
const LUM = new WeakMap<HTMLImageElement, { src: string; g: Uint8ClampedArray | null }>();
function grid(im: HTMLImageElement) {
  if (!im.complete || !im.naturalWidth) return null;
  const src = im.currentSrc || im.src;
  const had = LUM.get(im);
  if (had && had.src === src) return had.g;
  // another host with no CORS mode (a preview reads live's resizer): unreadable, and WebKit logs the try even when caught
  if (foreign(src, im)) return (LUM.set(im, { src, g: null }), null);
  // `?homefix`: shrunk off the main thread (nav-ink bake), the word keeps its colour for the frame or two that takes
  if (homefix()) {
    LUM.set(im, { src, g: null });
    BAKING.add(im);
    bake(im, GW, GH).then((d) => {
      BAKING.delete(im);
      if (!d || LUM.get(im)?.src !== src) return;
      const g = new Uint8ClampedArray(GW * GH);
      for (let i = 0; i < g.length; i++) g[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
      LUM.set(im, { src, g });
      baked?.();
    });
    return null;
  }
  let g: Uint8ClampedArray | null = null;
  try {
    const c = document.createElement("canvas");
    c.width = GW;
    c.height = GH;
    const x = c.getContext("2d", { willReadFrequently: true });
    if (x) {
      x.drawImage(im, 0, 0, GW, GH);
      const d = x.getImageData(0, 0, GW, GH).data;
      g = new Uint8ClampedArray(GW * GH);
      for (let i = 0; i < g.length; i++) g[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
    }
  } catch {
    g = null; // a canvas the browser will not let us read: the word keeps the theme's colour
  }
  LUM.set(im, { src, g });
  return g;
}
/** Calls `fn` as the given animations end. Lite: once, after the last of them (a cancelled one counts as ended); otherwise once per animation. */
export function onSettled(as: Pick<Animation, "finished">[], fn: () => void, once: boolean) {
  if (!once) return as.forEach((a) => a.finished.then(fn, () => {}));
  void Promise.all(as.map((a) => a.finished.catch(() => {}))).then(fn);
}

/** The captions take the tone of the photo under each word. Throttled through `toned` and `tonedY`, the last pass and its scroll. */
function toneCaptions(st: Pick<State, "letters" | "wall" | "toned" | "tonedY" | "lite">, via = false) {
  const wallEl = st.wall;
  if (!st.letters.length || !wallEl) return;
  // the captions are hidden until the splash lands (mtscroll.css), and hit tests on the moving wall cost a restyle each: start at state 3
  if (/^[12]$/.test(document.documentElement.dataset.mtIntro ?? "")) return;
  if (st.lite && !via && "mtIntro" in document.documentElement.dataset) return; // state 3: the engine's frames made ten passes here
  /* A pass cost 51 hit tests: 5 to 8ms at 1440, 52ms on a phone-speed CPU, and it ran every frame, idle included (measured on live).
     Now ten passes a second at most (the colour takes .15s to change anyway), and a word is hit tested at its two ends: the same photo under both
     is the photo under the whole word. Only a word that straddles two photos goes letter by letter. About 17 hit tests a pass.
     shortcut: a third photo lying on top of a word's middle only is missed, go back to a test a letter if a layout ever does that. */
  const now = performance.now();
  // standing still, only an idle photo swap can change what is under a letter: three passes a second cover that
  if (now - st.toned < (scrollY === st.tonedY ? 280 : 100)) return;
  st.tonedY = scrollY;
  st.toned = now;
  const rs = st.letters.map((w) => w.getBoundingClientRect());
  /* The photo a visitor sees at this point: a hit test, top first. Scanning the photo boxes took the first box in the document that held the point, and on an
     iPhone that was a photo lying under another one. The name block takes no pointer events, so it is not in the way.
     While a swap develops, the incoming photo counts once it has cut in. Off screen there is nothing to hit: bare page. */
  const seen = (n: Element | null): n is HTMLImageElement =>
    n instanceof HTMLImageElement &&
    wallEl.contains(n) &&
    n.complete &&
    !!n.naturalWidth &&
    (!n.classList.contains("mt-dev") || n.hasAttribute("data-on"));
  const hit = (r: DOMRect) => document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find(seen) ?? null;
  /* The splash makes #main inert (intro/index.tsx) and an inert page takes no hit tests: the tagline fading in found bare page and turned only
     once the splash ended (Mac QA, #2203). Lifted for this pass only and set back before anything else runs, so no tap or key can land in between.
     Photo boxes cannot stand in: hidden photos lie under the seen ones there. */
  const lid = wallEl.closest<HTMLElement>("[inert]");
  if (lid) lid.inert = false;
  const ts: string[] = [];
  try {
    let wd: Element | null = null;
    let same: HTMLImageElement | null | undefined;
    for (let n = 0; n < st.letters.length; n++) {
      const w = st.letters[n],
        r = rs[n];
      ts[n] = "";
      if (!r.width) continue;
      const cy = r.top + r.height / 2;
      const word = w.parentElement?.classList.contains("wd") ? w.parentElement : null;
      if (!word) same = undefined;
      else if (word !== wd) {
        let z = n;
        while (st.letters[z + 1]?.parentElement === word) z++;
        const a = hit(r);
        same = z === n || a === hit(rs[z]) ? a : undefined;
      }
      wd = word;
      const im = same !== undefined ? same : hit(r);
      let t = "p"; // bare page
      if (im) {
        const g = grid(im);
        if (!g) t = BAKING.has(im) ? (w.dataset.tone ?? "") : "";
        else {
          // object-fit: cover, centred: where the letter falls in the whole picture
          const b = im.getBoundingClientRect();
          const k = Math.max(b.width / im.naturalWidth, b.height / im.naturalHeight),
            dw = im.naturalWidth * k,
            dh = im.naturalHeight * k;
          const at = (x: number) => Math.floor(clamp((x - b.left + (dw - b.width) / 2) / dw, 0, 0.999) * GW);
          const row = Math.floor(clamp((cy - b.top + (dh - b.height) / 2) / dh, 0, 0.999) * GH) * GW;
          const c0 = at(Math.max(r.left, b.left)),
            c1 = at(Math.min(r.right, b.right));
          let sum = 0;
          for (let c = c0; c <= c1; c++) sum += g[row + c];
          // a letter across the photo's edge belongs to whichever side holds most of it: the hit test alone is off by a pixel there
          t = Math.min(r.right, b.right) - Math.max(r.left, b.left) < r.width / 2 ? "p" : sum / (c1 - c0 + 1) >= LIGHT ? "k" : "w";
        }
      }
      ts[n] = t;
    }
  } finally {
    if (lid) lid.inert = true;
  }
  // one tone per word: a word takes what most of its letters sit on, so it turns whole and never splits black and white.
  // A letter over the bare page, where a word hangs past its photo, keeps the page tone: the photo's white is lost on the light page (QA, #1203).
  const lines = new Map<Element, number[]>();
  rs.forEach((r, n) => {
    const k = st.letters[n].parentElement?.classList.contains("wd") ? st.letters[n].parentElement! : st.letters[n];
    if (r.width) lines.set(k, [...(lines.get(k) ?? []), n]);
  });
  for (const ns of lines.values()) {
    const count: Record<string, number> = {};
    for (const n of ns) if (ts[n] && ts[n] !== "p") count[ts[n]] = (count[ts[n]] ?? 0) + 1;
    const word = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
    for (const n of ns) {
      const t = ts[n] === "p" || word === undefined ? ts[n] : word;
      if (st.letters[n].dataset.tone !== t) st.letters[n].dataset.tone = t;
    }
  }
}

function clearance(st: Pick<State, "texts" | "ctas" | "caps">, on: boolean) {
  const z = on ? [...st.texts.map(ink), ...(st.ctas ? [st.ctas.getBoundingClientRect()] : [])].filter((r) => r.width) : [];
  const hit = st.caps.map((c) => {
    if (!z.length) return false;
    const r = c.getBoundingClientRect();
    return z.some((q) => r.left < q.right + PAD && r.right > q.left - PAD && r.top < q.bottom + PAD && r.bottom > q.top - PAD);
  });
  st.caps.forEach((c, i) => c.toggleAttribute("data-under", hit[i]));
}

const move = (p: Part, y: number) => {
  const v = Math.round(y * 10) / 10;
  if (v === p.lastY) return;
  p.lastY = v;
  p.el.style.transform = v ? `translate3d(0,${v}px,0)` : "";
};

// the name block and wall pieces heroStill and the hero driver both read
const parts = (el: HTMLElement) => ({
  caps: [...el.querySelectorAll<HTMLElement>(".mt-col figcaption span")],
  letters: [...el.querySelectorAll<HTMLElement>(".mt-name .mt-cap .w")],
  wall: el.querySelector<HTMLElement>(".mt-wall"), // the wall itself, not a photo in it: `?homefix` swaps the side photos after hydration (QA, #2005)
  texts: [...el.querySelectorAll<HTMLElement>(".mt-name h1, .mt-name .mt-cap")],
  ctas: el.querySelector<HTMLElement>(".mt-name .mt-ctas"),
  // the tone throttle, fresh per mount
  toned: 0,
  tonedY: -1,
});

/** Reduced motion: the engine is off and nothing moves, so the captions under the name are worked out once and again on resize. */
export function heroStill(root: HTMLElement) {
  const el = root.querySelector<HTMLElement>(".mt-hero");
  if (!el) return () => {};
  const st = parts(el);
  const run = () => (toneCaptions(st), clearance(st, true));
  run();
  const ac = new AbortController();
  addEventListener("resize", run, { signal: ac.signal });
  /* Photos still loading: the tagline words read them as they arrive. A photo landing retones, and the 600ms look stops after 12s
     (it ran for good: a lazy photo off screen never completes, idle audit 2026-12-14). */
  el.addEventListener("load", run, { capture: true, signal: ac.signal });
  let n = 0;
  const look = window.setInterval(() => (run(), ++n >= 20 && clearInterval(look)), 600);
  return () => {
    ac.abort();
    clearInterval(look);
  };
}

export const heroDrivers: Driver[] = [
  {
    name: "hero",
    always: true,
    setup(el) {
      const part = (n: HTMLElement, a: number, c: number): Part => ({ el: n, lag: a, col: c, lastY: 0 });
      const st: State = {
        cols: [...el.querySelectorAll<HTMLElement>(".mt-col")].map((n) => part(n, Number(n.dataset.lag) || 0, Number(n.dataset.col))),
        figs: [...el.querySelectorAll<HTMLElement>(".mt-col:not(.side) figure")].map((n) =>
          part(n, 0, Number(n.style.getPropertyValue("--c2")) || 0),
        ),
        ...parts(el),
        more: el.querySelector<HTMLElement>(".mt-more .btn"),
        moreY: NaN,
        name: el.querySelector<HTMLElement>("[data-mt-name]"),
        lite: heroSettleLite(),
        scroll: -1,
        mode: "",
        exit: -1,
        unit: 0,
        sizeKey: "",
        wallH: WALL,
        out: false,
      };
      // "off": the hero runs and no name flies to the bar, so mtscroll.css keeps the bar's wordmark hidden until the name leaves
      document.documentElement.setAttribute("data-mtdock", "off");
      // by scroll, not by frame: a jump past the hero gets no hero frames
      // the hero is over when its last photos have left from under the header: the same line going down and coming back up
      const hdr = document.querySelector<HTMLElement>(".site-hdr");
      /* The wall's links leave the tab order once the name has left (a phone, whose name never leaves: once the first screen is above the header).
         Tab from the header would go to the first wall photo and pull the page back to the top, also partway through the hero. All of them at
         once: focus on a photo inside the pinned stage scrolls the page. See the work stays until the whole hero is past. The buttons go through park.
         shortcut: Shift+Tab from further down skips the wall; scroll back to the top and its links return. */
      const links = () => el.querySelectorAll<HTMLElement>(".mt-wall a, .mt-more a"); // read when needed: the wall swaps its photos
      let due = 0;
      const sweep = () => {
        due = 0;
        const top = hdr?.offsetHeight ?? 60,
          c = st.ctas;
        const over = el.getBoundingClientRect().bottom <= top,
          up = !!c && c.getBoundingClientRect().bottom <= top;
        const wallOff = over || up || !!c?.hasAttribute("data-park-out");
        for (const a of links()) {
          const off = a.closest(".mt-more") ? over : wallOff;
          if ((a.getAttribute("tabindex") === "-1") === off) continue;
          if (off) a.setAttribute("tabindex", "-1");
          else a.removeAttribute("tabindex");
        }
        park(c, over || up, "past");
      };
      const past = () => {
        document.documentElement.toggleAttribute("data-mt-pasthero", el.getBoundingClientRect().bottom <= (hdr?.offsetHeight ?? 60));
        if (!due) due = window.setTimeout(sweep, 100); // ten sweeps a second while scrolling, and one after the last scroll event
      };
      // The idle wall turns a card over to its next photo (hero.css). The value is the duration: hero.tsx reads it for the caption.
      const ac = new AbortController();
      document.documentElement.setAttribute("data-mt-flip", String(FLIP));
      document.documentElement.style.setProperty("--mt-flip", FLIP + "ms");
      // always: phones keep the wordmark out of the bar while the hero is on screen (mtscroll.css)
      addEventListener("scroll", past, { passive: true, signal: ac.signal });
      past();
      /* The idle wall swaps a photo with no frame running. Retone on the change itself, not on a timer: a card turn passing edge-on (the
         photo seen changes there) and ending, a photo's src or load, the splash landing, a resize. A 300ms timer kept the page 4 to 5% busy at
         rest (audit 2026-12-13). Scroll goes through heroFrame. */
      let soon = 0;
      /* `?settle=1` (heroSettleLite, off until Julian has seen the recording): while the splash is up only two things retone: the landing's one
         pass (2, past the throttle) and a hurried splash's follow (1, kept to the 100/280ms throttle). Each pass is 17 to 51 hit tests and two
         restyles of #main for the inert flip, and the splash's own steps made about ten of them. */
      const lite = !!st.lite;
      let want = 0;
      const schedule = (n: 0 | 1 | 2) => {
        want = Math.max(want, n) as 0 | 1 | 2;
        return (
          soon ||
          (soon = requestAnimationFrame(() => {
            soon = 0;
            const w = want;
            want = 0;
            // past the hero there are no captions to tone, and a phone's tagline is one ink (heroFrame)
            if (st.mode === "p" || document.documentElement.hasAttribute("data-mt-pasthero")) return;
            const splash = lite && "mtIntro" in document.documentElement.dataset;
            if (splash && !w) return;
            if (!splash || w === 2) st.toned = 0; // a change, not a frame: past the throttle
            toneCaptions(st, true);
          }))
        );
      };
      const retone = () => schedule(0);
      // a swap's incoming photo (mt-dev) only counts once turned in: its src and load change nothing under a letter yet
      const plain = (n: EventTarget | Node | null) => n instanceof HTMLImageElement && !n.classList.contains("mt-dev");
      /* The last intro step comes while the splash's columns still rise (intro/index.tsx): toned then, a light theme word over a dark photo
         faded in dark and turned white once the splash ended (Mac QA, #2190). Each splash move retones as it lands, so the tagline's fade
         starts on the settled wall. A tap or key hurries the splash and the wall still moves as the tagline fades in: then it is followed
         frame by frame until it lands. */
      let gen = 0;
      let primed = false;
      const settle = () => {
        /* lite: wait for the push, which is what moves the photos under the tagline, and not for the wall's own tail or the fades of the
           captions and the overlay (.mt-ix): they run on to the splash's end, and the tagline starts to fade in about 350ms before it.
           One that never ends would hold the pass back for good. */
        const moves = (a: Animation) => {
          const t = (a.effect as KeyframeEffect | null)?.target;
          return !(t === st.wall || t?.tagName === "FIGCAPTION" || t?.classList.contains("mt-ix")) && a.effect?.getComputedTiming().endTime !== Infinity;
        };
        /* lite: the grids are shrunk off the main thread, and the passes that used to run all through the splash were what primed them: do it
           here, one photo per idle slot. All at once on the first intro step doubled the splash's long frames (QA, #2306). */
        if (lite && homefix() && !primed) {
          primed = true;
          const ims = [...(st.wall?.querySelectorAll("img") ?? [])];
          const idle = (f: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(f, { timeout: 400 }) : setTimeout(f, 40));
          const prime = () => {
            const im = ims.shift();
            if (!im || ac.signal.aborted) return;
            grid(im);
            idle(prime);
          };
          idle(prime);
        }
        const all = st.wall?.getAnimations?.({ subtree: true }) ?? [];
        const as = lite ? all.filter(moves) : all;
        const mine = ++gen; // the newest step's pass is the one that counts
        onSettled(as, () => ac.signal.aborted || (lite ? mine === gen && schedule(2) : retone()), lite);
        const follow = () => {
          if (ac.signal.aborted || !all.some((a) => a.playState === "running")) return;
          if (all.some((a) => a.playbackRate > 1)) lite ? schedule(1) : retone();
          requestAnimationFrame(follow);
        };
        follow();
      };
      const mo = new MutationObserver((rs) => {
        if (rs.some((r) => r.attributeName === "data-mt-intro")) settle();
        if (rs.some((r) => r.target === document.documentElement || plain(r.target))) retone();
      });
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mt-intro", "data-mt-pasthero"] });
      if (st.wall) {
        const on = { capture: true, signal: ac.signal };
        mo.observe(st.wall, { subtree: true, attributes: true, attributeFilter: ["src", "srcset"] });
        st.wall.addEventListener("load", (e) => plain(e.target) && retone(), on);
        // just past edge-on (hero.tsx EDGE, 0.479 of the turn) the new photo faces out; the turn's end and the old photo's drop follow
        st.wall.addEventListener("animationstart", (e) => e.animationName === "mt-flip-in" && setTimeout(() => ac.signal.aborted || retone(), FLIP * 0.55), on);
        st.wall.addEventListener("animationend", (e) => e.target instanceof HTMLImageElement && retone(), on);
      }
      addEventListener("resize", retone, { signal: ac.signal });
      baked = retone;
      retone();
      const off = () => {
        baked = null;
        mo.disconnect();
        cancelAnimationFrame(soon);
        ac.abort();
        document.documentElement.removeAttribute("data-mt-flip");
        document.documentElement.style.removeProperty("--mt-flip");
        document.documentElement.removeAttribute("data-mt-pasthero");
        clearTimeout(due);
        for (const a of links()) a.removeAttribute("tabindex");
        park(st.ctas, false, "past");
        document.documentElement.removeAttribute("data-mt-nameout");
        st.out = false;
        [...st.cols, ...st.figs].forEach((p) => (p.el.style.transform = ""));
        if (st.name) st.name.style.cssText = "";
        park(st.ctas, false);
        toneCaptions(st);
        clearance(st, false);
        document.documentElement.removeAttribute("data-mtdock");
      };
      return { frame: (p, el, ctx) => heroFrame(st, p, el, ctx), off };
    },
  },
];

function heroFrame(st: State, p: number, el: HTMLElement, ctx: Ctx) {
  const mode = ctx.held ? "d" : ctx.vw < 600 ? "p" : "t";
  if (mode !== st.mode) {
    st.mode = mode;
    st.scroll = -1;
    st.exit = -1;
    [...st.cols, ...st.figs].forEach((x) => move(x, 0));
    if (st.name) st.name.style.cssText = "";
    park(st.ctas, false);
    document.documentElement.removeAttribute("data-mt-nameout");
    st.out = false; // or the next frame sees no change and never sets it again: the wordmark stayed hidden after a rotate (Mac, #2016)
    toneCaptions(st);
    clearance(st, false);
    st.sizeKey = "";
  }

  if (mode === "d") {
    // the wall's own unit: big screens fit more columns by shrinking it (mtscroll.css), so measure it off a column, once a size
    const at = ctx.vw + "x" + ctx.vh;
    if (at !== st.sizeKey) {
      st.sizeKey = at;
      const core = st.cols.filter((c) => !c.el.classList.contains("side"));
      st.unit = (core[0]?.el.offsetWidth ?? 0) / 403 || ctx.u;
      // the lowest column end plus the 46 design px under it: 2640 with four rows
      st.wallH = core.length ? Math.max(...core.map((c) => c.el.offsetTop + c.el.offsetHeight)) / st.unit + 46 : WALL;
    }
    const u = st.unit;
    // the ground under the last row is in the page's unit, like the button that sits in it
    const target = p * Math.max(0, st.wallH * u + TAIL * ctx.u - Math.max(ctx.vh, 600));
    // a 0.64 follow, frame-rate independent
    st.scroll =
      st.scroll < 0 || Math.abs(target - st.scroll) < 0.1 ? target : st.scroll + (target - st.scroll) * (1 - Math.pow(0.36, ctx.dt / 16.7));
    const S = st.scroll;
    /* Where the wall ends: with three columns the left one ends lowest and the right one
       highest, a stair down to the left, so "See the work" on the right has the open corner. The markup's lags
       ended it the other way round. Five and seven columns already end high on the right, so they keep theirs. */
    const three = ctx.vw < 1920;
    // a share of the travel, not of the distance: a tall window travels less and must still end on the same stair
    const share = S / Math.max(1, st.wallH * u + TAIL * ctx.u - Math.max(ctx.vh, 600));
    for (const c of st.cols) move(c, -(S - (three && c.col in END_D ? share * END_D[c.col] * u : Math.min(S, LAG_MAX * u) * c.lag * 0.5)));
    // The name holds, then fades. sink() reads it off See the work: it is over as the button's top edge enters the window.
    sink(st, ctx);
    toneCaptions(st);
    clearance(st, !st.out);
    return S !== target; // still following the scroll
  }

  // the columns lead upward, so nothing runs past the bottom of the wall
  const gone = clamp(-ctx.top, 0, LAG_MAX);
  if (mode === "p") for (const f of st.figs) move(f, -DRIFT[f.col] * clamp(gone / Math.max(1, ctx.h)));
  else for (const c of st.cols) move(c, -gone * c.lag * 0.5 * (ctx.vw / 1440));
  // Phones and tablets: the name block is sticky (hero.css), so it holds while the wall scrolls under it, then fades out the desktop's way.
  sink(st, ctx);
  // phones and tablets too: captions would run through the name and tagline. Only while the name is on screen.
  const on = !st.out && el.getBoundingClientRect().bottom > 0; // read before tone, as before the split
  if (mode !== "p") toneCaptions(st); // a phone's tagline is one ink on the page, nothing to tone
  clearance(st, on);
}
