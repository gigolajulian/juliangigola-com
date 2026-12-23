"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { DriftWall } from "@/components/drift-wall";
import { GRIDWALL, wallFill, type Gridwall } from "@/lib/proofs/gridwall";
import { localGet, localSet } from "@/lib/storage";
import { qflag } from "@/lib/flags/query";

/* ── the proof gate over the 404's wall (the default; ?proofwall=0 for the plain gate) ──
 * The 404's wall (`DriftWall`) under a glass card, carrying this gallery's
 * own watermarked frames, its columns the gallery's column width. On Open
 * the columns drift off screen, then the gallery comes in at the top of
 * the page (Julian, 2026-12-11). The wall no longer turns into the grid.
 * ─────────────────────────────────────────────────────────────── */

const READY_AFTER_MS = 900; // after the wall shows: the columns mostly in before the focus pull
const READY_CAP_MS = 4000; // the card comes up by then, whatever the wall's photographs are doing
const PRELOAD_CAP_MS = 8000; // the longest the splash holds for the wall's photographs on a slow connection
const RETURN_CAP_MS = 2500; // the same on a return visit, when most photographs are cached
const SPLASH_MIN_MS = 1100; // the name's rise plays out even when everything is cached
const BAR_DONE_MS = 620; // the line runs full (350ms), turns black (200ms), then the splash lifts
const ROWS = 6; // a wall column's length (DriftWall takes at most six)
const DECODE_CAP_MS = 1500; // the longest the hand-over waits on the gallery's first screen being drawn
const EXIT_MS = 1400; // the wall's exit on Open (Julian: 700 "too quick", "gracefully exit")
const EASE_IN_OUT = "cubic-bezier(0.37, 0, 0.63, 1)"; // sine in and out (easings.net easeInOutSine): even speed, no burst mid way
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)"; // --ease-out-strong (globals.css): WAAPI cannot read the variable

type Frame = { src: string; w: number; h: number };

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Whether the gate stands on the wall in this tab: on unless `?proofwall=0` (the plain gate). */
export const wallOn = () => !qflag("proofwall", "0");

/** The grid's columns as "count,width,gap,offset from the middle of the screen,top of its first row": a string, so it compares. */
function gridShape(g: HTMLElement | null) {
  if (!g) return "";
  const cs = getComputedStyle(g);
  const cols = cs.gridTemplateColumns
    .split(" ")
    .map(parseFloat)
    .filter((n) => n > 0);
  if (!cols.length) return "";
  const gap = parseFloat(cs.columnGap) || 0;
  const left = g.getBoundingClientRect().left + (parseFloat(cs.paddingLeft) || 0);
  const width = cols.length * cols[0] + (cols.length - 1) * gap;
  // From the middle of the wall's layer, which stops short of a scrollbar.
  const top = g.getBoundingClientRect().top + (parseFloat(cs.paddingTop) || 0);
  return [cols.length, cols[0], gap, left + width / 2 - document.documentElement.clientWidth / 2, top]
    .map((n) => Math.round(n * 100) / 100)
    .join(",");
}
const onResize = (cb: () => void) => {
  addEventListener("resize", cb);
  return () => removeEventListener("resize", cb);
};

export function ProofWall({
  frames,
  grid,
  isEmail,
  onAccept,
  onDone,
  tune,
  sub,
  note,
  words,
}: {
  frames: Frame[];
  /** The card's words; the proof gate's by default. The delivery passes its own. */
  /** `foot`: a last line under the button; the note then sits above the button (the delivery gate, Julian 2026-11-30). */
  words?: { lab?: string; title: string; cta: string; note: string; name?: string; email?: string; foot?: string };
  /** The proof gate's last line, in place of "Keep track of your favorites." */
  note?: string;
  /** The gallery's subheading under the heading, when Julian set one. */
  sub?: string | null;
  /** The wall tuned per screen (lib/proofs/gridwall.ts); null before the client knows its size. */
  tune?: Gridwall | null;
  grid: React.RefObject<HTMLDivElement | null>;
  isEmail: (v: string) => boolean;
  onAccept: (name: string, email: string) => void;
  onDone: () => void;
}) {
  const layer = React.useRef<HTMLDivElement>(null);
  const nameField = React.useRef<HTMLInputElement>(null);
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [bad, setBad] = React.useState<string | null>(null);
  // The wall streams in sharp, every other column from above and below, then racks
  // focus to blur as the card rises in, its lines one after another (`[data-ready]`, proof.css).
  const [ready, setReady] = React.useState(false);
  const [leaving, setLeaving] = React.useState(false);
  const [glidingOff, setGlidingOff] = React.useState(false);
  const shown = React.useCallback(() => {
    window.setTimeout(() => setReady(true), reducedMotion() ? 0 : READY_AFTER_MS);
  }, []);
  // A slow phone still gets the card soon: the wall comes in behind it.
  React.useEffect(() => {
    const t = window.setTimeout(() => setReady(true), READY_CAP_MS);
    return () => clearTimeout(t);
  }, []);

  // The wall on the grid's columns (the grid is laid out, hidden, under the gate).
  const shape = React.useSyncExternalStore(
    onResize,
    () => gridShape(grid.current),
    () => "",
  );
  const wall = React.useMemo(() => {
    if (!shape || !frames.length) return null;
    const [n, w, gap, , top] = shape.split(",").map(Number);
    // Spare columns either side, enough to fill the tilted view (DriftWall's own "fill").
    const side = Math.max(1, Math.ceil((Math.ceil((innerWidth * (tune ? wallFill(innerWidth, innerHeight) : 1.5)) / (w + gap)) - n) / 2));
    const cols = n + 2 * side;
    // Row by row, as DriftWall deals them out (item i to column i % cols): an inner column carries
    // its grid column's frames top down, the spares the frames past the first screens.
    const items: { image: string }[] = [];
    let spare = n * ROWS;
    for (let r = 0; r < ROWS; r++)
      for (let j = 0; j < cols; j++) {
        const c = j - side;
        const i = c >= 0 && c < n ? c + r * n : spare++;
        items.push({ image: frames[i % frames.length].src });
      }
    // Tiles in the gallery's own shape (the middle frame's), so the wall's columns line up on the grid's.
    const shapes = frames.map((f) => (f.w && f.h ? f.h / f.w : 4 / 3)).sort((a, b) => a - b);
    const tall = shapes[shapes.length >> 1];
    return { items, cols, w, gap, top, h: Math.round(w * tall) };
  }, [shape, frames, tune]);

  // Julian: photos loaded before they come into frame. Every photograph the wall carries is fetched and decoded
  // before it shows (the 800px copies, and the same files the gallery opens on), capped for a slow connection.
  // Julian: the splash (the name, a line filling under it) stays up until they are in, then lifts into the wall.
  const [loaded, setLoaded] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  React.useEffect(() => {
    if (!wall) return;
    let gone = false;
    const t0 = performance.now();
    // A return visit to this gallery: no minimum for the name, and a shorter wait on the photographs.
    const seenKey = `proof-seen:${location.pathname}`;
    const back = !!localGet(seenKey);
    localSet(seenKey, "1");
    let lift = 0;
    const done = () => {
      if (gone || lift) return;
      setProgress(1);
      lift = window.setTimeout(
        () => !gone && setLoaded(true),
        Math.max(BAR_DONE_MS, (back ? 0 : SPLASH_MIN_MS) - (performance.now() - t0)),
      );
    };
    const cap = window.setTimeout(done, back ? RETURN_CAP_MS : PRELOAD_CAP_MS);
    const srcs = [...new Set(wall.items.map((i) => i.image))];
    let n = 0;
    void Promise.all(
      srcs.map((src) => {
        const img = new Image();
        img.src = src;
        return img
          .decode()
          .catch(() => {})
          .then(() => !gone && setProgress(++n / srcs.length));
      }),
    ).then(done);
    return () => {
      gone = true;
      clearTimeout(cap);
      clearTimeout(lift);
    };
  }, [wall]);

  // The cursor waits in the name field on a desktop; a phone's keyboard stays down until a tap.
  React.useEffect(() => {
    if (ready && matchMedia("(pointer: fine)").matches) nameField.current?.focus({ preventScroll: true });
  }, [ready]);

  // The page holds still under the wall, at the top: no restored scroll from a reload (Julian: "start at the top of the page").
  React.useEffect(() => {
    const el = document.documentElement;
    const was = el.style.overflow;
    const restore = history.scrollRestoration;
    history.scrollRestoration = "manual";
    el.style.overflow = "hidden";
    scrollTo(0, 0);
    return () => {
      el.style.overflow = was;
      history.scrollRestoration = restore;
    };
  }, []);

  function open() {
    if (leaving) return;
    driftOff(reducedMotion());
  }

  /** Open (Julian, 2026-12-11: "the gridwall needs to drift off the screen and the delivery gallery and the proof gallery should
   *  start from the top"; 2026-12-12: "evenly ... completely take them off the screen and make it look nice and professional").
   *  The card goes and the columns leave as one: every other one up or down, one screen's travel, one timing, while the wall
   *  fades, so all of it is gone at the same moment. Then the gallery comes in at the top. No wall tile turns into a grid tile.
   *  The drift keeps running under it (pausing it first read as a jolt). Reduced motion: no travel, the wall only fades. */
  function driftOff(still: boolean) {
    setLeaving(true);
    setGlidingOff(true);
    const decoded = firstScreen(); // decoded while the wall leaves, so the gallery comes in drawn
    const timing = { duration: EXIT_MS, easing: EASE_IN_OUT, fill: "forwards" } as const;
    const tracks = still ? [] : [...(layer.current?.querySelectorAll<HTMLElement>(".drift-wall__track") ?? [])];
    // `translate`, not `transform`: the track's own drift transform keeps running underneath.
    const runs = tracks.map((t, i) => t.animate([{ translate: "0 0" }, { translate: `0 ${i % 2 ? 100 : -100}vh` }], timing));
    // The wall fades as the columns move out, on the same curve and clock, so the photos dim as they leave the frame
    // (Julian: "fade out as the frames move out the frame"). Reduced motion: the fade alone, over the same time.
    const wallEl = layer.current?.querySelector<HTMLElement>(".drift-wall");
    if (wallEl) runs.push(wallEl.animate([{ opacity: 1 }, { opacity: 0 }], still ? { ...timing, easing: EASE_OUT } : timing));
    void Promise.all(runs.map((r) => r.finished.catch(() => {}))).then(() => handOver(!still, decoded));
  }

  /** The first screen's photos, made eager and decoded (capped for a slow connection). */
  function firstScreen() {
    const imgs = [...(grid.current?.querySelectorAll<HTMLImageElement>(".proof-cell img") ?? [])].filter(
      (i) => i.getBoundingClientRect().top < innerHeight,
    );
    for (const i of imgs) i.loading = "eager";
    const wait = new Promise((r) => window.setTimeout(r, DECODE_CAP_MS));
    return Promise.race([Promise.all(imgs.map((i) => i.decode().catch(() => {}))), wait]).then(() => imgs);
  }

  /** The gallery takes over at the top of the page, on an empty screen. `fade`: the whole page fades in as one, header,
   *  heading and first screen together (Julian: "the gallery opens cleanly"). Reduced motion: a plain cut. */
  async function handOver(fade: boolean, decoded?: Promise<HTMLImageElement[]>) {
    setLeaving(true);
    if (fade) await (decoded ?? firstScreen());
    const page = layer.current?.closest(".proof")?.firstElementChild as HTMLElement | null | undefined;
    // The heading and tabs keep their own delayed fade for the gate (proof.css): held off here, so nothing lands after the photos.
    const own = [...(page?.querySelectorAll<HTMLElement>(":is(.proof-intro,.proof-sort,.proof-tabs,.proof-meta)") ?? [])];
    for (const el of own) el.style.transition = "none";
    flushSync(() => {
      onAccept(name.trim().replace(/\s+/g, " "), email.trim());
      onDone();
    });
    scrollTo(0, 0);
    const show = fade ? page?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: EASE_OUT } /* --dur-photo */) : null;
    const clear = () => own.forEach((el) => (el.style.transition = ""));
    if (show) show.finished.then(clear, clear);
    else requestAnimationFrame(clear);
  }

  return (
    <>
      <div className="pw-splash" data-out={loaded || undefined} data-full={progress >= 1 || undefined} aria-hidden>
        <div className="pw-splash-name">
          <span>
            <span>Julian</span>
          </span>
          <span>
            <span>Gigola</span>
          </span>
        </div>
        <div className="pw-splash-bar">
          <i style={{ transform: `scaleX(${progress})` }} />
        </div>
      </div>
      <div
        ref={layer}
        className="pw-layer"
        data-gw={tune ? "" : undefined}
        data-ready={ready || undefined}
        data-leave={leaving || undefined}
        data-off={glidingOff || undefined}
      >
        {wall && loaded ? (
          <DriftWall
            items={wall.items}
            columns={wall.cols}
            tileWidth={wall.w}
            tileHeight={wall.h}
            gap={wall.gap}
            radius={tune ? GRIDWALL.photoRadius : 0}
            speed={tune ? GRIDWALL.speed : 24}
            {...(tune && {
              tilt: GRIDWALL.tilt,
              turn: GRIDWALL.turn,
              depth: GRIDWALL.depth,
              perspective: GRIDWALL.persp,
              scale: tune.scale,
              offsetX: tune.x,
              offsetY: tune.y,
            })}
            dim={0.6}
            overlayColor="var(--background)"
            density={0.5}
            hold={leaving}
            together
            onShown={shown}
          />
        ) : null}
        <div aria-hidden className="pw-vig" />
        <div aria-hidden className="pw-grain" />
      </div>
      {/* `scale` applies after the card's translate(-50%,-50%), so a centered origin slid a grown card left; origin x 0 is the card's own center there.
          The phone portrait sheet is full width: it lays out at width/scale so the scaled card ends exactly at the screen edges. */}
      <form
        className="proof-card pw-card"
        data-dlv={words ? "" : undefined}
        style={
          tune
            ? innerWidth <= 520
              ? {
                  scale: tune.card,
                  borderRadius: tune.cardRadius,
                  transformOrigin: "50% 100%",
                  width: `calc(100% / ${tune.card})`,
                  left: `calc(50% - 50% / ${tune.card})`,
                }
              : { scale: tune.card, borderRadius: tune.cardRadius, transformOrigin: "0 50%" }
            : undefined
        }
        data-ready={ready || undefined}
        data-out={leaving || undefined}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const msg = !name.trim() ? "Add your name." : !isEmail(email) ? "That email does not look right." : null;
          setBad(msg);
          if (!msg) open();
        }}
      >
        <div>
          {words && !words.lab ? null : <p className="proof-lab">{words?.lab ?? `Proofs · ${frames.length} frames`}</p>}
          <h1>{words?.title ?? "Pick your proofs."}</h1>
          {sub ? <p className="proof-sub">{sub}</p> : null}
        </div>
        <label>
          <span className="proof-lab">{words?.name ?? "Your name"}</span>
          <input
            ref={nameField}
            name="name"
            autoComplete="name"
            required
            value={name}

            aria-invalid={bad === "Add your name." || undefined}
            onChange={(e) => {
              setName(e.target.value);
              setBad(null);
            }}
          />
        </label>
        <label>
          <span className="proof-lab">{words?.email ?? "Your email"}</span>
          <input
            type="email"
            name="email"
            inputMode="email"
            autoComplete="email"
            required
            value={email}

            aria-invalid={(!!bad && bad !== "Add your name.") || undefined}
            onChange={(e) => {
              setEmail(e.target.value);
              setBad(null);
            }}
          />
        </label>
        {bad ? (
          <p className="proof-err" role="alert">
            {bad}
          </p>
        ) : null}
        {words?.foot ? <p className="proof-mu">{words.note}</p> : null}
        <button type="submit" className="proof-btn" data-off={!name.trim() || !isEmail(email) || undefined}>
          {words?.cta ?? "Open proofs"}
        </button>
        {/* Legal at the sheet's bottom right: the page's own footer sits under the sheet until it opens (Julian, 2026-12-12). */}
        <div className="pw-foot">
          {words?.foot ? (
            <p className="proof-lab">{words.foot}</p>
          ) : (
            <p className="proof-mu">{words?.note ?? note ?? "Keep track of your favorites."}</p>
          )}
          <Link className="pw-legal" href="/legal">
            Legal
          </Link>
        </div>
      </form>
    </>
  );
}
