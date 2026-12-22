"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { projectHref } from "@/lib/work/project-href";
import type { WorkItem } from "@/components/portfolio/work-tiles";

/* The portfolio index (lib/flags/pfindex.ts, work-list.css): the projects as a table of contents on one 24 / 12 / 6
   column grid, No. 1-7, Project 8-16, Type 17-22, Frames 23-24 on a desktop. A pointer shows one cover at a time on
   columns 18-22 beside the row; a touch opens the cover under its row first, and the second tap opens the project. */

// shortcut: a copy of titleCase in lib/work/work.ts, which pulls every project into the client bundle when imported here.
const title = (s: string) => s.trim().toLowerCase().replace(/(^|[\s(/:-])\S/g, (c) => c.toUpperCase()).replace(/ X /g, " x ");
const PEEK_SIZES = "(min-width: 1024px) 22vw, 100vw";

export function WorkList({ list }: { list: WorkItem[] }) {
  const box = React.useRef<HTMLOListElement>(null);
  const touch = React.useRef(false);
  const [peek, setPeek] = React.useState<{ i: number; top: number } | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);

  const point = (e: React.PointerEvent, i: number) => {
    if (e.pointerType !== "mouse" || !matchMedia("(hover: hover) and (min-width: 1024px)").matches) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const top = r.top + r.height / 2 - (box.current?.getBoundingClientRect().top ?? 0);
    setPeek((p) => (p?.i === i && p.top === top ? p : { i, top }));
  };
  const p = peek ? list[peek.i] : null;

  return (
    <ol className="wix" ref={box} onPointerDown={(e) => (touch.current = e.pointerType !== "mouse")} onPointerLeave={() => setPeek(null)}>
      {list.map((w, i) => {
        const on = open === w.slug;
        return (
          <li key={w.slug} className={on ? "on" : undefined}>
            <Link
              href={projectHref(w.slug)}
              className="wix-r"
              onPointerEnter={(e) => point(e, i)}
              onClick={(e) => {
                // A touch previews first; the second tap on the same row opens it. A key or a screen reader (detail 0) always opens.
                if (e.detail === 0 || !touch.current || on) return;
                e.preventDefault();
                setOpen(w.slug);
              }}
            >
              <span className="lbl wix-no" aria-hidden="true">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="wix-n">{title(w.name)}</span>
              <span className="lbl wix-t">{w.disciplines.join(", ")}</span>
              <span className="lbl wix-f">
                {w.frames}
                {/* The word only where the column has room for it (work-list.css); a reader always hears it. */}
                <span className="wix-fw"> {w.frames === 1 ? "frame" : "frames"}</span>
              </span>
              {on ? (
                <span className="wix-ph">
                  <Image src={w.cover} alt="" fill sizes={PEEK_SIZES} />
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
      {p ? (
        <li className="wix-peek" aria-hidden="true" style={{ top: peek!.top }}>
          <Image key={p.slug} src={p.cover} alt="" fill sizes={PEEK_SIZES} />
        </li>
      ) : null}
    </ol>
  );
}
