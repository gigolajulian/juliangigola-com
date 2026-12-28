import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { BackLink } from "@/components/site/back-link";
import { titleCase } from "@/lib/work/work";
import { STILL_GROUPS, STILL_HERO, type Still } from "@/lib/work/product-stills";
import type { Project } from "@/lib/work/work-types";

/* /portfolio/product-stills: the product work in four groups (mock: "JG product page mock").
   A group's first frame is its 2x2 cover. When the last row of a group would be short, the
   tail of single squares is widened to fill it: once for the desktop columns, once for the phone's three. */

const AREA = { "": 1, w: 2, t: 2, b: 4 } as const;

/* On a phone a 2x2 frame after the cover is the full 3-column width (still square), so no one-cell strip is left beside it. */
const fillTail = (frames: Still[], cols: number, phone = false): Set<number> => {
  const cells = 4 + frames.slice(1).reduce((a, s) => a + (phone && s.size === "b" ? 9 : AREA[s.size]), 0);
  let left = Math.ceil(cells / cols) * cols - cells;
  const out = new Set<number>();
  for (let i = frames.length - 1; i > 0 && left > 0; i--) {
    if (!frames[i].size) {
      out.add(i);
      left--;
    }
  }
  return out;
};

const KIND = "campaign";

export function ProductStills({ project, next }: { project: Project; next?: { href: string; name: string } }) {
  const byBase = new Map(project.images.map((f) => [f.src, f]));
  const frame = (s: Still | string) => byBase.get(typeof s === "string" ? s : s.src);
  const crop = new Map(STILL_GROUPS.flatMap((g) => g.frames.map((s) => [s.src, s.crop] as const)));
  const total = STILL_GROUPS.reduce((n, g) => n + g.frames.length, 0);
  const ask = `/contact/form?${new URLSearchParams({ type: KIND, ref: "Product stills" })}`;
  const nextName = next ? titleCase(next.name.replace(/^Next: /, "")) : null;
  const hero = STILL_HERO.map((s) => frame(s)).filter((f): f is NonNullable<typeof f> => !!f);

  const pic = (src: string, sizes: string, priority = false) => {
    const f = frame(src);
    if (!f) return null;
    return (
      <Image
        src={f.src}
        alt={f.alt}
        fill
        sizes={sizes}
        priority={priority}
        style={{ objectFit: "cover", objectPosition: crop.get(f.src) ?? "50% 50%", background: f.color }}
      />
    );
  };

  return (
    <div className="v3 contents">
      <section className="v3page ps" id="p-project" data-ask={ask}>
        <div className="ps-hero">
          <header className="ps-top">
            <BackLink className="lbl mute pj-back" />
            <h1 className="pg-t">Product stills</h1>
            <p className="ps-intro mute">Campaign and catalog stills for Oakley, WIRED, Kala x Sharks, Goodcult and independent labels.</p>
            <div className="ps-mt">
              <p className="lbl mute">{total} frames</p>
              <div className="ps-acts">
                <Link className="btn fill" href={ask}>
                  Inquire
                </Link>
                {next ? (
                  <Link className="btn" href={next.href}>
                    Next · {nextName}
                  </Link>
                ) : null}
              </div>
            </div>
          </header>
          {hero[0] ? <figure className="ps-lead">{pic(hero[0].src, "(max-width: 899px) 100vw, 28vw", true)}</figure> : null}
          <div className="ps-pair">
            {hero.slice(1, 3).map((f) => (
              <figure key={f.src}>{pic(f.src, "(max-width: 899px) 50vw, 20vw", true)}</figure>
            ))}
          </div>
        </div>

        <div className="ps-wall">
          {STILL_GROUPS.map((g, gi) => {
            const wide = fillTail(g.frames, gi % 2 ? 4 : 3);
            const wideM = fillTail(g.frames, 3, true);
            return (
              <section key={g.name} className={`ps-grp ps-g${gi}`} aria-label={g.name}>
                <div className="ps-gh">
                  <h2>{g.name}</h2>
                  <span className="lbl mute">
                    {g.meta} · {g.frames.length} frames
                  </span>
                </div>
                <div className="ps-bento">
                  {g.frames.map((s, i) => {
                    const cls = ["ps-t", i === 0 ? "b cv" : s.size, i > 0 && wide.has(i) ? "wd" : "", i > 0 && wideM.has(i) ? "wm" : ""]
                      .filter(Boolean)
                      .join(" ");
                    return (
                      <figure key={s.src} className={cls}>
                        {pic(s.src, i === 0 ? "(max-width: 899px) 66vw, 30vw" : "(max-width: 899px) 33vw, 14vw")}
                      </figure>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>

        <div className="pj-ask">
          <div>
            <h2>Have a product to shoot?</h2>
            <p className="mute">Send me the product and where the photos will run. I’ll reply with a plan and a quote.</p>
          </div>
          <div className="pj-ask-b">
            <Link className="btn fill" href={ask}>
              Inquire
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
