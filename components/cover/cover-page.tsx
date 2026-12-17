"use client";

import * as React from "react";
import Link from "next/link";
import { BackLink } from "@/components/site/back-link";
import { CoverArtGallery } from "@/components/cover/cover-art-gallery";
import type { CoverRelease } from "@/lib/work/cover-art-types";
import { coverPageOrder } from "@/lib/work/cover-page-layout";

/* Cover art in the site's system (inner pages plan, c1): the page title with the count under it,
   the home's sleeves as the grid, the project pages' ask. */
const ASK = `/contact/form?${new URLSearchParams({ type: "coverart", ref: "Cover art" })}`;

export function CoverPage({ releases, onwards }: { releases: CoverRelease[]; onwards?: { href: string; name: string } }) {
  return (
    <div className="v3 contents">
      <article className="cv4p">
        <header className="cv4h">
          <div>
            <BackLink className="lbl mute pj-back" />
            <h1 className="pg-t">Cover art</h1>
            <p className="lbl mute">{releases.length} releases · design and art direction</p>
          </div>
          <Link className="btn fill" href={ASK}>
            Inquire about a cover
          </Link>
        </header>
        <CoverArtGallery releases={coverPageOrder(releases)} />
        {/* The guide keeps its own page, price and questions; this band is the way there (Julian's flow, 2026-12-06). */}
        <Link className="cv4g" href="/music-photography/cover-art">
          <span>
            <span className="lbl mute">Need a cover for your release?</span>
            <b>How I work and what it costs</b>
          </span>
          <span className="btn" aria-hidden>
            Price and process
          </span>
        </Link>
        <div className="cv4a">
          {/* The same ask as a project page (components/portfolio/project.tsx), tagged so the form opens on Cover art. */}
          <div className="pj-ask">
            <div>
              <h2>Want something like this?</h2>
              <p className="mute">Tell me what you have in mind and I’ll reply with an approach and a quote.</p>
            </div>
            <div className="cv4b">
              <Link className="btn fill" href={ASK}>
                Inquire
              </Link>
              {onwards ? (
                <Link className="btn" href={onwards.href} aria-label={`Up next: ${onwards.name}`}>
                  Up next
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}
