import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { BackLink } from "@/components/site/back-link";
import { fillTail } from "@/components/portfolio/product-stills";
import { titleCase } from "@/lib/work/work";
import type { Still } from "@/lib/work/product-stills";
import type { Project } from "@/lib/work/work-types";

/* /portfolio/automotive on the product-stills bento (components/portfolio/product-stills.tsx, styles in
   app/styles/product-stills.css): a title panel with three lead frames, then one card holding the rest.
   Sizes are set by file: a 2x2 cover, two more 2x2s, two tall 1x2s, one wide 2x1 and the rest single. */

const HERO = ["01", "16", "17"];
const SIZE: Record<string, Still["size"]> = { "08": "b", "12": "b", "05": "t", "14": "t", "19": "w" };
const num = (src: string) => src.match(/(\d+)\.jpg$/)?.[1] ?? "";

export function Automotive({ project, next }: { project: Project; next?: { href: string; name: string } }) {
  const by = new Map(project.images.map((f) => [num(f.src), f]));
  const hero = HERO.map((n) => by.get(n)).filter((f): f is NonNullable<typeof f> => !!f);
  const heroSrc = new Set(hero.map((f) => f.src));
  const rest = project.images.filter((f) => !heroSrc.has(f.src));
  const frames: Still[] = rest.map((f) => ({ src: f.src, crop: "50% 50%", size: SIZE[num(f.src)] ?? "" }));
  const wide = fillTail(frames, 6);
  const wideM = fillTail(frames, 3, true);
  const ask = `/contact/form?${new URLSearchParams({ type: "campaign", ref: "Automotive" })}`;
  const nextName = next ? titleCase(next.name.replace(/^Next: /, "")) : null;

  const pic = (f: (typeof project.images)[number], sizes: string, priority = false) => (
    <Image src={f.src} alt={f.alt} fill sizes={sizes} priority={priority} style={{ objectFit: "cover", objectPosition: "50% 50%", background: f.color }} />
  );

  return (
    <div className="v3 contents">
      <section className="v3page ps" id="p-project">
        <div className="ps-hero">
          <header className="ps-top">
            <BackLink className="lbl mute pj-back" />
            <h1 className="pg-t ps-fit">Automotive</h1>
            <p className="ps-intro mute">Cars photographed for brands, builders and owners: details, motion and the cars in their setting.</p>
            <div className="ps-mt">
              <p className="lbl mute">{project.images.length} frames</p>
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
          {hero[0] ? <figure className="ps-lead">{pic(hero[0], "(max-width: 899px) 100vw, 28vw", true)}</figure> : null}
          <div className="ps-pair">
            {hero.slice(1, 3).map((f) => (
              <figure key={f.src}>{pic(f, "(max-width: 899px) 50vw, 20vw", true)}</figure>
            ))}
          </div>
        </div>

        <div className="ps-wall">
          <section className="ps-grp ps-all" aria-label="Automotive">
            <div className="ps-bento">
              {rest.map((f, i) => {
                const s = frames[i];
                const cls = ["ps-t", i === 0 ? "b cv" : s.size, i > 0 && wide.has(i) ? "wd" : "", i > 0 && wideM.has(i) ? "wm" : ""].filter(Boolean).join(" ");
                return (
                  <figure key={f.src} className={cls}>
                    {pic(f, i === 0 ? "(max-width: 899px) 66vw, 30vw" : "(max-width: 899px) 33vw, 14vw")}
                  </figure>
                );
              })}
            </div>
          </section>
        </div>

        <div className="pj-ask">
          <div>
            <h2>Have a car to shoot?</h2>
            <p className="mute">Tell me about the car and where the photos will run. I’ll reply with a plan and a quote.</p>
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
