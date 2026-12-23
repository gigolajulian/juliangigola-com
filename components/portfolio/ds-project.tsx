"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import { useDs } from "@/lib/flags/ds";
import { useV4pages } from "@/lib/flags/v4pages";
import { noSubscribe } from "@/lib/utils";
import type { SpreadBlock } from "@/lib/work/spreads";

/* The project page's pieces of the design system preview (`?ds`, lib/flags/ds.ts), kept out of the
   server component. With the flag off nothing here reaches the page. */

export type DsFrame = { src: string; width: number; height: number; color?: string; alt: string };

const nn = (n: number) => String(n).padStart(2, "0");
/* Widths as ds.css lays them out: a lone portrait is 92svh tall (capped by the screen width less the gutters, so 100vw: 70vw left an
   iPad portrait at about 0.75 of its width, QA 2026-12-14), and a phone row is one full frame, then a pair. */
const sizes = (kind: SpreadBlock["kind"], f: DsFrame, k: number) =>
  f.width > f.height
    ? "100vw"
    : kind === "pair"
      ? "50vw"
      : kind === "row"
        ? `(max-width: 700px) ${k ? 50 : 100}vw, 34vw`
        : `(max-width: 700px) 100vw, min(100vw, ${Math.ceil((92 * f.width) / f.height)}vh)`;

/** The frames after the hero as edited spreads (pair, row of three, full), and the phone's counter bar.
    A page without spreads (Diesel, Weddings, the galleries) passes no blocks and gets the bar alone. */
export function DsSpreads({
  frames,
  blocks,
  notes = [],
  ask,
  book,
}: {
  frames: DsFrame[];
  blocks: SpreadBlock[];
  /** A case study's text (lib/work/case-studies.ts), each set after that many blocks. */
  notes?: { after: number; node: React.ReactNode }[];
  ask: string;
  book?: { href: string; label: string };
}) {
  const on = useDs();
  const opens = useV4pages("view"); // a hook: the server render has no flag, and hydration does not patch attributes
  const here = React.useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  ); // the bar's portal needs <body>: after hydration only
  const [at, setAt] = React.useState(1);
  const [end, setEnd] = React.useState(false);
  const n = frames.length;

  // the bar counts the frame that holds the middle of the screen
  React.useEffect(() => {
    if (!on) return;
    const shown = blocks.length ? ".ds-fr" : ":is(.pj-lead, .pj-flow) .pj-r";
    const figs = [...document.querySelectorAll(`#p-project :is(.pj-big, ${shown})`)];
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setAt(figs.indexOf(e.target) + 1)), {
      rootMargin: "-50% 0px -50% 0px",
    });
    figs.forEach((f) => io.observe(f));
    // past the last frame (the Next band on screen, or the closing ask where there is no Next: Weddings) the bar steps out
    const next = document.querySelector("#p-project .pj-next") ?? document.querySelector("#p-project .pj-ask");
    const done = new IntersectionObserver(([e]) => setEnd(e.isIntersecting), { rootMargin: "100000px 0px 0px" }); // above the screen counts too: a jump to the foot passes the ask unseen
    if (next) done.observe(next);
    return () => {
      io.disconnect();
      done.disconnect();
    };
  }, [on, blocks.length]);

  if (!on) return null;
  const said = (i: number) => notes.filter((s) => s.after === i).map((s) => s.node);
  return (
    <>
      {blocks.length ? (
        <div className="ds-sp">
          {said(0)}
          {blocks.map((b, bi) => (
            <React.Fragment key={b.frames[0]}>
              <div
                className={`ds-b ds-${b.kind}`}
                style={{ "--ar": (frames[b.frames[0]].width / frames[b.frames[0]].height).toFixed(4) } as React.CSSProperties}
              >
                <div className="ds-b-r">
                  {b.frames.map((i, k) => {
                    const f = frames[i];
                    return (
                      <figure
                        key={f.src}
                        className={f.width > f.height ? "ds-fr w" : "ds-fr"}
                        style={{ "--ar": (f.width / f.height).toFixed(4) } as React.CSSProperties}
                        {...(opens ? { tabIndex: 0, role: "button", "aria-label": `Open frame ${i + 1} of ${n}: ${f.alt}` } : {})}
                      >
                        <Image
                          src={f.src}
                          alt={f.alt}
                          fill
                          sizes={sizes(b.kind, f, k)}
                          style={{ objectFit: "cover", background: f.color }}
                        />
                      </figure>
                    );
                  })}
                </div>
                <p className="ds-cap lbl mute">{b.frames.map((i) => nn(i + 1)).join(" · ")}</p>
              </div>
              {said(bi + 1)}
            </React.Fragment>
          ))}
        </div>
      ) : null}
      {/* On <body>: the page's wrapper holds fixed boxes to the page, and the bar belongs to the screen. */}
      {here &&
        createPortal(
          <div className="v3 contents">
            <div
              className="ds-bar"
              role="region"
              aria-label="Frame count and inquire"
              data-end={end ? "" : undefined}
              inert={end}
              data-book={book ? "" : undefined}
            >
              <span className="lbl mute">
                <b>{nn(at)}</b> / {nn(n)}
              </span>
              {book ? (
                <Link className="btn fill" href={book.href}>
                  {book.label}
                </Link>
              ) : null}
              <Link className={book ? "btn" : "btn fill"} href={ask}>
                Inquire
              </Link>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** The credits fold: the rows that always show, the rest behind "+ N more", which opens in place. */
export function DsCredits({ shown, folded, last }: { shown: React.ReactNode; folded: React.ReactNode[]; last: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  /* The fold's height in px, measured on the press: a height in px animates in every browser (iPhone Safari jumped
     with `interpolate-size`, and again with a 0fr to 1fr row). Open and settled it is `auto`, so a rotation or a
     wrapped line is never clipped. */
  const [h, setH] = React.useState<number | "auto">(0);
  const fold = React.useRef<HTMLDivElement>(null);
  const toggle = () => {
    const px = (fold.current?.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0;
    const later = (f: () => void) => requestAnimationFrame(() => requestAnimationFrame(f));
    if (open) {
      setH(px); // from its px height, then down
      later(() => setH(0));
    } else {
      /* The rows are let in first (class, inert) and the height follows two frames on, after a style read:
         iPhone Safari had no start value to move from when both changed in one frame, and jumped. */
      later(() => {
        void fold.current?.offsetHeight;
        setH(px);
      });
    }
    setOpen(!open);
  };
  return (
    /* One grid, its lists laid into it (`display: contents`), so what is under the credits is never pushed in one frame. */
    <div className={open ? "ds-cr op" : "ds-cr"}>
      <dl>{shown}</dl>
      {folded.length ? (
        <>
          <div
            className="ds-cr-f"
            ref={fold}
            inert={!open}
            style={{ height: h }}
            onTransitionEnd={(e) => e.propertyName === "height" && open && setH("auto")}
          >
            <dl>{folded}</dl>
          </div>
          <dl>
            <dt />
            <dd>
              <button type="button" className="ds-more" aria-expanded={open} onClick={toggle}>
                {open ? "Show less" : `+ ${folded.length} more`}
              </button>
            </dd>
          </dl>
        </>
      ) : null}
      {last ? <dl>{last}</dl> : null}
    </div>
  );
}
