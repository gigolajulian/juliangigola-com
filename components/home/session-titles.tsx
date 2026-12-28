"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/site/icon";
import { matches } from "@/lib/device";
import { TITLE_ROWS } from "@/lib/home/data";

/* The Sessions list as titles: what books online, then what starts with a call. Each title is a real link to its page,
   so it is found without the row of links that was under the list; a plain click opens the booking in place. */
export function SessionTitles({
  sel,
  setSel,
  pick,
  warm,
  rows,
  next,
}: {
  sel: number;
  setSel: (i: number) => void;
  pick: (i: number) => void;
  /** Fetches the booking flow, so the click never waits on it. */
  warm: () => void;
  rows: React.RefObject<(HTMLElement | null)[]>;
  next: string | null;
}) {
  const wait = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(wait.current), []);
  const group = (call: boolean) =>
    TITLE_ROWS.map((r, i) =>
      !!r.call === call ? (
        <li key={r.slug}>
          <a
            href={r.href}
            className={i === sel ? "lit" : undefined}
            ref={(el) => void (rows.current[i] = el)}
            // a pointer only passing over a title on its way to another does not change the photo
            onPointerEnter={() => {
              warm();
              if (matches("fine")) wait.current = setTimeout(() => setSel(i), 70);
            }}
            onPointerLeave={() => clearTimeout(wait.current)}
            onFocus={(e) => (warm(), e.currentTarget.matches(":focus-visible") && setSel(i))}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              clearTimeout(wait.current);
              pick(i);
            }}
          >
            <b>{r.name}</b>
            {r.call ? null : <span>{r.price}</span>}
            <i className="mt-go" aria-hidden>
              <Icon name="right" />
            </i>
          </a>
        </li>
      ) : null,
    );
  return (
    <>
      <h2 className="mt-tl">Book a session</h2>
      <ul className="mt-ti">{group(false)}</ul>
      <h2 className="mt-tl">Schedule a free call</h2>
      <ul className="mt-ti">{group(true)}</ul>
      <p className="mt-tf">
        <span>{next ? `Next open ${next}` : null}</span>
        <Link className="btn" href="/book">
          All sessions <Icon name="right" />
        </Link>
      </p>
    </>
  );
}

/** One photo a title, stacked. The new one fades in on top; the one under it stays whole until then (mtscroll.css). */
export function SessionFaces({ slug, extra }: { slug: string; extra?: { slug: string; src: string; at?: string } }) {
  const faces = [...TITLE_ROWS.map((r) => ({ slug: r.slug as string, src: r.src, at: r.at })), ...(extra ? [extra] : [])];
  return (
    <figure className="mt-photo mt-faces">
      {faces.map((f) => (
        <span key={f.slug} className={f.slug === slug ? "on" : undefined} style={{ "--at": f.at } as React.CSSProperties}>
          <Image src={f.src} alt="" fill sizes="(max-width: 1023px) 100vw, 44vw" />
        </span>
      ))}
    </figure>
  );
}
