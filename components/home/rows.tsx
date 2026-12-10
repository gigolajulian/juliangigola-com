"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { COVER_RELEASES } from "@/lib/work/cover-art-data";
import type { CoverRelease } from "@/lib/work/cover-art-types";
import { media } from "@/lib/device";
import { projectHref } from "@/lib/work/project-href";
import { COVER_KEYS, FILM_DRESS, type HomeFilm } from "@/lib/home/data";
import { pad } from "@/lib/utils";

/** A home cover opens on the Cover art page, in that page's viewer (`?cover=`, components/cover/cover-art-gallery.tsx). */
export const coverHref = (slug: string) => `${projectHref("coverart")}?cover=${encodeURIComponent(slug)}`;

const COVERS = COVER_KEYS.map((k) => COVER_RELEASES.find((r) => r.slug === k)).filter((r): r is CoverRelease => !!r);
/** The crate turns to the next pick this often (Julian's pick, mock B, 2026-12-06). */
const EVERY = 4000;

/* Cover art (Julian, 2026-12-06, mock B "the crate"): one big square and his eight picks as a list, like the Motion row.
   The square turns to the next pick every 4s with the San Jose tiles' crossfade (#1969): the new cover fades in on top,
   the old one holds at full under it, so nothing dims mid-turn. A title under the pointer or the focus shows its cover and
   holds the turn; off screen, a hidden tab, Pause and reduced motion hold it too. A cover mounts only when it is next. */
export function HomeCovers() {
  // [cover on, covers mounted, cover before]
  const [at, setAt] = React.useState([0, 2, -1]);
  // WCAG 2.2.2: it turns by itself, so it gets a way to stop.
  const [paused, setPaused] = React.useState(false);
  const held = React.useRef(false);
  const ref = React.useRef<HTMLElement>(null);
  const show = (i: number) => setAt(([on, n]) => (i === on ? [on, n, -1] : [i, Math.max(n, i + 2), on]));
  React.useEffect(() => {
    if (paused || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let seen = false;
    const io = new IntersectionObserver(([e]) => void (seen = e.isIntersecting), { threshold: 0.25 });
    io.observe(ref.current!);
    const t = setInterval(() => {
      if (!held.current && seen && !document.hidden) setAt(([on, n]) => [(on + 1) % COVERS.length, Math.max(n, on + 3), on]);
    }, EVERY);
    return () => (io.disconnect(), clearInterval(t));
  }, [paused]);
  const [on, mounted, was] = at;
  const cur = COVERS[on];
  return (
    <section className="mt-covers" data-mt="covers" aria-labelledby="mt-cv-h" ref={ref}>
      <div className="mt-frame mt-crate">
        {/* A pointer's shortcut to the cover on screen; the list below is the way in for a keyboard or a screen reader. */}
        <Link className="mt-cr-stage" href={coverHref(cur.slug)} tabIndex={-1} aria-hidden>
          {COVERS.slice(0, mounted).map((c, i) => (
            <Image
              key={c.slug}
              className={i === on ? "on" : i === was ? "was" : undefined}
              src={c.frames[0].src}
              alt=""
              fill
              sizes="(max-width: 860px) 100vw, 50vw"
              style={{ background: c.frames[0].color }}
            />
          ))}
          <span className="mt-cr-n lbl" aria-hidden>
            {pad(on + 1)} / {pad(COVERS.length)}
          </span>
        </Link>
        <div className="mt-cr-side">
          <h2 id="mt-cv-h">Cover art</h2>
          <p className="mt-cr-sub mute">Singles and albums I designed and art-directed, front to back.</p>
          <ol
            className="mt-cr-list"
            aria-label="Covers"
            onPointerEnter={() => (held.current = true)}
            // a title with the keyboard focus keeps the hold when the pointer leaves
            onPointerLeave={(e) => (held.current = e.currentTarget.contains(document.activeElement))}
            onFocus={() => (held.current = true)}
            onBlur={(e) => (held.current = e.currentTarget.contains(e.relatedTarget as Node | null))}
          >
            {COVERS.map((c, i) => (
              <li key={c.slug} data-on={i === on ? "" : undefined}>
                <Link href={coverHref(c.slug)} onPointerEnter={(e) => e.pointerType !== "touch" && show(i)} onFocus={() => show(i)}>
                  <span className="n lbl">{pad(i + 1)}</span>
                  <span className="t">{c.title}</span>
                  <span className="k lbl">{c.artist}</span>
                </Link>
              </li>
            ))}
          </ol>
          <div className="mt-cr-acts">
            <Link className="btn fill" href="/portfolio/coverart">
              See all {COVER_RELEASES.length} covers
            </Link>
            <Link className="btn" href={`/contact/form?${new URLSearchParams({ type: "coverart", ref: "Cover art" })}`}>
              Inquire
            </Link>
            <button type="button" className="lbl mt-mopause" onClick={() => setPaused((p) => !p)}>
              <span>{paused ? "Play" : "Pause"}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

/* Motion (Julian 2026-11-26, mock A): one plain screen. The reel plays by default and is not on the list; hovering or
   focusing a title previews that film, leaving the list goes back to the reel. A click opens the film on /portfolio/video.
   On touch the first tap on a title previews it, a tap on the current one opens it. motion/rows.ts plays the previews. */
export function HomeFilms({ films }: { films: HomeFilm[] }) {
  const [cur, setCur] = React.useState(0);
  // WCAG 2.2.2: the reel starts by itself and loops, so it gets a way to stop. motion/rows.ts reads `data-paused`.
  const [paused, setPaused] = React.useState(false);
  // `data-was`: the film that was on screen stays under the new one until the new one is drawn, so the cut never shows black.
  const was = React.useRef(0);
  const list = React.useRef<HTMLOListElement>(null);
  React.useEffect(() => {
    const sec = list.current!.closest("section")!;
    sec.querySelectorAll<HTMLElement>(".mt-film").forEach((f, i) => {
      f.toggleAttribute("data-on", i === cur);
      f.toggleAttribute("data-was", i === was.current && i !== cur);
    });
    was.current = cur;
  }, [cur]);
  const hover = () => media("fine").matches;
  // a finger on a touch-only screen: its first tap previews. A screen reader's activation has no pointer and opens at once.
  const touch = React.useRef(false);
  const back = (e: React.FocusEvent | React.MouseEvent) => {
    const to = (e as React.FocusEvent).relatedTarget as Node | null;
    const kept = e.type === "mouseleave" ? list.current!.querySelector(":focus-visible") : to && list.current!.contains(to);
    // a phone keeps the film it was given: the reel is a row there
    if (!kept && !matchMedia("(max-width: 599px)").matches) setCur(0);
  };
  const dress = FILM_DRESS[films[cur].title];
  return (
    <section className="mt-motion" data-mt="motion" data-cur={cur} data-paused={paused ? "" : undefined} aria-labelledby="mt-mo-h">
      <div className="mt-stage">
        <div className="mt-mohead">
          <h2 id="mt-mo-h">Motion</h2>
          <p className="lbl mute">Director of Photography</p>
        </div>
        <div className="mt-mofilms" aria-hidden>
          {films.map((f, i) => (
            <div
              key={f.id}
              className="mt-film"
              data-film={f.id}
              data-preview={f.preview}
              data-file={f.file}
              data-on={i === 0 ? "" : undefined}
              style={FILM_DRESS[f.title]?.zoom ? ({ "--z": FILM_DRESS[f.title]?.zoom } as React.CSSProperties) : undefined}
            >
              {f.poster ? <Image src={f.poster} alt="" fill sizes="100vw" priority={false} /> : null}
            </div>
          ))}
        </div>
        {dress?.mark ? (
          <span
            key={dress.mark.src}
            className="mt-molg"
            role="img"
            aria-label={dress.mark.name}
            style={{ "--m": `url(${dress.mark.src})`, "--ar": dress.mark.w / dress.mark.h } as React.CSSProperties}
          />
        ) : null}
        <ol className="mt-molist" ref={list} onMouseLeave={back} onBlur={back} aria-label="Films">
          {films.map((f, i) => {
            // the reel row shows on phones only (mtscroll.css), so a tap brings it back; elsewhere leaving the list does
            return (
              <li key={f.id} data-on={i === cur ? "" : undefined} data-reel={i === 0 ? "" : undefined}>
                <Link
                  href={f.href}
                  onMouseEnter={() => hover() && setCur(i)}
                  // keyboard focus previews; a tap's own focus must not, or the tap that follows opens the film
                  onFocus={(e) => e.currentTarget.matches(":focus-visible") && setCur(i)}
                  onPointerDown={(e) => (touch.current = e.pointerType === "touch" && matchMedia("(hover: none)").matches)}
                  onClick={(e) => {
                    // touch: the first tap previews, the next one opens
                    if (touch.current && i !== cur) {
                      e.preventDefault();
                      setCur(i);
                    }
                  }}
                >
                  {/* the number is a CSS counter: 01 to 04 on a phone with the reel, 01 to 03 elsewhere */}
                  <span className="n lbl" />
                  <span className="t">{f.title}</span>
                  <span className="k lbl">
                    {f.kind} <i aria-hidden>|</i> {f.client}
                    <span className="w">Watch</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
        <div className="mt-moacts">
          <button type="button" className="lbl mt-mopause" onClick={() => setPaused((p) => !p)}>
            <span>{paused ? "Play" : "Pause"}</span>
          </button>
          <Link className="btn mt-sm mt-momore" href="/portfolio/video">
            View more
          </Link>
        </div>
      </div>
    </section>
  );
}
