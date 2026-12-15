"use client";

import * as React from "react";
import Image from "next/image";
import { cn, pad } from "@/lib/utils";
import type { SiteContent } from "@/lib/content";
import type { AdminProject, Overrides } from "@/components/admin/editor/props";
import type { View } from "@/components/admin/editor/tabs";
import { srcOf } from "@/components/admin/use-sequence";

/* ── the preview ──────────────────────────────────────────────────
 * The draft, drawn with the site's own type and colour.
 *
 * Deliberately not an iframe of the live site: that shows the last build, so
 * it would answer a question nobody is asking. Everything here is rendered
 * from the draft in memory, which means the panel changes as you type and
 * shows exactly what pressing Publish would put on the site.
 *
 * It is a rendering of the content, not a pixel copy of the page. A faithful
 * clone would mean either importing the real sections — which drag in the
 * whole archive and a scroll-linked masthead that has no business running in
 * a side panel — or maintaining a second copy of the homepage that silently
 * drifts from the first. What the draft actually controls is order, wording
 * and what is shown at all, and that is what this shows, at the real scale
 * and in the real face.
 * ─────────────────────────────────────────────────────────────── */

type Tile = { key: string; src: string; color: string; tag: string; name?: string };

export function AdminPreview({
  draft,
  projects,
  hidden,
  view,
  opened = null,
  discipline = null,
  frames = {},
  unlisted = new Set(),
}: {
  draft: SiteContent;
  projects: AdminProject[];
  hidden: Set<string>;
  /** What the editor has open: the preview shows the related thing. Absent, the whole homepage. */
  view?: View;
  /** The expanded project in the Projects view. */
  opened?: string | null;
  /** The open discipline in the Disciplines view. */
  discipline?: { slug: string; name: string } | null;
  /** The draft's frame sequences by slug, over each project's own frames. */
  frames?: Overrides["frames"];
  unlisted?: Set<string>;
}) {
  const bySlug = React.useMemo(() => new Map(projects.map((p) => [p.slug, p])), [projects]);

  const featured = draft.featured.map((slug) => bySlug.get(slug)).filter((p): p is AdminProject => Boolean(p));

  // Named rather than silently dropped: a typo in a slug is invisible in a
  // preview that just renders fewer cards than expected.
  const missing = draft.featured.filter((slug) => slug.trim() !== "" && !bySlug.has(slug));
  const withheld = draft.featured.filter((slug) => hidden.has(slug));

  const project = view === "projects" && opened ? bySlug.get(opened) : undefined;
  const cards = (list: AdminProject[]): Tile[] =>
    list.map((p, i) => ({ key: p.slug, src: p.cover.src, color: p.cover.color, tag: pad(i + 1), name: p.name }));

  const sessions = (
    <Block label={`Sessions: ${draft.sessions.length}`}>
      {draft.sessions.length ? (
        <ul className="flex flex-col">
          {draft.sessions.map((s) => (
            <li key={s.slug} className="flex items-baseline justify-between gap-4 border-b border-border py-2 last:border-0">
              <span className="font-display text-lg uppercase tracking-[0]">{s.name}</span>
              <span className="label shrink-0 text-muted-foreground">{s.from === null ? "On request" : `From $${s.from}`}</span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No session types.</Empty>
      )}
    </Block>
  );

  const testimonials = (
    <Block label={`Testimonials: ${draft.testimonials.length}`}>
      {draft.testimonials.length ? (
        <ul className="flex flex-col gap-4">
          {draft.testimonials.map((t, i) => (
            <li key={i}>
              <p className="text-sm leading-relaxed">&ldquo;{t.quote}&rdquo;</p>
              <p className="label mt-2 text-muted-foreground">
                {t.name}
                {t.role ? `, ${t.role}` : ""}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>None. The section is left out entirely.</Empty>
      )}
    </Block>
  );

  const contact = (
    <Block label="Contact">
      <p className="text-sm text-muted-foreground">
        {draft.responseTime ? `Replies ${draft.responseTime}.` : "No response time set."}{" "}
        {draft.bookingUrl ? "Booking link shown." : "No booking link, so those buttons stay off."}
      </p>
    </Block>
  );

  let body: React.ReactNode;
  if (project) {
    // The draft's sequence, else the project's own; a passage has no path and is not a photograph.
    const colors = new Map(project.frames.map((f) => [f.src, f.color]));
    const srcs = (frames[project.slug] ?? project.images).map(srcOf).filter(Boolean);
    const state = [hidden.has(project.slug) && "hidden", unlisted.has(project.slug) && "unlisted"].filter(Boolean);
    body = (
      <Block label={`Project: ${project.name}`}>
        <p className="label mb-3 text-muted-foreground">
          {[project.category, `${srcs.length} ${srcs.length === 1 ? "frame" : "frames"}`, ...state].join(" · ")}
        </p>
        {/* The first frame is the cover. */}
        <Tiles
          tiles={srcs.map((src, i) => ({
            key: `${i}-${src}`,
            src,
            color: colors.get(src) ?? project.cover.color,
            tag: i === 0 ? "Cover" : pad(i + 1),
          }))}
          empty="No frames."
        />
      </Block>
    );
  } else if (view === "disciplines" && discipline) {
    const shown = projects.filter((p) => p.categorySlug === discipline.slug && !hidden.has(p.slug));
    body = (
      <Block label={`${discipline.name}: ${shown.length}`}>
        <Tiles tiles={cards(shown)} empty="Nothing in it." />
      </Block>
    );
  } else if (view === "sessions") body = sessions;
  else if (view === "testimonials") body = testimonials;
  else if (view === "contact") body = contact;
  else {
    const shown = featured.filter((p) => !hidden.has(p.slug));
    body = (
      <>
        {missing.length > 0 ? <Warning>No project called {missing.map((s) => `"${s}"`).join(", ")}. It will be skipped.</Warning> : null}

        {withheld.length > 0 ? (
          <Warning>
            {withheld.map((s) => `"${s}"`).join(", ")} {withheld.length === 1 ? "is" : "are"} in Selected work but hidden, so{" "}
            {withheld.length === 1 ? "it" : "they"} will not appear.
          </Warning>
        ) : null}

        <Block label={`Selected work: ${shown.length}`}>
          {/* Three across, as the homepage lays it out. */}
          <Tiles tiles={cards(shown)} empty="Nothing featured." />
        </Block>
        {sessions}
        {testimonials}
        {contact}
      </>
    );
  }

  return (
    <div className="border border-border">
      <p className="label border-b border-border px-4 py-3 text-muted-foreground">Preview: the draft, not the live site</p>
      <div className="flex flex-col gap-10 p-4">{body}</div>
    </div>
  );
}

/** Thumbs three across at 4:5, each tagged and, when it has a name, captioned. */
function Tiles({ tiles, empty }: { tiles: Tile[]; empty: string }) {
  if (!tiles.length) return <Empty>{empty}</Empty>;
  return (
    <ul data-preview-grid className="grid grid-cols-3 gap-1">
      {tiles.map((t) => (
        <li key={t.key} className="relative">
          <Thumb src={t.src} color={t.color} className="aspect-[4/5] w-full" />
          <span className="label absolute left-2 top-2 tabular-nums text-foreground drop-shadow">{t.tag}</span>
          {t.name ? <p className="label mt-1 truncate text-muted-foreground">{t.name}</p> : null}
        </li>
      ))}
    </ul>
  );
}

function Thumb({ src, color, className }: { src: string; color: string; className?: string }) {
  return (
    <span className={cn("relative block shrink-0 overflow-hidden", className)} style={{ backgroundColor: color }}>
      <Image src={src} alt="" fill sizes="200px" className="object-cover" />
    </span>
  );
}

function Block({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section>
      <p className="label border-b border-border pb-2 text-muted-foreground">{label}</p>
      <div className="mt-3">{children}</div>
    </section>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;

const Warning = ({ children }: { children: React.ReactNode }) => (
  <p className="label border border-destructive px-3 py-2 text-destructive">{children}</p>
);
