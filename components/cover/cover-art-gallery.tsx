"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import { Lightbox, useLightbox } from "@/components/cover/lightbox";
import { COVER_PRESS } from "@/lib/home/data";
import { sleeveTilt } from "./sleeve-tilt";
import "@/components/home/motion/rows.css";
import { CoverSound, pageTouched, playSound, stopSound, useSound } from "@/components/cover/cover-sound";
import type { CoverRelease } from "@/lib/work/cover-art-types";
import { useV4pages } from "@/lib/flags/v4pages";

/* ── the cover-art sheet ──────────────────────────────────────────
 * Every release, three across at every size. Each cell is the V4 home's
 * sleeve (`.mt-sleeve`, mtscroll.css): on a fine pointer the cover lifts and
 * its record slides out. A click opens side A; the back is in the viewer,
 * which pages through every side in order.
 * ─────────────────────────────────────────────────────────────── */

/** How a release reads to a screen reader, sides included. */
export function coverLabel(title: string, artist: string, frames: CoverRelease["frames"]): string {
  const sides = frames
    .map((f) => f.side?.toLowerCase())
    .filter(Boolean)
    .join(" and ");
  return `${title} by ${artist}${sides ? `, ${sides}` : ""}`;
}

/** Which releases open as a 2x2 cell (the bento): spread through the list, first one included. The count is the
 *  smallest that ends both the 4-column desktop grid and the 2-column phone grid on a full row (n + 3k cells). */
export function featured(n: number): Set<number> {
  for (let k = 2; k <= Math.floor(n / 3); k++) {
    if ((n + 3 * k) % 4 === 0) return new Set(Array.from({ length: k }, (_, i) => Math.round((i * n) / k)));
  }
  return new Set();
}

export function CoverArtGallery({ releases }: { releases: CoverRelease[] }) {
  const list = React.useRef<HTMLUListElement>(null);
  /** The name tag that follows the pointer over a cover (no names in the grid, so every edge lines up). */
  const tag = React.useRef<HTMLDivElement>(null);
  /* The song on the cover (`snd`, components/cover/cover-sound.tsx): the pointer held on one for 1 second plays
     it, so crossing or browsing the grid fires nothing, and the viewer's Preview button does (Julian). */
  const snd = useV4pages("snd");
  const playing = useSound();
  /** The release whose clip a click started: the viewer's, so the pointer leaving its sleeve does not stop it. */
  const held = React.useRef("");
  /** When the viewer last closed: the pointer is still on the sleeve it opened from, and that is not a held hover. */
  const shut = React.useRef(0);
  /** Until the pointer leaves a sleeve after the viewer closed, entering one is not a hover. */
  const rest = React.useRef(false);
  React.useEffect(() => {
    const ac = new AbortController();
    const fine = matchMedia("(hover:hover) and (pointer:fine)"),
      calm = matchMedia("(prefers-reduced-motion: reduce)");
    const ok = () => fine.matches && !calm.matches;
    const tg = tag.current;
    const put = (x: number, y: number) => tg && (tg.style.transform = `translate3d(${x + 20}px,${y + 24}px,0)`);
    const hide = () => tg?.removeAttribute("data-on");
    list.current?.querySelectorAll<HTMLElement>(".mt-sleeve").forEach((it) => {
      sleeveTilt(it, ok, { signal: ac.signal });
      if (tg) {
        const show = () => {
          tg.children[0].textContent = it.dataset.title ?? "";
          tg.children[1].textContent = it.dataset.artist ?? "";
          tg.setAttribute("data-on", "");
        };
        it.addEventListener("pointerenter", (e) => e.pointerType !== "touch" && (put(e.clientX, e.clientY), show()), { signal: ac.signal });
        it.addEventListener("pointermove", (e) => e.pointerType !== "touch" && put(e.clientX, e.clientY), { signal: ac.signal });
        it.addEventListener("pointerleave", hide, { signal: ac.signal });
        it.addEventListener("pointerdown", hide, { signal: ac.signal });
        // keyboard: the tag sits at the cover's lower left
        it.addEventListener("focus", () => it.matches(":focus-visible") && (put(it.getBoundingClientRect().left, it.getBoundingClientRect().bottom - 40), show()), { signal: ac.signal });
        it.addEventListener("blur", hide, { signal: ac.signal });
      }
      const slug = it.dataset.snd;
      if (!slug) return;
      let wait = 0;
      it.addEventListener(
        "pointerenter",
        (e) => {
          if (e.pointerType === "touch" || !ok() || rest.current || performance.now() - shut.current < 1200) return;
          wait = window.setTimeout(() => {
            // Browsers block sound before a first click or key: do not even ask for the file until then.
            if (ac.signal.aborted || !pageTouched()) return;
            playSound(slug);
          }, 1000);
        },
        { signal: ac.signal },
      );
      it.addEventListener(
        "pointerleave",
        () => {
          rest.current = false;
          clearTimeout(wait);
          if (held.current !== slug) stopSound(slug);
        },
        { signal: ac.signal },
      );
    });
    return () => {
      ac.abort();
      if (snd) stopSound();
    };
  }, [snd]);

  // The lightbox pages through every side in order, so arrowing off side A
  // lands on side B rather than skipping to the next release.
  const frames = React.useMemo(() => releases.flatMap((r) => r.frames), [releases]);
  const lightbox = useLightbox(frames);

  // Closing the viewer, or arrowing to another release in it, ends the clip. The back of the same sleeve does not.
  const quiet = () => {
    if (!held.current) return;
    held.current = "";
    stopSound();
  };
  const shown = frames[lightbox.index]?.src;
  const at = releases.find((r) => r.frames.some((f) => f.src === shown));
  const viewing = lightbox.open ? (at?.slug ?? "") : "";
  /** The release the viewer closed on: Close lands on its cell, marked. */
  const [hit, setHit] = React.useState("");
  // Every way the viewer closes (Close, Escape, Back through its history entry) lands here, not only Close's handler.
  const [was, setWas] = React.useState(false);
  if (was !== lightbox.open) {
    setWas(lightbox.open);
    if (!lightbox.open) setHit(at?.slug ?? "");
  }
  const opened = React.useRef(false);
  React.useEffect(() => {
    if (lightbox.open) {
      opened.current = true;
      return;
    }
    if (!opened.current) return;
    opened.current = false;
    // Safari sends pointerenter to the sleeve under a resting pointer late after the viewer goes: no song for that.
    shut.current = performance.now();
    rest.current = true;
    quiet();
    // a reload after Close shows the grid, not the viewer again
    const u = new URL(location.href);
    if (u.searchParams.has("cover")) {
      u.searchParams.delete("cover");
      history.replaceState(history.state, "", u);
    }
  }, [lightbox.open]);
  React.useEffect(() => {
    if (snd && viewing && viewing !== held.current) quiet();
  }, [snd, viewing]);

  // A cell opens at its own position in that flat sequence. Keyed by `src`,
  // which is unique per side.
  const positions = React.useMemo(() => new Map(frames.map((f, i) => [f.src, i])), [frames]);

  // `?cover=<slug>`: a cover clicked on the home (components/home/rows.tsx) arrives open in the viewer, on side A, with no history entry of its own: one Back goes home.
  // Back from the form the viewer's Inquire opened lands on the viewer's own entry (`zoom`): it opens again there, and Back closes it.
  React.useEffect(() => {
    const slug = new URLSearchParams(location.search).get("cover");
    const release = slug ? releases.find((r) => r.slug === slug) : undefined;
    if (release)
      lightbox.show(positions.get(release.frames[0].src) ?? 0, null, (history.state as { zoom?: string } | null)?.zoom ? "reuse" : false);
    // once, on arrival: a later change of releases is not a new arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const big = React.useMemo(() => featured(releases.length), [releases.length]);

  return (
    <>
      <ul ref={list} data-ring="Zoom" className="cv4">
        {releases.map((release, i) => {
          const front = release.frames[0];
          if (!front) return null;

          return (
            <li key={release.slug} className={big.has(i) ? (i > 0 ? "big r" : "big") : undefined} data-hit={release.slug === hit ? "" : undefined}>
              <button
                type="button"
                onClick={(e) => {
                  // Opening plays nothing (Preview in the viewer does); a clip the hover already started keeps playing
                  // into the viewer, and ends when it closes.
                  if (snd && playing === release.slug) held.current = release.slug;
                  lightbox.show(positions.get(front.src) ?? 0, e.currentTarget.querySelector<HTMLElement>("img"));
                }}
                aria-label={`Open ${coverLabel(release.title, release.artist, release.frames)}`}
                data-vt={front.src}
                data-ring="Zoom"
                data-title={release.title}
                data-artist={release.artist}
                data-snd={snd ? release.slug : undefined}
                // The record turns while its clip plays (v4pages.css). An attribute, not a class: a changing
                // className made React rewrite the class and drop the hover's `hv`, so the sleeve fell back in.
                data-playing={snd && playing === release.slug ? "" : undefined}
                className="group mt-sleeve"
                // The pressing: the home's color where it names one, the cover's own otherwise.
                style={{ "--press": COVER_PRESS[release.slug] ?? front.color } as React.CSSProperties}
              >
                <span className="disc" aria-hidden />
                <span className="face">
                  <Image
                    data-frame={front.src}
                    src={front.src}
                    alt={front.alt}
                    fill
                    sizes={big.has(i) ? "(max-width: 700px) 100vw, 50vw" : "(max-width: 700px) 50vw, 25vw"}
                    priority={i < 4}
                    style={{ background: front.color }}
                  />
                </span>
                </button>
            </li>
          );
        })}
      </ul>

      <div ref={tag} className="cv4tag" aria-hidden>
        <b />
        <span />
      </div>

      <Lightbox
        frames={frames}
        name="Cover Art"
        bare
        {...lightbox}
        caption={
          at ? (
            <p className="cv4v">
              <b>{at.title}</b>
              <span className="label text-muted-foreground">
                {at.artist}
                {at.frames.length > 1 ? ` · ${frames[lightbox.index]?.side ?? ""}` : ""}
              </span>
            </p>
          ) : null
        }
        action={
          at ? (
            <Link
              className="cv4i label glass mr-2 px-4 py-2.5 text-foreground press active:scale-[0.97]"
              data-ring="Inquire"
              data-stick=""
              href={`/contact/form?${new URLSearchParams({ type: "coverart", ref: at.title })}`}
              // Back from the form opens the viewer again on this cover (the arrival effect above).
              onClick={() => {
                const u = new URL(location.href);
                u.searchParams.set("cover", at.slug);
                history.replaceState(history.state, "", u);
              }}
            >
              Inquire
            </Link>
          ) : null
        }
        // counted by release, as the page's own count is: a sleeve's back is the same record
        place={[
          Math.max(
            0,
            releases.findIndex((r) => r.frames.some((f) => f.src === shown)),
          ) + 1,
          releases.length,
        ]}
        note={snd ? <CoverSound slug={viewing} onPlay={() => (held.current = viewing)} /> : undefined}
      />
      {/* On the body: `main` carries a transform, and a fixed line inside it would sit at the foot of the page. */}
      {snd && !lightbox.open ? createPortal(<CoverSound className="cv4sf" />, document.body) : null}
    </>
  );
}
