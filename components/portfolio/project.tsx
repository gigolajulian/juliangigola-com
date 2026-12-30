import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Mark } from "@/components/site/duo";
import { BtsCredit, BtsPageGrid } from "@/components/bts/bts";
import { BackLink } from "@/components/site/back-link";
import { billing, getProject, titleCase } from "@/lib/work/work";
import { markFor } from "@/lib/work/press";
import { sheetRows } from "@/lib/work/sheet";
import { DS_DEFAULT } from "@/lib/flags/ds";
import { ProjectViewer } from "@/components/portfolio/project-viewer";
import { DsCredits, DsSpreads } from "@/components/portfolio/ds-project";
import { CreditsHover } from "@/components/portfolio/credits-hover";
import { SESSIONS } from "@/lib/booking/catalog";
import { CASE_NOTES } from "@/lib/work/case-notes";
import { CASE_STUDIES, nextCase } from "@/lib/work/case-studies";
import { LightPlan } from "@/components/portfolio/light-plan";
import { BRANDS, withSpec } from "@/lib/work/brand-blocks";
import { creditsFold } from "@/lib/work/credits-fold";
import { spreadFor } from "@/lib/work/spreads";
import { openOn, titleEm } from "@/lib/work/openers";
import { PJ_OPEN } from "@/lib/flags/pjopen";
import { keepNames } from "@/lib/keep-names";
import { rack } from "@/lib/motion/rack";
import { Rack } from "@/components/portfolio/rack";
import type { Frame, Project } from "@/lib/work/work-types";
import { Icon } from "@/components/site/icon";

/* JG V3 project page (leftovers sheet, card B; Julian: vertical, with the
   client's logo where there is one). The head: back link, the set's name in
   title case, the logo on the right; then the opening frame wide, the rest
   in three uneven columns, the credits as rows, and the next project. */

const OPEN_NOW = `document.querySelectorAll(".v3 .pj-r").forEach(function(f){var r=f.getBoundingClientRect();if(r.top<innerHeight&&r.bottom>0){f.dataset.open="";f.dataset.inView="true"}})`;
/* The opening on a cold load, before the first paint (lib/motion/rack.ts). */
const RACK_NOW = keepNames(`(${rack})(document.querySelector("#p-project .pj-rack"),true)`);
/* The bar is white on an opener from the first paint; rack.tsx keeps it after that. */
const OVER_NOW = `if(scrollY<24)document.documentElement.setAttribute("data-ds-over","");`;
/* An opener covers a box taller than its own shape on a phone and an upright iPad, so it is drawn wider than the screen. */
const OPENER_SIZES = "(max-width: 700px) max(100vw, 93vh), max(100vw, min(150vh, 150vw))";
const wide = (f: Frame) => f.width > f.height;

/* A client or brand is credited by its name, never "@wired" (Julian,
   2026-10-27); people keep their @handle. Still links to the Instagram. */
const ORG = /^(client|brand)$/i;
type Credit = Project["credits"][number];
/* The handle: the Instagram field, else one typed into the name
   ("@anisajadee", "Ryan Ohaya (@carti.kun)"), else Julian's own. */
const handleOf = (c: Credit) =>
  c.instagram ?? c.name.match(/@([\w.]+)/)?.[1] ?? (/^julian gigola$/i.test(c.name.trim()) ? "juliangigola" : null);
/* The name leads; the @handle takes its place on hover.
   A name typed as only a handle has no name to lead with. */
const nameOf = (c: Credit) => {
  const n = c.name.replace(/\s*\(@[\w.]+\)/, "").trim();
  return n.startsWith("@") ? null : n;
};
const creditLabel = (c: Credit, h: string | null) =>
  ORG.test(c.role.trim()) ? c.name.replace(/^@/, "") : (nameOf(c) ?? (h ? `@${h}` : c.name));

/* The commission form's types (components/contact/inquire.tsx TYPE) by discipline. */
const KIND: Record<string, string> = {
  campaigns: "campaign",
  editorial: "editorial",
  coverart: "coverart",
  "artist-presskit": "presskit",
  "music-video": "video",
  events: "event",
  // the two galleries filed under no category: a visitor here is briefing a campaign, not booking a session
  automotive: "campaign",
  places: "campaign",
  "product-stills": "campaign",
};
const kindOf = (p: Project) => p.categories.map((c) => KIND[c.slug]).find(Boolean) ?? KIND[p.slug];
/* A set in a bookable discipline also offers the session itself (to /book/<session>); editorial and campaign sets keep Inquire alone.
   No price here: portraits show no "From $" (PRODUCT.md). */
const BOOKABLE = ["portraits", "headshots", "studio-digitals"] as const;
const bookOf = (p: Project) => {
  const s = BOOKABLE.find((b) => p.categories.some((c) => c.slug === b));
  // "Book digitals", not the session's "Studio digitals": the phone's bar holds the counter, this and Inquire at 300px
  return s ? { href: `/book/${s}`, label: `Book ${SESSIONS[s].name.toLowerCase().replace("studio ", "")}` } : undefined;
};

/* The Next band sizes its name by the longer of its two lines (ds.css): a short name holds one line,
   a long one breaks into two balanced lines and stays large. */
const lineChars = (name: string) =>
  name.length <= 12 ? name.length : Math.max(...name.split(" ").map((w) => w.length), Math.ceil(name.length / 2) + 1);

export function ProjectView({
  project,
  next,
  spread,
  open = PJ_OPEN,
}: {
  project: Project;
  next?: { href: string; name: string; cover?: Frame; meta?: string };
  /** The admin's override for this project's spreads (content/projects.json), if any. */
  spread?: string | null;
  /** The new opening (lib/flags/pjopen.ts). */
  open?: boolean;
}) {
  const mark = markFor(project.slug);
  const client = billing(project);
  const sub = [client, project.categories[0] && withSpec(project.slug, titleCase(project.categories[0].name))]
    .filter(Boolean)
    .join("\u00a0· ");
  const name = titleCase(project.headline ?? project.name);
  const alt = (a: string) => a || `${name} by Julian Gigola`;
  /* The hero (Julian): a vertical full bleed on the right, two verticals under
     the title; a set that is mostly horizontal gets one horizontal there instead. */
  /* With the new opening some projects open on a horizontal photo of their own (lib/work/openers.ts), the title on it. */
  const opener = open ? openOn(project.slug, project.images) : null;
  const imgs = opener?.frames ?? project.images;
  const across = imgs.filter(wide).length > imgs.length / 2;
  /* A set whose cover is a horizontal opens on that cover, full bleed under the title,
     so the page opens on the picture that was pressed. */
  const bleed = !!imgs[0] && wide(imgs[0]);
  const big = bleed ? imgs[0] : (imgs.find((f) => !wide(f)) ?? imgs[0]);
  const lead = bleed
    ? []
    : across
      ? imgs.filter((f) => f !== big && wide(f)).slice(0, 1)
      : imgs.filter((f) => f !== big && !wide(f)).slice(0, 2);
  const rest = imgs.filter((f) => f !== big && !lead.includes(f));
  const pic = (f: Frame, sizes: string, priority = false) => (
    <Image
      src={f.src}
      alt={alt(f.alt)}
      width={f.width}
      height={f.height}
      sizes={sizes}
      priority={priority}
      style={{ background: f.color }}
    />
  );
  /* The credits fill the cells the sheet's last row leaves empty, when they fit there
     (up to six names, one a line, and no behind-the-scenes section, which hides them there: v4pages.css);
     else they keep their own row under it, and the sheet packs its tail without a hole. */
  /* With the design system on (the default) the credits sit in the head and ds.css hides this copy, so no hole is kept for them. */
  const creditsFit = !DS_DEFAULT && project.credits.length > 0 && project.credits.length <= 6 && !project.bts;
  const sheet = sheetRows(rest, creditsFit);
  const hole = creditsFit ? sheet.hole : null;
  const half = Math.floor(project.credits.length / 2);
  /* A credit's name: a link to their Instagram where there is a handle, the avatar on hover. */
  const who = (c: Credit) => {
    const h = handleOf(c);
    const label = creditLabel(c, h);
    const av = c.avatar ?? (h === "juliangigola" ? "/people/juliangigola.jpg" : null);
    /* With `?crhover=1` and a mouse, held for a beat the name opens a card saying who that is (credits-hover.tsx). */
    return h ? (
      <CreditsHover handle={h} name={ORG.test(c.role.trim()) ? label : nameOf(c)} role={c.role} avatar={av}>
        <a href={`https://instagram.com/${h}`} target="_blank" rel="noopener noreferrer">
          {/* Their avatar, on hover (always on a phone); the initial where there is none. */}
          <span className="cr-av" aria-hidden="true">
            {av ? <Image src={av} alt="" fill sizes="28px" /> : label.replace(/^@/, "")[0]}
          </span>
          {label === `@${h}` || ORG.test(c.role.trim()) ? (
            label
          ) : (
            <>
              <span className="cr-n">{label}</span>
              <span className="cr-h">@{h}</span>
            </>
          )}
        </a>
      </CreditsHover>
    ) : (
      label
    );
  };
  const credits = (
    <section className="sv-row">
      <h2 className="lbl mute">Credits</h2>
      {/* Two columns on a large screen, read down then across; an odd count puts the extra name on the right. Not in a one-cell hole. */}
      <ul className={hole?.span === 1 ? undefined : "cr2"}>
        {project.credits.map((c, i) => {
          return (
            <li
              key={`${c.role}${c.name}`}
              style={{ "--r": i < half ? i + 1 : i - half + 1, "--c": i < half ? 1 : 2 } as React.CSSProperties}
            >
              <span className="mute">{c.role}</span>
              <b>{who(c)}</b>
            </li>
          );
        })}
      </ul>
    </section>
  );
  /* Design system preview (`?ds`): the frames after the hero as edited spreads, the credits and the
     action pair on the first screen. All of it is hidden, or not rendered, without the flag (ds.css). */
  const blocks = spreadFor(project.slug, imgs.length, spread);
  const book = bookOf(project);
  const ask = `/contact/form?${new URLSearchParams({ ...(kindOf(project) ? { type: kindOf(project)! } : {}), ref: name })}`;
  const fold = creditsFold(project.credits);
  const note = CASE_NOTES[project.slug];
  /* A case study's text, set between the photo blocks it belongs to. */
  const notes = (CASE_STUDIES[project.slug] ?? []).map((s) => {
    const text = <p className="cs-p">{s.text}</p>;
    return {
      after: s.after,
      node: (
        <section key={s.title} className={s.plan ? "cs lit" : "cs"}>
          <h2>{s.title}</h2>
          {s.plan ? <LightPlan>{text}</LightPlan> : <div className="cs-tx">{text}</div>}
        </section>
      ),
    };
  });
  const nextStudy = getProject(nextCase(project.slug) ?? "");
  const row = (c: Credit) => (
    <React.Fragment key={`${c.role}${c.name}`}>
      <dt>{c.role}</dt>
      <dd>{who(c)}</dd>
    </React.Fragment>
  );
  const op = opener ? "on" : open && !bleed && !across ? "side" : undefined;
  /* The new opening shows the photo first on a phone, so it is first in the markup too: the keyboard goes where the eye does. */
  const first = !!op;
  const hero = (
    <>
      {/* A portrait hero is as tall as the screen under the header and its padding (measured 100vh - 80px at 768 to 1440
              tall) and as wide as its shape makes that, so `sizes` says so: 40vw undersold it on a 2x laptop (656px drawn,
              1280 sent for 1312), and 64px oversold it a ladder step (QA on #1376). */}
      {big ? (
        <figure
          className="pj-big"
          style={
            { aspectRatio: `${big.width} / ${big.height}`, "--ar": big.width / big.height, "--tone": big.color } as React.CSSProperties
          }
        >
          <Image
            src={big.src}
            alt={alt(big.alt)}
            fill
            sizes={
              opener
                ? OPENER_SIZES
                : bleed
                  ? "100vw"
                  : across
                    ? "(max-width: 900px) 100vw, 60vw"
                    : `(max-width: 900px) 100vw, calc((100vh - 80px) * ${(big.width / big.height).toFixed(3)})`
            }
            priority
            style={{ objectFit: "cover", objectPosition: opener?.at, background: big.color }}
          />
          {open ? <Rack key={big.src} over={!!opener} /> : null}
          {/* The client's logo signs the opening frame, bottom right (Julian). */}
          {mark ? (
            <span className="pj-mark">
              <Mark slug={mark.slug} name={mark.name} h={28} />
            </span>
          ) : null}
        </figure>
      ) : null}
      {open ? <script dangerouslySetInnerHTML={{ __html: (opener ? OVER_NOW : "") + RACK_NOW }} /> : null}
    </>
  );
  return (
    <div className="v3 contents">
      <section className="v3page" id="p-project" data-ask={kindOf(project) === "campaign" ? ask : undefined}>
        <div
          className={bleed ? "pj-hero bleed" : across ? "pj-hero two" : "pj-hero"}
          data-ds-sp={blocks ? "" : undefined}
          data-op={op}
          style={open ? ({ "--em": titleEm(name), "--lw": Math.max(...name.split(" ").map(titleEm)) } as React.CSSProperties) : undefined}
        >
          {first ? hero : null}
          <header className="pj-top">
            <BackLink className="lbl mute pj-back" />
            {/* On a phone the logo moves up to the Back row (Julian); the one on the frame hides there. */}
            {mark ? (
              <span className="pj-mark-top">
                <Mark slug={mark.slug} name={mark.name} h={28} />
              </span>
            ) : null}
            <div className="pj-row">
              <h1 className="pg-t">{name}</h1>
              {/* The count is what the page shows: a tall window leaves the second frame under the title out (v3.css), and says one fewer. */}
              <p className="lbl mute">
                {sub ? `${sub} · ` : null}
                <span className="pj-ct">{imgs.length}</span>
                {lead.length > 1 ? <span className="pj-ct tall" data-n={imgs.length - 1} /> : null} frames
              </p>
            </div>
            {BRANDS.some((b) => b.slug === project.slug) ? (
              <Link className="lbl mute pj-part" href="/brand-campaigns">
                Part of Brand Campaigns <Icon name="right" />
              </Link>
            ) : null}
            {project.intent ? <p className="sv-lead">{project.intent}</p> : null}
            {note ? (
              <dl className="pj-case">
                <dt>Brief</dt>
                <dd>{note.brief}</dd>
                {(["where", "delivered", "frames"] as const).map((k) =>
                  note[k] ? (
                    <React.Fragment key={k}>
                      <dt>{k[0].toUpperCase() + k.slice(1)}</dt>
                      <dd>{note[k]}</dd>
                    </React.Fragment>
                  ) : null,
                )}
                {note.published ? (
                  <>
                    <dt>Published</dt>
                    <dd>
                      <a className="cs-a" href={note.published.href} target="_blank" rel="noopener noreferrer">
                        {note.published.text}
                      </a>
                    </dd>
                  </>
                ) : null}
              </dl>
            ) : null}
            {/* ds: the meta row with the action pair, then the credits, on the first screen. */}
            <div className="ds-pj">
              <div className="ds-mt">
                <p className="lbl mute">
                  {sub ? `${sub}\u00a0· ` : null}
                  {imgs.length} frames
                  {opener ? <span className="pj-by">Photographed by Julian Gigola</span> : null}
                </p>
                <div className="ds-acts">
                  {book ? (
                    <Link className="btn fill" href={book.href}>
                      {book.label}
                    </Link>
                  ) : null}
                  <Link className={book ? "btn" : "btn fill"} href={ask}>
                    Inquire
                  </Link>
                  {next ? (
                    <Link className="btn" href={next.href}>
                      Next · {titleCase(next.name.replace(/^Next: /, ""))}
                    </Link>
                  ) : null}
                </div>
              </div>
              {project.credits.length ? (
                <DsCredits shown={fold.shown.map(row)} folded={fold.folded.map(row)} last={fold.last ? row(fold.last) : null} />
              ) : null}
            </div>
          </header>
          {first ? null : hero}
          {lead.length ? (
            <div className="pj-lead">
              {lead.map((f) => (
                <figure key={f.src} className="pj-r" style={{ "--arn": f.width / f.height } as React.CSSProperties}>
                  {/* with spreads the lead is hidden (ds.css) and the spread draws it, so it must not jump the queue */}
                  {pic(f, "(max-width: 900px) 100vw, 30vw", !blocks)}
                </figure>
              ))}
            </div>
          ) : null}
        </div>
        {/* The rest as a contact sheet, in order (lib/work/sheet.ts): rows of three verticals at 4:5, a horizontal alone
            across the row at its own shape, and "just" rows (two or three frames of mixed shape) at one shared height
            where a vertical or two would otherwise be left alone. */}
        <div className="pj-flow">
          {sheet.rows.map((row) => {
            if (row.kind === "grid") {
              return row.frames.map((f) => (
                <figure
                  key={f.src}
                  className={wide(f) ? "pj-r w" : "pj-r"}
                  style={wide(f) ? ({ "--ar": `${f.width} / ${f.height}` } as React.CSSProperties) : undefined}
                >
                  {/* a horizontal spans the whole row past 700 (v3.css .pj-r.w): 66vw asked an iPad for 0.74 of it (QA, #2243) */}
                  {pic(f, wide(f) ? "100vw" : "(max-width: 700px) 100vw, 33vw")}
                </figure>
              ));
            }
            const sum = row.frames.reduce((s, f) => s + f.width / f.height, 0);
            return (
              <div key={row.frames[0].src} className="pj-mix">
                {row.frames.map((f) => (
                  <figure
                    key={f.src}
                    className={wide(f) ? "pj-r w" : "pj-r"}
                    style={{ "--ar": `${f.width} / ${f.height}`, "--fg": (f.width / f.height).toFixed(4) } as React.CSSProperties}
                  >
                    {pic(f, `(max-width: 700px) 100vw, ${Math.round((100 * (f.width / f.height)) / sum)}vw`)}
                  </figure>
                ))}
              </div>
            );
          })}
          {hole ? (
            <div className="pj-cr" style={{ "--row": hole.row, "--col": hole.col, "--span": hole.span } as React.CSSProperties}>
              {credits}
            </div>
          ) : null}
        </div>
        {/* Frames already on screen when the page opens show at once, with no fade-up (Julian); the ones
            scrolled to keep it. Inline, so it runs as the page is read: it waits for the stylesheet, so the layout is
            real, and it marks them before the first paint rather than after hydration, which on a slow phone left the
            first lead frame empty for seconds under the hero. `data-open` drops the transition (motion-plan.css). */}
        <script dangerouslySetInnerHTML={{ __html: OPEN_NOW }} />
        <DsSpreads
          frames={imgs.map((f) => ({ src: f.src, width: f.width, height: f.height, color: f.color, alt: alt(f.alt) }))}
          blocks={blocks ?? []}
          notes={notes}
          ask={ask}
          book={book}
        />
        <div className="sv-info">
          {/* m2p: behind the scenes after the frames and before the credits, smaller than the work.
              Credits that sit in the sheet's hole get a second copy here, swapped in by v4pages.css. */}
          {project.bts ? (
            <section className="sv-row pj-bts">
              <div>
                <h2 className="lbl mute">Behind the scenes</h2>
                <BtsCredit bts={project.bts} />
              </div>
              <BtsPageGrid bts={project.bts} name={name} />
            </section>
          ) : null}
          {hole ? project.bts ? <div className="pj-cr2">{credits}</div> : null : credits}
          {/* The page closes on an ask (critique), pre-tagged so the form opens on this kind of job. */}
          <div className="pj-ask">
            <div>
              <h2>Want something like this?</h2>
              <p className="mute">Tell me what you have in mind and I’ll reply with an approach and a quote.</p>
              {nextStudy ? (
                <Link className="cs-a cs-next" href={`/portfolio/${nextStudy.slug}`}>
                  Next case study: {titleCase(nextStudy.headline ?? nextStudy.name)}
                </Link>
              ) : null}
            </div>
            <div className="pj-ask-b">
              {book ? (
                <Link className="btn fill" href={book.href}>
                  {book.label}
                </Link>
              ) : null}
              <Link className={book ? "btn" : "btn fill"} href={ask}>
                Inquire
              </Link>
            </div>
          </div>
          {next ? (
            <Link
              className="pj-next"
              href={next.href}
              data-sink
              style={
                next.cover
                  ? ({
                      "--nar": (next.cover.width / next.cover.height).toFixed(4),
                      "--nl": lineChars(next.name.replace(/^Next: /, "")),
                    } as React.CSSProperties)
                  : undefined
              }
            >
              <span className="lbl mute">Next</span>
              {/* ds: the Next band's top line, "Next project" and what it is. */}
              {next.meta ? (
                <span className="ds-nx-top lbl">
                  <span>Next project</span>
                  <span>{next.meta}</span>
                </span>
              ) : null}
              {/* The next set's cover, so it can grow into that page's hero (page-fly.tsx). */}
              {next.cover ? (
                <span className="pj-nx">
                  <Image src={next.cover.src} alt="" fill sizes="120px" style={{ objectFit: "cover", background: next.cover.color }} />
                </span>
              ) : null}
              {/* next: the same cover as a full stage (v4pages.css), lazy. On a desktop ds.css caps it at 52vw. */}
              {next.cover ? (
                <span className="pj-stage">
                  <Image
                    src={next.cover.src}
                    alt=""
                    fill
                    sizes="(min-width: 1024px) and (min-height: 600px) 52vw, 100vw"
                    style={{ objectFit: "cover", background: next.cover.color }}
                  />
                </span>
              ) : null}
              {/* --lw: its longest word, so a phone shrinks the name to keep each word whole (Julian). */}
              <b
                style={
                  {
                    "--lw": Math.max(
                      ...next.name
                        .replace(/^Next: /, "")
                        .split(" ")
                        .map((w) => w.length),
                    ),
                  } as React.CSSProperties
                }
              >
                {titleCase(next.name.replace(/^Next: /, ""))}
              </b>
              <span aria-hidden>&rarr;</span>
            </Link>
          ) : null}
        </div>
      </section>
      {/* The page's frames in the order they are laid out, for the viewer (`?v4pages=view`). */}
      <ProjectViewer
        ask={book ? { href: book.href, label: "Book this look" } : { href: ask, label: "Inquire" }}
        dsFrames={
          blocks ? imgs.map((f) => ({ s: project.slug, src: f.src, alt: alt(f.alt), wide: wide(f), sq: f.width === f.height })) : undefined
        }
        frames={[...(big ? [big] : []), ...lead, ...rest].map((f) => ({
          s: project.slug,
          src: f.src,
          alt: alt(f.alt),
          wide: wide(f),
          sq: f.width === f.height,
        }))}
      />
    </div>
  );
}
