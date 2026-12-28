"use client";

import * as React from "react";
import Link from "./intent-link";
import { usePathname } from "next/navigation";
import { FootLast, FootReach } from "./foot-parts";
import { media } from "@/lib/device";
import { useGifts } from "@/lib/flags/gifts";
import { cssDrift, driftLoop } from "@/lib/motion/drift";

/* The ending of an inner page (inner-pages plan foot, g1):
   the V4 home footer without its photo wall, about half a screen tall. Four
   link columns with Book online first, a drifting phrase ("Book me" and its variants) as one
   plain link to /book (no card is mounted here), then the last line. On
   desktop the page's last block sinks and dims while this slides over it.
   Styles: app/styles/v4pages.css. */
/* Julian's lines. A project page takes one by its slug, so it reads the same on every visit; every other page says the first. */
const PHRASES = [
  "Book me",
  "Shoot with me",
  "You’re next",
  "Work with me",
  "Book a shoot",
  "Bring me your idea",
  "Book your next shoot",
  "Book a session with me",
  "Make something with me",
  "Plan a shoot with me",
  "Your idea, on camera",
];
const phraseFor = (path: string) => {
  const slug = path.match(/^\/portfolio\/([^/]+)$/)?.[1];
  if (!slug || slug === "video") return PHRASES[0];
  let h = 0;
  for (const c of slug) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PHRASES[h % PHRASES.length];
};
/* The inquiry form's types (components/contact/inquire.tsx TYPE); weddings has none, so it opens the form plain. */
/* Slug and name only, kept here so every page does not ship the booking catalog and content/site.json
   (BOOK_ROWS / QUOTE_OPTS in lib/home/data.ts, which tests/components/site/site-v4pages.test.tsx matches these against). */
const BOOK_ROWS = [
  { slug: "portraits", name: "Portraits", href: "/portraits" },
  { slug: "headshots", name: "Headshots", href: "/headshots" },
  { slug: "graduation", name: "Graduation", href: "/graduation-photos" },
  { slug: "studio-digitals", name: "Studio digitals", href: "/model-digitals" },
];
const QUOTE_OPTS = [
  { key: "commercial", name: "Commercial" },
  { key: "music", name: "Music" },
  { key: "fashion", name: "Fashion" },
  { key: "weddings", name: "Weddings" },
];
const ASK: Record<string, string> = { music: "coverart", fashion: "editorial", commercial: "campaign" };
// local on purpose: importing motion/engine.ts would pull the home motion engine into every inner page
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** `bare`: no drifting phrase and no sink, the links and the last line only (the booking pages: Julian wanted a way around and the copyright, not the big text). */
const still = () => () => {};
/** Where the phrase goes: the page's own `data-ask` (a brand's page names its inquiry), else the sessions. */
const askOf = () => document.querySelector("[data-ask]")?.getAttribute("data-ask") || "/book";
export function PageFoot({ bare = false }: { bare?: boolean } = {}) {
  const foot = React.useRef<HTMLElement>(null);
  const row = React.useRef<HTMLSpanElement>(null);
  const path = usePathname();
  const ask = React.useSyncExternalStore(still, askOf, () => "/book");
  // a brand is not sent to "Book a session with me"
  const phrase = ask === "/book" ? phraseFor(path) : "Work with me";
  const gifts = useGifts();

  React.useEffect(() => {
    const el = foot.current,
      r = row.current;
    if (!el || !r || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const mqD = media("held");
    // What sinks: a block that names itself (the project page's Next), else the one right above the footer.
    let sink = document.querySelector<HTMLElement>("[data-sink]") ?? (el.previousElementSibling as HTMLElement | null);
    // a block hidden at this size (the phone list on /portfolio/video) is skipped
    while (sink && !sink.offsetHeight && sink.previousElementSibling) sink = sink.previousElementSibling as HTMLElement;
    // A last block to read or press stays put (About's services and buttons): the footer follows it instead of sliding over it.
    if (sink?.hasAttribute("data-no-sink")) sink = null;
    let raf = 0,
      t0 = 0,
      y0 = scrollY,
      x = 0,
      v = 0,
      pk = 0,
      W = 0,
      out = 0,
      hot = false;
    // What moves: the block, or on a grid (/portfolio) only the tiles in its last screen. Sinking and dimming
    // the whole grid while its photos drift dropped frames.
    let parts: HTMLElement[] = [];
    const setOut = (o: number) => {
      if (!sink || o === out) return;
      if (!out) {
        const tiles = sink.querySelectorAll<HTMLElement>(".wgrid .wt");
        parts = tiles.length ? [...tiles].filter((t) => t.getBoundingClientRect().bottom > -innerHeight) : [sink];
      }
      out = o;
      // only while the footer is arriving: at rest nothing has a transform or a layer
      for (const p of parts) {
        p.toggleAttribute("data-v4-sink", o > 0);
        if (o > 0) p.style.setProperty("--out", o.toFixed(3));
        else p.style.removeProperty("--out");
      }
    };
    let near = false;
    // the footer's arrival and the phrase speed, with the push from scroll eased in: the same numbers either way
    const step = (now: number) => {
      const dt = Math.min(50, now - (t0 || now));
      t0 = now;
      const dy = scrollY - y0;
      y0 = scrollY;
      const b = el.getBoundingClientRect();
      // 0 as the footer's top reaches the bottom of the screen, 1 once it is all up. Not on a page too short to scroll it in.
      setOut(mqD.matches && document.documentElement.scrollHeight - innerHeight >= b.height ? clamp((innerHeight - b.top) / b.height) : 0);
      // The phrase drift of mt/motion/foot.ts: 68 design px a second, 54 under the pointer, plus what the scroll adds.
      const u = clamp(Math.min(innerWidth / 1440, innerHeight / 900), 0.7, 1.6);
      W ||= (r.firstElementChild as HTMLElement).getBoundingClientRect().width;
      pk = clamp(pk * Math.pow(0.94, dt / 16.7) + dy * 0.0012, -0.35, 0.35);
      if (Math.abs(pk) < 0.0005) pk = 0;
      const to = (hot ? 0.054 : 0.068) * u;
      v += (to + pk - v) * (1 - Math.exp(-dt / 180));
      return { dt, u, to };
    };
    let tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const { dt } = step(now);
      x += v * dt;
      r.style.transform = `translate3d(${(-(((x % W) + W) % W || 0)).toFixed(1)}px,0,0)`;
    };
    let wake = () => {};
    let loop: Animation | null = null,
      loopW = 0,
      loopU = 0;
    if (cssDrift()) {
      // The phrase runs on the compositor; script only on scroll, resize or hover, until the speed has settled.
      tick = (now: number) => {
        const { u, to } = step(now);
        if (!pk && Math.abs(to - v) < 0.0005) v = to;
        if (!loop || W !== loopW || u !== loopU) {
          loop?.cancel();
          loop = driftLoop(r, (loopW = W), 0.068 * (loopU = u));
        }
        loop.playbackRate = v / (0.068 * u);
        raf = pk || v !== to ? requestAnimationFrame(tick) : 0;
      };
      wake = () => {
        if (near && !raf) {
          t0 = 0;
          raf = requestAnimationFrame(tick);
        }
      };
      addEventListener("scroll", wake, { passive: true });
    }
    const io = new IntersectionObserver(
      ([e]) => {
        cancelAnimationFrame(raf);
        raf = 0;
        t0 = 0;
        y0 = scrollY;
        near = e.isIntersecting;
        if (!near) setOut(0);
        if (cssDrift()) {
          if (near) loop?.play();
          else loop?.pause();
          wake();
        } else if (near) raf = requestAnimationFrame(tick);
      },
      { rootMargin: "50% 0px" },
    );
    io.observe(el);
    const size = () => {
      W = 0;
      wake();
    };
    const over = (e: PointerEvent) => {
      hot = e.type === "pointerenter" && e.pointerType === "mouse";
      wake();
    };
    addEventListener("resize", size);
    const link = r.parentElement!;
    link.addEventListener("pointerenter", over);
    link.addEventListener("pointerleave", over);
    return () => {
      cancelAnimationFrame(raf);
      loop?.cancel();
      removeEventListener("scroll", wake);
      io.disconnect();
      removeEventListener("resize", size);
      link.removeEventListener("pointerenter", over);
      link.removeEventListener("pointerleave", over);
      setOut(0);
    };
  }, []);

  return (
    <footer className={bare ? "v4f v4f-bare" : "v4f"} ref={foot}>
      <nav className="v4f-cols lbl" aria-label="Footer">
        <div>
          <p className="mute">Book online</p>
          {BOOK_ROWS.map((b) => (
            <p key={b.slug}>
              <Link href={b.href}>{b.name}</Link>
            </p>
          ))}
          {gifts ? (
            <p>
              <Link href="/book#gift">Give a session</Link>
            </p>
          ) : null}
          <p>
            <Link href="/weddings">Wedding photos</Link>
          </p>
          <p>
            <Link href="/san-jose-photographer">San Jose</Link>
          </p>
          <p>
            <Link href="/san-francisco-photographer">San Francisco</Link>
          </p>
        </div>
        <div>
          <p className="mute">Inquire</p>
          {QUOTE_OPTS.map((o) => (
            <p key={o.key}>
              <Link href={ASK[o.key] ? `/contact/form?type=${ASK[o.key]}` : "/contact/form"}>{o.name}</Link>
            </p>
          ))}
        </div>
        <div>
          <p className="mute">Pages</p>
          <p>
            <Link href="/">Home</Link>
          </p>
          <p>
            <Link href="/portfolio">Portfolio</Link>
          </p>
          <p>
            <Link href="/brand-campaigns">Brand campaigns</Link>
          </p>
          <p>
            <Link href="/book">Sessions</Link>
          </p>
          <p>
            <Link href="/about">About</Link>
          </p>
        </div>
        <FootReach based="v4f-based" />
      </nav>
      {/* bare, on a phone: one row instead of the columns (Julian: "too much info" at 390) */}
      {bare ? (
        <nav className="v4f-short lbl" aria-label="Footer">
          {[
            ["Home", "/"],
            ["Portfolio", "/portfolio"],
            ["Sessions", "/book"],
            ["About", "/about"],
            ["Contact", "/contact"],
          ].map(([t, h]) => (
            <Link key={h} href={h}>
              {t}
            </Link>
          ))}
        </nav>
      ) : null}
      {bare ? null : (
        <Link className="v4f-phrase" href={ask} aria-label={phrase}>
          {/* shortcut: five copies cover a 3440px screen; add more if the phrase gets shorter or screens wider */}
          <span className="v4f-row" ref={row} aria-hidden>
            {[0, 1, 2, 3, 4].map((n) => (
              <span key={n}>{phrase}</span>
            ))}
          </span>
        </Link>
      )}
      <FootLast line="v4f-line" time="v4f-time">
        <Link href="/legal">Legal</Link>
      </FootLast>
    </footer>
  );
}
