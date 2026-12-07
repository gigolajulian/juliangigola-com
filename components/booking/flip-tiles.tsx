"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/site/icon";
import type { Frame } from "@/lib/work/work-types";

export type FlipTile = { name: string; note: string; href: string; frames: Frame[] };

/* San Jose, What I shoot: each tile turns to the next frame of its own discipline every 2s, 330ms
   apart, with the home cover's 1.2s crossfade (.a-cover .slides, v3.css). A tile holds still under
   the pointer or focus and off screen; reduced motion keeps the first frame. A frame mounts only
   when it is next, so a tile loads one photo ahead. */
const EVERY = 2000;
const STAGGER = 330;

export function FlipTiles({ tiles }: { tiles: FlipTile[] }) {
  // [frame on, frames mounted, frame before]: once mounted a frame stays, so the turn from the last back to the first still fades.
  const [at, setAt] = React.useState(() => tiles.map(() => [0, 2, -1]));
  const held = React.useRef(new Set<number>());
  const seen = React.useRef(new Set<number>());
  const refs = React.useRef<(HTMLAnchorElement | null)[]>([]);

  React.useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => seen.current[e.isIntersecting ? "add" : "delete"](+(e.target as HTMLElement).dataset.k!)),
      { threshold: 0.25 },
    );
    refs.current.forEach((el) => el && io.observe(el));
    const timers: ReturnType<typeof setTimeout>[] = [];
    tiles.forEach((t, k) =>
      timers.push(
        setTimeout(
          () =>
            timers.push(
              setInterval(() => {
                if (held.current.has(k) || !seen.current.has(k) || document.hidden) return;
                setAt((a) => a.map((v, j) => (j === k ? [(v[0] + 1) % t.frames.length, Math.max(v[1], v[0] + 3), v[0]] : v)));
              }, EVERY),
            ),
          k * STAGGER,
        ),
      ),
    );
    return () => (io.disconnect(), timers.forEach((t) => (clearTimeout(t), clearInterval(t))));
  }, [tiles]);

  const hold = (k: number, on: boolean) => held.current[on ? "add" : "delete"](k);
  return (
    <div className="sj-shoots">
      {tiles.map((t, k) => (
        <Link
          key={t.name}
          className="sj-shoot"
          href={t.href}
          data-k={k}
          ref={(el) => void (refs.current[k] = el)}
          onPointerEnter={() => hold(k, true)}
          onPointerLeave={() => hold(k, false)}
          onFocus={() => hold(k, true)}
          onBlur={() => hold(k, false)}
        >
          <div className="ph">
            {t.frames.slice(0, at[k][1]).map((f, j) => (
              <Image
                key={f.src}
                className={j === at[k][0] ? "on" : j === at[k][2] ? "was" : undefined}
                src={f.src}
                alt={j === 0 ? f.alt || `${t.name} by Julian Gigola` : ""}
                fill
                sizes="(max-width: 860px) 50vw, 32vw"
                style={{ objectFit: "cover", background: f.color }}
              />
            ))}
          </div>
          <div className="row">
            <h3>{t.name}</h3>
            <span className="arrow" aria-hidden>
              <Icon name="right" />
            </span>
          </div>
          <span className="lbl mute">{t.note}</span>
        </Link>
      ))}
    </div>
  );
}
