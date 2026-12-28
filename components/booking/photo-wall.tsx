"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/site/icon";
import type { ShellParts } from "@/components/enquiry/flow";

/* ── booking with the photos first ────────────────────────────────
 * Julian, 2026-12-27, from the mock "Booking flow, photos first", Moving wall: the session's own photos beside every step
 * (over it on a phone), in two columns that drift slowly in opposite directions. The photos are split between the columns,
 * so none shows twice at once. Still with reduced motion. Styles: bookwall.css.
 * ─────────────────────────────────────────────────────────────── */

/** A photo's `sizes`, also what /book warms for the other sessions (book.tsx). */
export const WALL_SIZES = "(max-width: 800px) 50vw, (max-width: 1100px) and (orientation: portrait) 50vw, 23vw";
/** How long a photo takes to go by. A lap is a column of them, so a longer wall drifts no faster. */
const PHOTO_MS = 15_000;

/** Where the wall is: `off` holds the lap's time it was paused at. Kept by the page, as a step mounts the wall anew. */
export type Drift = { from: number | null; off: number | null };
export const STILL: Drift = { from: null, off: null };

function PhotoWall({ photos, drift, name }: { photos: string[]; drift: React.RefObject<Drift>; name: string }) {
  const box = React.useRef<HTMLDivElement>(null);
  const [off, setOff] = React.useState(drift.current.off !== null);
  /* On the page's own clock, so the next step's wall goes on from where this one was. */
  React.useLayoutEffect(() => {
    // decoration: a browser without it keeps the photos still, and the booking
    if (!("animate" in Element.prototype) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const d = drift.current;
    const now = Number(document.timeline?.currentTime ?? 0);
    d.from ??= now;
    if (off) d.off ??= now - d.from;
    else if (d.off !== null) Object.assign(d, { from: now - d.off, off: null });
    const runs = [...box.current!.children].map((col, i) => {
      const a = col.firstElementChild!.animate([{ transform: "translateY(0)" }, { transform: "translateY(-50%)" }], {
        duration: (photos.length / 2) * PHOTO_MS,
        iterations: Infinity,
        direction: i ? "reverse" : "normal",
      });
      if (d.off !== null) {
        a.pause();
        a.currentTime = d.off;
      } else a.startTime = d.from;
      return a;
    });
    return () => runs.forEach((a) => a.cancel());
  }, [off, drift, photos]);
  return (
    <div className="bw">
      <div ref={box} className="bw-in" role="img" aria-label={`${name}, photos from my sessions`}>
        {[0, 1].map((c) => (
          <div key={c} className="bw-c">
            <div>
              {/* twice over, so the lap ends where it began */}
              {[0, 1].map((lap) =>
                photos.map((src, i) =>
                  i % 2 === c ? (
                    <span key={`${lap}${src}`}>
                      <Image src={src} alt="" fill sizes={WALL_SIZES} loading="eager" fetchPriority={i < 2 && !lap ? "high" : "low"} />
                    </span>
                  ) : null,
                ),
              )}
            </div>
          </div>
        ))}
      </div>
      <button type="button" className="bw-ps" aria-label={off ? "Play the photos" : "Pause the photos"} onClick={() => setOff(!off)}>
        <Icon name={off ? "play" : "pause"} />
      </button>
    </div>
  );
}

/** The step's shell in place of `FlowShell`: where you are as bars, Back as an arrow over the heading. */
export function WallShell({
  steps,
  at,
  ok,
  head,
  sub,
  body,
  bar,
  back,
  h1,
  lead,
  foot,
  ...wall
}: ShellParts & {
  h1?: boolean;
  /** The sessions page, a step before this flow: the first bar, and what Back opens on the first step. */
  lead?: { name: string; href: string };
  /** Under the photos on a wide screen. */
  foot?: React.ReactNode;
  photos: string[];
  drift: React.RefObject<Drift>;
  name: string;
}) {
  // the last one ("Booked", "Sent") is no step to take: it is every bar filled
  const names = [...(lead ? [lead.name] : []), ...steps.slice(0, -1).map((n) => (n === "You" ? "Details" : n))];
  const cur = at === steps.length ? names.length : at - 1 + (lead ? 1 : 0);
  const top = React.useRef<HTMLDivElement>(null);
  // a step shorter than the last starts at its top, never under the header (as FlowShell's)
  React.useLayoutEffect(() => {
    if (at > 1 && top.current && top.current.getBoundingClientRect().top < 64)
      top.current.scrollIntoView({ block: "start", behavior: "instant" });
  }, [at]);
  return (
    <div className="flow bwx" data-step={at}>
      <div className="f-main">
        <div className="bw-top" ref={top}>
          {back ? (
            <button type="button" className="bw-bk" aria-label="Back" onClick={back}>
              <Icon name="left" />
            </button>
          ) : at === 1 && lead ? (
            <Link className="bw-bk" href={lead.href} prefetch data-back data-step aria-label="Back to all sessions">
              <Icon name="left" />
            </Link>
          ) : null}
          <b aria-hidden="true">{names[cur] ?? steps.at(-1)}</b>
          <ol aria-label="Steps">
            {names.map((n, i) => (
              <li key={n} data-at={i < cur ? "done" : i === cur ? "now" : undefined} aria-current={i === cur ? "step" : undefined}>
                <span className="sr-only">
                  {n}
                  {i < cur ? ", done" : ""}
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className="f-head">
          {ok ? (
            <span className="f-ok lbl">
              <Icon name="check" />
              {ok}
            </span>
          ) : null}
          {React.createElement(
            h1 ? "h1" : "h2",
            null,
            <span key={at} className="rh">
              {head}
            </span>,
          )}
          {sub ? <p>{sub}</p> : null}
        </div>
        <div className="f-body">{body}</div>
        {bar ? <div className="f-bar">{bar}</div> : null}
      </div>
      <figure className="f-photo">
        <PhotoWall {...wall} />
        {foot ? <div className="f-foot">{foot}</div> : null}
      </figure>
    </div>
  );
}
