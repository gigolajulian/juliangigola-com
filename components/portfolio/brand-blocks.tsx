import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { ClientGrid } from "@/components/about/client-marks";
import { BackLink } from "@/components/site/back-link";
import { CLIENT_MARKS } from "@/lib/work/clients-data";
import { BRAND_INQUIRY_HREF, BRAND_INTRO, brandBlocks, brandCounts, frameOrder, type MarkPart } from "@/lib/work/brand-blocks";
import { projectHref } from "@/lib/work/project-href";
import { titleCase } from "@/lib/work/work";
import { Icon } from "@/components/site/icon";

/* /brand-campaigns: one block per brand, its mark and name over three frames at their own proportions
   (mock: "Brand Campaigns", variant C). Styles: app/styles/brand-blocks.css. */

const mask = (src: string) => `url(${src}) center/contain no-repeat`;

/** One piece of a mark. A client mark is drawn the way the home's client row draws it: `currentColor` through the file. */
function Part({ p, name }: { p: MarkPart; name: string }) {
  if (p === "rule") return <u className="bb-rule" />;
  if (p === "x") return <i className="bb-x">×</i>;
  if ("text" in p) return <b className="bb-wm">{p.text}</b>;
  if ("client" in p) {
    const m = CLIENT_MARKS[p.client];
    if (!m) return <b className="bb-wm">{name}</b>;
    const cap = p.cap ? ({ "--h": `${p.cap.h}px`, maxWidth: p.cap.w } as React.CSSProperties) : undefined;
    return m.kind === "svg" ? (
      <svg
        className="bb-mk"
        viewBox={m.viewBox}
        style={{ ...cap, aspectRatio: m.viewBox.split(" ").slice(2).join("/") }}
        fill="currentColor"
        dangerouslySetInnerHTML={{ __html: m.body }}
      />
    ) : (
      <span className="bb-mk" style={{ ...cap, aspectRatio: `${m.width}/${m.height}`, WebkitMask: mask(m.src), mask: mask(m.src) }} />
    );
  }
  const size = p.height ? ({ "--h": `${p.height}px` } as React.CSSProperties) : undefined;
  return p.colour ? (
    <Image className="bb-mk" src={p.src} alt="" width={p.w} height={p.h} unoptimized style={size} />
  ) : (
    <span className="bb-mk" style={{ ...size, aspectRatio: `${p.w}/${p.h}`, WebkitMask: mask(p.src), mask: mask(p.src) }} />
  );
}

export function BrandBlocks({ next }: { next?: { href: string; name: string } }) {
  const blocks = brandBlocks();
  const { campaigns, spec } = brandCounts(blocks);
  const nextName = next ? titleCase(next.name.replace(/^Next: /, "")) : null;

  return (
    <div className="v3 contents">
      <section className="v3page bb" data-ask={BRAND_INQUIRY_HREF}>
        <header className="bb-top">
          <div>
            <BackLink className="lbl mute pj-back" />
            {/* The search phrase rides in the H1 as its eyebrow; the big words stay the page's name. */}
            <h1 className="bb-h1">
              <span className="lbl mute">Brand campaign photographer and director</span>
              <span className="pg-t">Brand Campaigns</span>
            </h1>
            <p className="lbl mute">
              {campaigns} campaigns{spec ? `, ${spec} spec` : null} · California based, travel worldwide
            </p>
          </div>
          <div className="bb-ask">
            <Link className="btn fill" href={BRAND_INQUIRY_HREF}>
              Inquire about a campaign
            </Link>
            <Link className="lbl mute" href="/brand-photography">
              How I run a campaign <Icon name="right" />
            </Link>
          </div>
        </header>
        <p className="bb-intro">
          <b>{BRAND_INTRO[0]}</b> {BRAND_INTRO[1]}
        </p>

        <div className="bb-list">
          {blocks.map((b, i) => (
            <section key={b.slug} className="bb-blk" aria-label={b.label}>
              <div className="bb-bh">
                <span className="bb-bm" aria-hidden>
                  {b.mark ? b.mark.map((p, k) => <Part key={k} p={p} name={b.label} />) : <b className="bb-wm">{b.label}</b>}
                </span>
                {b.mark ? <span className="bb-bn">{b.label}</span> : null}
                {b.spec ? <em className="bb-hs">spec</em> : null}
                <span className="bb-role">{b.line}</span>
                <Link className="bb-bv" href={projectHref(b.slug)} aria-label={`View project: ${b.label}`}>
                  View project{" "}
                  <i aria-hidden>
                    <Icon name="right" />
                  </i>
                </Link>
              </div>
              <div className="bb-bg">
                {frameOrder(i).map((n) => {
                  const fr = b.shots[n];
                  return (
                    <figure
                      key={fr.src}
                      className={n === 0 ? "bb-lead" : undefined}
                      style={{ "--ar": (fr.width / fr.height).toFixed(4) } as React.CSSProperties}
                    >
                      <Image
                        src={fr.src}
                        alt={fr.alt || b.project.name}
                        fill
                        sizes={n === 0 ? "(max-width: 700px) 100vw, 34vw" : "(max-width: 700px) 50vw, 34vw"}
                        priority={i === 0}
                        style={{ objectFit: "cover", background: fr.color }}
                      />
                    </figure>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        <ClientGrid />

        {next ? (
          <Link className="bb-next" href={next.href}>
            <span>
              <small className="lbl mute">Next discipline</small>
              <strong>{nextName}</strong>
            </span>
            <span className="bb-nbtn" aria-hidden>
              Next <Icon name="right" />
            </span>
          </Link>
        ) : null}
      </section>
    </div>
  );
}
