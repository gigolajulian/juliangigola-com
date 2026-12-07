"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import { DriftWall } from "@/components/drift-wall";
import { GRIDWALL, wallFill, type Gridwall } from "@/lib/proofs/gridwall";
import { localGet, localSet } from "@/lib/storage";
import { qflag } from "@/lib/flags/query";

/* ── the proof gate over the 404's wall (the default; ?proofwall=0 for the plain gate) ──
 * The 404's wall (`DriftWall`) under a glass card,
 * carrying this gallery's own watermarked frames, and the move from
 * sign-in to gallery seamless. The photos never travel left or
 * right to reach the gallery. So the wall is laid out on the gallery's
 * own columns: one wall column of the grid's width for each, carrying
 * that column's frames in order, with spare columns either side for the
 * tilt, its tiles in the gallery's own shape. On Open proofs the
 * columns glide off screen and the gallery comes up (`glideOff`, Julian:
 * "glide off screen", made the default 2026-12-03).
 * ─────────────────────────────────────────────────────────────── */

const READY_AFTER_MS = 900; // after the wall shows: the columns mostly in before the focus pull
const READY_CAP_MS = 4000; // the card comes up by then, whatever the wall's photographs are doing
const PRELOAD_CAP_MS = 8000; // the longest the splash holds for the wall's photographs on a slow connection
const RETURN_CAP_MS = 2500; // the same on a return visit, when most photographs are cached
const SPLASH_MIN_MS = 1100; // the name's rise plays out even when everything is cached
const BAR_DONE_MS = 620; // the line runs full (350ms), turns black (200ms), then the splash lifts
const ROWS = 6; // a wall column's length (DriftWall takes at most six)
const DECODE_CAP_MS = 1500; // the longest the hand-over waits on the gallery's first screen being drawn
const CARD_OUT_MS = 450; // `reveal`: the card gone before the gallery comes up
const RISE_MS = 900;
const GLIDE_OFF_MS = 1100; // a column's eased run off screen on Open
const DRIFT_DECODE_CAP_MS = 6000; // `?pwopen=drift`: the first screen waits this long to be fully drawn before it shows
const DRIFT_IN_MS = 700; // `?pwopen=drift`: the gallery's one fade in
const DRIFT_OUT_MS = 1200; // `?pwopen=drift`: the still drifting wall's fade out

type Frame = { src: string; w: number; h: number };
/** How Open proofs hands over: the columns glide off (the default), the wall drifts out under one fade (`?pwopen=drift`, Julian's ask 2026-12-07, on trial), or reduced motion's still cross fade. */
type Hand = "glide" | "drift" | "still";

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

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
  words,
}: {
  frames: Frame[];
  /** The card's words; the proof gate's by default. The delivery passes its own. */
  /** `foot`: a last line under the button; the note then sits above the button (the delivery gate, Julian 2026-11-30). */
  words?: { lab?: string; title: string; cta: string; note: string; name?: string; email?: string; foot?: string };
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
  const [drifting, setDrifting] = React.useState(false);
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

  // The page holds still under the wall.
  React.useEffect(() => {
    const el = document.documentElement;
    const was = el.style.overflow;
    el.style.overflow = "hidden";
    scrollTo(0, 0);
    return () => {
      el.style.overflow = was;
    };
  }, []);

  function open() {
    if (leaving) return;
    if (reducedMotion()) reveal("still");
    else if (qflag("pwopen", "drift")) {
      // The wall keeps its drift (no hold) and fades out once the gallery's first screen is drawn.
      setDrifting(true);
      void reveal("drift");
    } else glideOff();
  }

  /** Open: the wall's columns stop and glide off screen, every other one up or down, from the middle out,
   *  while the card goes and the gallery's first screen comes up under them (`reveal`, with its blur held off). */
  function glideOff() {
    const tracks = [...(layer.current?.querySelectorAll<HTMLElement>(".drift-wall__track") ?? [])];
    for (const t of tracks) for (const an of t.getAnimations()) an.pause();
    const mid = (tracks.length - 1) / 2;
    tracks.forEach((t, i) =>
      // `translate`, not `transform`: the track's own drift transform stays where it stopped.
      t.animate([{ translate: "0 0" }, { translate: `0 ${(i % 2 ? 1 : -1) * innerHeight * 1.8}px` }], {
        duration: GLIDE_OFF_MS,
        delay: Math.abs(i - mid) * 50,
        easing: "cubic-bezier(.65,0,.35,1)",
        fill: "forwards",
      }),
    );
    setGlidingOff(true);
    void reveal("glide");
  }

  /** The card goes and the gallery's first screen comes up in place once every photo in it is drawn; under `glideOff`
   *  the columns leave meanwhile. Reduced motion (Julian's
   *  call): the wall stays, held still by
   *  DriftWall, and the gallery fades in over it while it fades out. */
  async function reveal(hand: Hand) {
    const still = hand === "still";
    setLeaving(true);
    const t0 = performance.now();
    const imgs = [...(grid.current?.querySelectorAll<HTMLImageElement>(".proof-cell img") ?? [])].filter(
      (i) => i.getBoundingClientRect().top < innerHeight,
    );
    for (const i of imgs) i.loading = "eager";
    const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
    await Promise.race([
      Promise.all(imgs.map((i) => i.decode().catch(() => {}))),
      wait(hand === "drift" ? DRIFT_DECODE_CAP_MS : DECODE_CAP_MS),
    ]);
    await wait(Math.max(0, (still ? 0 : CARD_OUT_MS) - (performance.now() - t0)));
    const root = layer.current;
    flushSync(() => onAccept(name.trim().replace(/\s+/g, " "), email.trim()));
    const cells = [...(grid.current?.querySelectorAll<HTMLElement>(".proof-cell") ?? [])];
    const first = cells[0]?.getBoundingClientRect();
    const pitch = wall ? wall.w + wall.gap : 1;
    const anims: Animation[] = [];
    for (const cell of hand === "glide" ? cells : []) {
      const r = cell.getBoundingClientRect();
      if (r.top > innerHeight) break;
      const col = Math.round((r.left - (first?.left ?? 0)) / pitch);
      const row = Math.round((r.top - (first?.top ?? 0)) / Math.max(1, first?.height ?? 1));
      anims.push(
        cell.animate(
          [
            { opacity: 0, transform: "translateY(10px) scale(.985)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: RISE_MS, easing: "cubic-bezier(.22,1,.36,1)", delay: col * 80 + row * 50, fill: "backwards" },
        ),
      );
    }
    if (hand !== "glide")
      anims.push(
        ...[
          grid.current?.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: still ? 600 : DRIFT_IN_MS,
            easing: still ? "ease" : "cubic-bezier(.4,0,.2,1)",
            fill: "backwards",
          }),
        ].filter((a) => !!a),
      );
    const out = root?.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: still ? 600 : hand === "drift" ? DRIFT_OUT_MS : 1000,
      delay: hand === "glide" ? 250 : 0,
      easing: "cubic-bezier(.4,0,.2,1)",
      fill: "forwards",
    });
    Promise.all([out?.finished, ...anims.map((a) => a.finished)].map((p) => p?.catch(() => {}))).then(onDone);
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
        data-drift={drifting || undefined}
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
              // Each column starts on the gallery's first row, so Open proofs barely moves it (Julian: start at the top).
              start: wall.top,
            })}
            dim={0.6}
            overlayColor="var(--background)"
            density={0.5}
            hold={leaving && !drifting}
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
        {words?.foot ? (
          <p className="proof-lab">{words.foot}</p>
        ) : (
          <p className="proof-mu">{words?.note ?? "Keep track of your favorites."}</p>
        )}
      </form>
    </>
  );
}
