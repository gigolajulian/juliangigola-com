"use client";

import * as React from "react";
import Image, { getImageProps } from "next/image";
import Link from "next/link";
import { matches } from "@/lib/device";
import { projectHref } from "@/lib/work/project-href";
import { EXTRAS, type HomeFrame } from "@/lib/home/data";
import { flipMs } from "./motion/root-attrs";
import { qflag } from "@/lib/flags/query";
import { useDs } from "@/lib/flags/ds";
import { idleStep, useHomefix } from "@/lib/flags/homefix";
import { useSiteThemeRead } from "@/lib/site-theme";

/* Spec 3.2: the wall of 12 frames is the hero. Three locked columns, two
   side columns each way for wide screens (intro extras, spec 5). The name
   block sits on the first screen. Per-column lag A cycles .12 / 0 / .2.
   Wide screens (1920px and up, mtscroll.css) show five or seven columns at a
   smaller frame size, so four rows are only two screens of wall: rows five
   and six ("xr") are in the markup for them and hidden everywhere else. */
const A = [0.12, 0, 0.2];
const SIDES = [-2, -1, 3, 4];
const TOPS = [100, 290, 180];
const XR: number[] = []; // rows five and six are off the wall; their photos turn up in the idle swaps
const mod3 = (c: number) => ((c % 3) + 3) % 3;

const SIZES = "(max-width: 599px) 50vw, (min-width: 1920px) 18vw, 30vw";

/* The card turn (motion/hero.ts sets html[data-mt-flip] to the flip's ms): the caption changes as the card is edge-on. The move curve is not symmetric: it passes 90 degrees at 0.479 of its time. The timer starts on animationstart, which arrives a frame after the animation began (measured): hence the 16ms off. */
const EDGE = 0.479;

/* `?wall=lcp`, on trial (audit 2026-12-09, item 2): a photo the idle wall turns in after the intro became the page's LCP at
   about 8s, because the wall at rest draws tiles larger than the first paint Chrome measured (depth.css on desktop, subpixel
   rounding on phones). Chrome sizes an image at its first visible paint, so the new photo is held two frames in a waiting pose,
   opacity .001 and scaled to 2% (mtscroll.css): measured tiny, never seen. Then it turns in as before. */
const lcpHold = typeof location !== "undefined" && qflag("wall", "lcp");
if (lcpHold) document.documentElement.setAttribute("data-wall-lcp", "");
const turnIn = (el: HTMLImageElement) =>
  lcpHold ? requestAnimationFrame(() => requestAnimationFrame(() => el.setAttribute("data-on", ""))) : el.setAttribute("data-on", "");

/* `was`: the frame this one replaced (idle wall). It stays under the new one until that has loaded and cut in, so the swap never passes through dark. */
function Fig({
  f,
  was,
  onDone,
  i,
  eager,
  xr,
  idle,
  ms,
  twin,
  lazy,
}: {
  f: HomeFrame;
  was?: HomeFrame;
  onDone?: () => void;
  i: number;
  eager?: boolean;
  xr?: boolean;
  idle?: boolean;
  ms?: number; // ds: this turn's own duration (a theme change), else the idle wall's
  twin?: HomeFrame; // ds: the dark theme's frame for this place, until the theme has been read (see useIdleWall); none where both themes hold the same frame
  lazy?: boolean;
}) {
  // the caption changes with the photo: the new frame's name waits until its image has loaded and cut in (it led by about 170ms)
  const [shown, setShown] = React.useState(f.src);
  const cap = was && shown !== f.src ? was : f;
  return (
    <figure
      className={xr ? "xr" : undefined}
      style={{ "--i": i, "--c2": i % 2, "--r2": Math.floor(i / 2), ...(ms ? { "--mt-flip": `${ms}ms` } : null) } as React.CSSProperties}
      data-slug={f.slug}
      data-i={idle ? i : undefined}
    >
      <Link href={projectHref(f.slug)} className="fig" data-dh={twin ? projectHref(twin.slug) : undefined} suppressHydrationWarning>
        <div className="ph">
          {was ? <Image key={was.src} src={was.src} alt="" fill sizes={SIZES} /> : null}
          {/* lazy and display: none, so the set the theme does not show is never requested */}
          {twin ? (
            <Image
              key={twin.src}
              src={twin.src}
              alt={twin.name}
              fill
              sizes={SIZES}
              fetchPriority={eager ? "high" : undefined}
              className="w-d"
              suppressHydrationWarning
            />
          ) : null}
          <Image
            key={f.src}
            src={f.src}
            alt={f.name}
            fill
            sizes={SIZES}
            loading={(eager && !lazy) || was ? "eager" : "lazy"}
            fetchPriority={eager ? "high" : undefined}
            className={was ? "mt-dev" : twin ? "w-l" : undefined}
            suppressHydrationWarning={lazy}
            /* a photo already loaded (the theme change preloads its set) turns at once: the load event came
               0.3 to 0.4s late on real Safari */
            ref={was ? (el) => void (el?.complete && el.naturalWidth && flipMs() && turnIn(el)) : undefined}
            onLoad={was ? (e) => (turnIn(e.currentTarget), flipMs() || setShown(f.src)) : undefined}
            onAnimationStart={was ? () => flipMs() && setTimeout(() => setShown(f.src), (ms || flipMs()) * EDGE - 16) : undefined}
            onAnimationEnd={onDone}
          />
        </div>
        <figcaption className="lbl">
          {/* the photo alt already names the frame in this link, so a screen reader hears it once */}
          <span aria-hidden>
            {twin
              ? [
                  <i key="l" className="w-l">
                    {cap.name}
                  </i>,
                  <i key="d" className="w-d">
                    {twin.name}
                  </i>,
                ]
              : cap.name}
          </span>
          <span className="mute">
            {twin
              ? [
                  <i key="l" className="w-l">
                    {cap.meta}
                  </i>,
                  <i key="d" className="w-d">
                    {twin.meta}
                  </i>,
                ]
              : cap.meta}
          </span>
        </figcaption>
      </Link>
    </figure>
  );
}

/* The tagline, a span a letter inside a span a word (a word never breaks across lines). */
const letters = (t: string) =>
  t.split(" ").map((word, n) => (
    <React.Fragment key={n}>
      {n ? " " : null}
      <span className="wd">
        {[...word].map((ch, k) => (
          <span key={k} className="w">
            {ch}
          </span>
        ))}
      </span>
    </React.Fragment>
  ));

/* Runs as the wall is parsed, before hydration: the dark set's links go to their own projects, and the shown set's first
   three photos load at once (lazy, they waited for layout: about 0.5s later on a slow processor). */
const WALL_HEAD = `(function(d){if(!("ds" in d.dataset))return;var k=d.dataset.theme!=="light",i,a=document.querySelectorAll(".mt-wall a[data-dh]"),m=document.querySelectorAll(".mt-wall img[fetchpriority=high]:not(."+(k?"w-l":"w-d")+")");if(k)for(i=0;i<a.length;i++)a[i].setAttribute("href",a[i].dataset.dh);for(i=0;i<m.length;i++)m[i].loading="eager"})(document.documentElement)`;
const TURN_AFTER = 1000; // ds: a theme change, then the wall turns this much later
const TURN_GAP = 60; // one card after the other
const TURN_MS = 450; // each card's turn (the idle wall's own turn is 1300ms and starts slowly: it read as 0.4s late)
const STILL = 4000; // idle wall: still this long before the first swap
const EVERY = 2500; // then one frame at this pace
const IDLE_FIRST = 2000; // `?homefix`: still this long before the first swap (the pace after it is idleStep)

/** A wall frame the idle swap may change: on screen (its middle 60%) and not already changing. */
function inView(f: HTMLElement, was: Record<number, HomeFrame>) {
  const r = f.getBoundingClientRect();
  return r.width && r.top < innerHeight * 0.8 && r.bottom > innerHeight * 0.2 && !was[+f.dataset.i!];
}

/* Idle wall: after 4 still seconds one of the 12 locked frames on screen changes every 2.5 seconds
   for a frame that is not on the wall. Any pointer move, scroll, key or touch holds it. Off for reduced motion and during the splash. */
function useIdleWall(light: HomeFrame[], extras: HomeFrame[], dark?: HomeFrame[]) {
  const homefix = useHomefix();
  const root = React.useRef<HTMLElement>(null);
  // ds: the dark theme has its own twelve. The wall changes set in place (the scroll code holds this section).
  const ds = useDs(),
    theme = useSiteThemeRead();
  const frames = ds && dark?.length && theme === "dark" ? dark : light;
  const [onWall, setOnWall] = React.useState(light);
  const [was, setWas] = React.useState<Record<number, HomeFrame>>({});
  const [quick, setQuick] = React.useState(false); // a theme turn is running: its cards turn in TURN_MS
  /* The server cannot know the theme, so until it has been read each place holds both themes' frames and CSS shows one
     (ds.css, by the attribute the head script sets before paint). The first read keeps that one and drops the other. */
  const [read, setRead] = React.useState(false);
  const live = React.useRef({ onWall, was, set: light, seen: false, pool: extras.slice(16) }); // the first 16 extras are on the wall (side columns); the rest come in by the idle swap
  React.useEffect(() => void Object.assign(live.current, { onWall, was }));
  // a new list (`?homefix` drops repeats right after hydration) before any swap has run
  React.useEffect(() => void (live.current.pool = extras.slice(16)), [extras]);
  /* ds: the wall takes the theme's set. The first read is a cut (the splash is still up). A change after that
     waits TURN_AFTER, then each card turns over to its new photo (the idle wall's own card turn), TURN_GAP apart. */
  React.useEffect(() => {
    const L = live.current;
    if (theme === null) return;
    const first = !L.seen;
    L.seen = true;
    if (first) setRead(true);
    if (L.set === frames) return;
    L.set = frames;
    if (first || matches("calm") || !flipMs()) {
      setOnWall(frames);
      setWas({});
      return;
    }
    /* The new set loads during the wait, so each card turns on time (real Safari took 0.4s to bring a photo in). */
    const warm = frames.map((f) => {
      const { props } = getImageProps({ src: f.src, alt: "", fill: true, sizes: SIZES });
      const im = Object.assign(new window.Image(), { sizes: props.sizes ?? "", srcset: props.srcSet ?? "", src: props.src });
      void im.decode().catch(() => {}); // decoded too, and held until the turn (the cleanup below drops them)
      return im;
    });
    const ts = [
      setTimeout(() => setQuick(false), TURN_AFTER + frames.length * TURN_GAP + TURN_MS + 300),
      setTimeout(
        () => (
          setQuick(true),
          frames.forEach((f, i) =>
            ts.push(
              setTimeout(() => {
                const old = live.current.onWall[i];
                if (!old || old.src === f.src) return;
                setWas((w) => ({ ...w, [i]: old }));
                setOnWall((n) => n.map((x, k) => (k === i ? f : x)));
              }, i * TURN_GAP),
            ),
          )
        ),
        TURN_AFTER,
      ),
    ];
    return () => (ts.forEach(clearTimeout), void (warm.length = 0));
  }, [frames, theme]);
  React.useEffect(() => {
    if (matches("calm") || homefix) return;
    let last = performance.now(),
      swapped = 0;
    const touch = () => (last = performance.now());
    const evs = ["pointermove", "pointerdown", "wheel", "scroll", "keydown", "touchstart"] as const;
    evs.forEach((e) => addEventListener(e, touch, { passive: true }));
    const id = setInterval(() => {
      const t = performance.now(),
        L = live.current;
      if (document.documentElement.hasAttribute("data-mt-intro")) return void (last = t); // the 4 still seconds start when the splash lifts
      if (t - last < STILL || t - swapped < EVERY || document.hidden || !L.pool.length) return;
      const on = [...(root.current?.querySelectorAll<HTMLElement>("figure[data-i]") ?? [])].filter((f) => inView(f, L.was));
      if (!on.length) return;
      swapped = t;
      const i = +on[Math.floor(Math.random() * on.length)].dataset.i!;
      const next = L.pool.shift()!,
        old = L.onWall[i];
      L.pool.push(old);
      setWas((w) => ({ ...w, [i]: old }));
      setOnWall((n) => n.map((f, k) => (k === i ? next : f)));
    }, 500);
    return () => (clearInterval(id), evs.forEach((e) => removeEventListener(e, touch)));
  }, [homefix]);
  React.useEffect(() => {
    if (matches("calm") || !homefix) return;
    /* `?homefix`: the still wall turns sooner and on an uneven beat, never the same card twice running and from anywhere in
       the pool, in bursts: now and then a second card follows 300ms after the first. A pointer resting or
       drifting no longer holds it, only scroll, wheel, key and touch. */
    let last = performance.now(),
      prev = -1,
      timer = 0;
    const pair: number[] = [];
    const flip = (avoid: number) => {
      const L = live.current;
      const on = [...(root.current?.querySelectorAll<HTMLElement>("figure[data-i]") ?? [])]
        .filter((f) => inView(f, L.was))
        .map((f) => +f.dataset.i!)
        .filter((i) => i !== prev && i !== avoid);
      if (!on.length || !L.pool.length) return -1;
      const i = on[Math.floor(Math.random() * on.length)];
      const [next] = L.pool.splice(Math.floor(Math.random() * L.pool.length), 1),
        old = L.onWall[i];
      L.pool.push(old);
      prev = i;
      setWas((w) => ({ ...w, [i]: old }));
      setOnWall((n) => n.map((f, k) => (k === i ? next : f)));
      return i;
    };
    const plan = (ms: number) => (clearTimeout(timer), (timer = window.setTimeout(tick, ms)));
    const tick = () => {
      const t = performance.now();
      if (document.documentElement.hasAttribute("data-mt-intro")) return void ((last = t), plan(250)); // the still seconds start when the splash lifts
      if (t - last < IDLE_FIRST || document.hidden) return plan(Math.max(250, IDLE_FIRST - (t - last)));
      const step = idleStep(Math.random);
      const i = flip(-1);
      if (i >= 0 && step.pair) pair.push(window.setTimeout(() => flip(i), 300));
      plan(step.gap);
    };
    // a burst's second turn is dropped too, so nothing turns once the visitor moves (Mac, #2009)
    const touch = () => ((last = performance.now()), pair.forEach(clearTimeout), (pair.length = 0), plan(IDLE_FIRST));
    const evs = ["wheel", "scroll", "keydown", "touchstart"] as const;
    evs.forEach((e) => addEventListener(e, touch, { passive: true }));
    plan(IDLE_FIRST);
    return () => (clearTimeout(timer), pair.forEach(clearTimeout), evs.forEach((e) => removeEventListener(e, touch)));
  }, [homefix]);
  const done = (i: number) => setWas((w) => Object.fromEntries(Object.entries(w).filter(([k]) => +k !== i)));
  return { root, onWall, was, done, ms: quick ? TURN_MS : undefined, twins: ds && dark?.length ? dark : undefined, read };
}

export function HomeHero({ frames: first, extras, dark }: { frames: HomeFrame[]; extras: HomeFrame[]; dark?: HomeFrame[] }) {
  const { root, onWall: frames, was, done, ms, twins, read } = useIdleWall(first, extras, dark);
  const fix = useHomefix();
  React.useEffect(() => {
    if (!fix) return;
    /* `?homefix`: the wall's photos load now and are decoded ahead, not when a flick brings them near (a fast first
       flick met blank tiles). Only the set the theme shows and the columns this screen shows; the rows off the wall wait. */
    for (const im of root.current?.querySelectorAll<HTMLImageElement>(".mt-wall figure:not(.xr) img") ?? []) {
      if (!im.getClientRects().length || getComputedStyle(im).visibility === "hidden") continue;
      im.loading = "eager";
      if (im.getAttribute("src")) void im.decode().catch(() => {});
    }
  }, [fix, root]);
  // extras: the ranges are EXTRAS (lib/home/data.ts)
  const cols = [0, 1, 2].map((c) => ({
    c,
    list: [
      ...[0, 1, 2, 3].map((r) => ({ f: frames[c + r * 3], i: c + r * 3, xr: false })),
      ...XR.map((r) => ({ f: extras[EXTRAS.sides + (r - 4) * 3 + c], i: c + r * 3, xr: true })),
    ].filter((x) => x.f),
  }));
  const sides = SIDES.map((c, k) => ({
    c,
    list: [
      ...[0, 1, 2, 3].map((r) => ({ f: extras[k * EXTRAS.perCol + r], i: -1, xr: false })),
      ...XR.map((r) => ({ f: extras[EXTRAS.xrSides + k * 2 + (r - 4)], i: -1, xr: true })),
    ].filter((x) => x.f),
  }));
  return (
    <section className="mt-hero" data-mt="hero" data-hold="1.6" ref={root}>
      <div className="mt-stage">
        {/* Before the wall in the DOM so Tab reaches Inquire and Book a session first, while the name is still on screen (it is hidden once scrolled away). z-index keeps it painted over the wall. */}
        <div className="mt-name" data-mt-name>
          <div className="mt-scrim" aria-hidden />
          <div className="mt-name-in">
            <h1>Julian Gigola</h1>
            {/* a span a letter: each takes white, black or grey from what is under it (tone() in motion/hero.ts). Screen readers get the line once, as plain text. */}
            <p className="lbl mt-cap">
              <span className="sr-only">Photographer and creative director, San Francisco Bay Area</span>
              <span aria-hidden>
                {letters("Photographer and creative director")} <span className="sep w">| </span>
                <span className="pl">{letters("San Francisco Bay Area")}</span>
              </span>
            </p>
          </div>
          <div className="mt-ctas">
            <Link className="btn fill" href="/contact/form">
              Inquire
            </Link>
            <Link className="btn" href="/book">
              Book a session
            </Link>
          </div>
        </div>
        <div className="mt-wall">
          {[...sides.slice(0, 2), ...cols, ...sides.slice(2)].map(({ c, list }) => (
            // side columns are real links too: from 1920px wide they are part of the wall for good. Where a screen hides one, visibility takes its links with it.
            <div
              key={c}
              className={c < 0 || c > 2 ? "mt-col side" : "mt-col"}
              data-col={c}
              data-lag={A[mod3(c)]}
              style={{ "--c": c, "--top": TOPS[mod3(c)] } as React.CSSProperties}
            >
              {list.map(({ f, i, xr }) =>
                i >= 0 && !xr ? (
                  <Fig
                    key={i}
                    f={f}
                    was={was[i]}
                    onDone={() => done(i)}
                    i={i}
                    eager={i < 3}
                    idle
                    ms={ms}
                    twin={read || twins?.[i]?.src === f.src ? undefined : twins?.[i]}
                    lazy={!!twins}
                  />
                ) : (
                  <Fig key={f.src} f={f} i={i} xr={xr} />
                ),
              )}
            </div>
          ))}
        </div>
        {twins ? <script dangerouslySetInnerHTML={{ __html: WALL_HEAD }} /> : null}
      </div>
      <div className="mt-more">
        <Link className="btn" href="/portfolio">
          See the work
        </Link>
      </div>
    </section>
  );
}
