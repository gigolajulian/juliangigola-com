"use client";

import * as React from "react";
import { type SiteContent } from "@/lib/content";
import { AdminNewProject } from "@/components/admin/admin-new-project";
import { AdminProjects } from "@/components/admin/admin-projects";
import { AdminSitemap } from "@/components/admin/admin-sitemap";
import { AdminDisciplines } from "@/components/admin/admin-disciplines";
import { AdminPreview } from "@/components/admin/admin-preview";
import { AdminPage } from "@/components/admin/admin-page";
import { AdminTrash } from "@/components/admin/admin-trash";
import { AdminVideos } from "@/components/admin/admin-videos";
import type { Draft } from "@/lib/admin/publish";
import { ClientFields, ContactFields, CoverArtFields, HomeFields, QuoteFields, SessionFields } from "@/components/admin/editor/fields";
import type { PendingUpload } from "@/components/admin/use-sequence";
import { CreditDesk } from "@/components/admin/admin-credits";
import { byCodeUnit, cn } from "@/lib/utils";
import { remapSlugs } from "@/components/admin/editor/remap-slugs";
import { Connect, PublishStatus } from "@/components/admin/editor/connect";
import type { AdminEditorEmbed, AdminEditorProps } from "@/components/admin/editor/props";
import { useReport } from "@/components/admin/editor/use-report";
import { useDeployWatch } from "@/components/admin/editor/use-deploy-watch";

import {
  changedSlugs,
  draftProjects,
  movedTabs,
  withListDraft,
  withProjectOverride,
  type SetListDraft,
  type SetOverride,
} from "@/components/admin/editor/draft";
import { useFoundField } from "@/components/admin/editor/use-found-field";
import { useCreditDesk } from "@/components/admin/use-credit-desk";
import { EditorBar, FullSwitch } from "@/components/admin/chrome";
import { useFullView, type FullView } from "@/components/admin/editor/use-full-view";
import { NO_PREVIEW } from "@/components/admin/editor/tabs";
import { useContentSession } from "@/components/admin/editor/use-content-session";
import { EditorStagingProvider, type EditorStaging } from "@/components/admin/editor/editor-context";
import { useManifestDraft } from "@/components/admin/use-manifest-draft";
import { useEditorNav } from "@/components/admin/use-editor-nav";
import { moveBefore } from "@/lib/admin/move-before";

/* ── the editor ───────────────────────────────────────────────────
 * Edits `content/site.json` and commits it to the repo. The deploy does the
 * rest, so a save takes a couple of minutes to appear on the live site.
 *
 * Reaching the page and publishing from it are both the Cloudflare Access
 * sign-in: commits go through the Worker (`app/api/admin/github`), which
 * holds the GitHub token, so the browser never holds one.
 *
 * The session itself (token, SHA, status, baseline) is `useContentSession`.
 * ─────────────────────────────────────────────────────────────── */

export function AdminEditor({
  initial,
  slugs,
  categories,
  projects,
  categoryLinks,
  initialTrash,
  published,
  releases,
  releaseLimit,
  heroChoices,
  clients,
  nav,
  onNav,
  layout = "page",
  onDraft,
  onDirty,
}: AdminEditorProps & AdminEditorEmbed) {
  const [draft, setDraft] = React.useState<SiteContent>(initial);
  /** The project open in the page-shaped editor, which replaces the tabs
      and the preview while it is up. */
  const [page, setPage] = React.useState<string | null>(null);
  // A move the host asks for closes the page-shaped editor, which would hide it.
  const { view, setView, opened, setOpened, filter, setFilter, wanted, go } = useEditorNav({ nav, onNav }, () => setPage(null));
  const [fullRaw, setFull] = useFullView();
  /** Below `xl` the site map and the preview are sheets over the form: which one is up. */
  const [sheet, setSheet] = React.useState<"map" | "preview" | null>(null);
  React.useLayoutEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheet(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet]);
  const whole = (which: FullView) => <FullSwitch which={which} full={full} setFull={setFull} />;
  /** Which discipline is expanded in the Disciplines view. */
  const [openDiscipline, setOpenDiscipline] = React.useState<string | null>(null);

  const manifestDraft = useManifestDraft(published, initialTrash);
  const { listDraft, setListDraft, trash, setTrash, overrides, setOverrides, order, setOrder, covers, setCovers, avatars, setAvatars } =
    manifestDraft;
  const { hidden, unlisted, bts } = listDraft;
  const {
    categories: recategorised,
    frames: reframed,
    credits: recredited,
    copy: recopied,
    slugs: reslugged,
    spreads: respread,
  } = overrides;
  /** The preview column is there for the page-shaped views only. */
  const showPreview = !page && !NO_PREVIEW.includes(view);
  // A column that is not there cannot be the full-screen one.
  const full = fullRaw === "preview" && !showPreview ? null : fullRaw;
  /**
   * Photographs added to a gallery, processed and waiting, by repo path.
   *
   * Held rather than committed, so they land in the same commit as the
   * sequence that refers to them. Two commits would mean a build in between
   * with a manifest naming files the repo does not have — a project rendering
   * holes — and an abandoned draft would leave the files behind for good.
   */
  const [uploads, setUploads] = React.useState<Record<string, PendingUpload>>({});

  /**
   * Whether anything is unpublished.
   *
   * The manifest half of the draft, in the shape the file is written in.
   *
   * One object rather than six loose states, because three separate places
   * need to ask the same question of all six — has the project list moved —
   * and `projectsFile` takes exactly this shape.
   */
  const manifest: Draft = React.useMemo(
    () =>
      remapSlugs(
        {
          // Sorted, so a set's iteration order is not mistaken for an edit.
          hidden: [...hidden].sort(byCodeUnit),
          unlisted: [...unlisted].sort(byCodeUnit),
          categories: recategorised,
          frames: reframed,
          credits: recredited,
          copy: recopied,
          order,
          covers,
          avatars,
          slugs: reslugged,
          spreads: respread,
          bts,
        },
        reslugged,
      ),
    [hidden, unlisted, recategorised, reframed, recredited, recopied, reslugged, respread, order, covers, avatars, bts],
  );

  /** One project's hidden, unlisted or BTS entry changed, from the project list. */
  const listEdit: SetListDraft = (kind, slug, next) => setListDraft((d) => withListDraft(d, kind, slug, next));
  /** Photographs processed for a gallery, staged for this publish. */
  const stage = (added: PendingUpload[]) => setUploads((u) => ({ ...u, ...Object.fromEntries(added.map((a) => [a.path, a])) }));

  /**
   * Where "Open live" points. Read after mount, because the server has no
   * window and guessing the origin would send every link to the wrong host on
   * a preview deployment.
   */
  const [origin, setOrigin] = React.useState("");
  // Reading one value off `window` once is what an effect is for, and the
  // alternative — seeding the state from `window` during render — is a
  // hydration mismatch, because the server has no origin to render.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  React.useEffect(() => setOrigin(window.location.origin), []);

  const { built, awaitingDeploy, setAwaitingDeploy, committed, setCommitted } = useDeployWatch();

  const known = React.useMemo(() => new Set(slugs), [slugs]);

  /** The projects as the draft has them: refiled, and in running order (see `draftProjects`). */
  const orderedProjects = React.useMemo(
    () => draftProjects(projects, order, recategorised, categories, reframed),
    [projects, order, recategorised, categories, reframed],
  );

  useFoundField(wanted);

  const { token, sha, status, baseline, dirty, signedOut, publish } = useContentSession({
    // Sorted, as the manifest is, so a set's iteration order is not mistaken for an edit.
    published: () => ({
      content: initial,
      manifest: { ...published, hidden: [...published.hidden].sort(byCodeUnit), unlisted: [...published.unlisted].sort(byCodeUnit) },
    }),
    draft,
    manifest,
    reframed,
    bts,
    uploads,
    onRepo: (content, repo) => {
      setDraft(content);
      if (!repo) return;
      manifestDraft.reset(repo);
    },
    onPublished: (written) => {
      /* The draft takes back what was actually written, so the tidying
         is visible rather than hiding behind a diff that will not clear. */
      setOverrides((o) => ({ ...o, frames: written.frames, credits: written.credits, copy: written.copy, slugs: written.slugs }));
      setListDraft((d) => ({ ...d, bts: written.bts }));
      // A fresh publish is not live yet by definition, whatever the last one
      // was, so the green is dropped before the wait begins.
      setCommitted(true);
      setAwaitingDeploy(built.current !== null);
    },
  });

  /** One project's override changed, from the project list or the page editor. Null from a panel is its draft
      back the way it found it: `withProjectOverride` puts the published override back rather than dropping it,
      so Undo never discards an earlier publish. */
  const override: SetOverride = (kind, slug, next) => setOverrides((o) => withProjectOverride(o, kind, slug, next, baseline.manifest));
  /** The staged photographs and the override setter, for the panels that use them (`useEditorStaging`). */
  const staging: EditorStaging = { uploads, onUpload: stage, onOverride: override };

  /* Julian: which tab holds the change. `dirty` says there is a draft;
     this says where, one field at a time with the same comparison, so a
     draft can be reviewed before it is published without a tour of nine
     tabs. The manifest's fields belong to the two work tabs. */
  const moved = React.useMemo(() => movedTabs(draft, manifest, baseline), [draft, manifest, baseline]);

  /** The rows with unpublished edits, for the Projects filter. */
  const changed = React.useMemo(() => changedSlugs(manifest, baseline), [manifest, baseline]);
  const edited = React.useMemo(() => [...changed].sort(byCodeUnit), [changed]);
  useReport(edited.join("\n"), { edited }, onDraft);
  useReport(dirty, dirty, onDirty);

  /* A drop in the sitemap: put `from` where `to` is, in the running order.
     The same arithmetic the Disciplines tab does, on the same list — the
     projects as currently displayed, since `order` may name only some of
     them — and written back whole for the same reason it is there. */
  const reorderSlugs = (from: string, to: string) => {
    const full = moveBefore(
      orderedProjects.map((p) => p.slug),
      from,
      to,
      (s) => s,
    );
    if (full) setOrder(full);
  };

  const set = <K extends keyof SiteContent>(key: K, value: SiteContent[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const unknownSlugs = draft.featured.filter((s) => s.trim() !== "" && !known.has(s));

  const desk = useCreditDesk(projects, recredited, avatars, uploads, setAvatars, setUploads);

  /* Three columns from `xl`: the site on the left, the work in the middle,
  the result on the right. Below that they stack in the same order. At `2xl`
  the sitemap shares the slack instead of the middle taking all of it. A
  fixed rail beside a `1fr` centre means every pixel past the breakpoint
  goes to the form — measured at 2000px that was a 1041px column of fields
  next to a sitemap still four thumbnails wide, which is the opposite of
  what the extra width is for. Two flex tracks in a 1:1.6 ratio grow
  together, so the map gets wider as the display does; the 34rem floor is
  what the fields need before the ratio takes over, and the preview stays
  fixed because it is a picture of a page at a plausible width rather than a
  panel to fill. */
  // Under the site's header, and clear of the band just under it where nav-ink fades words out (EDGE).
  const sheetCls = (which: "map" | "preview") =>
    sheet === which
      ? "compact:fixed compact:inset-x-0 compact:bottom-0 compact:top-[var(--editor-top,0px)] compact:z-[60] compact:overflow-y-auto compact:bg-background compact:px-4 compact:pb-4 compact:pt-6"
      : "compact:hidden";
  const closeSheet = (
    <button
      type="button"
      onClick={() => setSheet(null)}
      className="label sticky top-6 z-10 mb-4 block w-full border border-border bg-background px-3 py-2 text-left text-muted-foreground page-xl:hidden hoverable:hover:text-foreground"
    >
      Close
    </button>
  );
  return (
    <EditorStagingProvider value={staging}>
      <CreditDesk value={desk}>
        <div
          data-editor-desk={layout === "desk" ? "" : undefined}
          className={cn(
            "mt-10 grid gap-10 page-xl:min-h-0 page-xl:flex-1 page-2xl:gap-12",
            // The page editor takes the preview's column as well: it is the
            // preview, of one page, and it wants the width.
            full
              ? // Seen from above: the sitemap and the preview as many covers
                // across as fit. Over the whole window, the site's bar and the
                // page margins included (Julian: see everything).
                "page-xl:fixed page-xl:inset-0 page-xl:z-50 page-xl:m-0 page-xl:grid-rows-[minmax(0,1fr)] page-xl:bg-background page-xl:px-10 page-xl:pt-6 page-xl:grid-cols-1 page-2xl:grid-cols-1 [&_[data-map-grid]]:grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] [&_[data-preview-grid]]:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]"
              : showPreview
                ? "page-xl:grid-cols-[17rem_1fr_23rem] page-2xl:grid-cols-[1fr_minmax(34rem,1.6fr)_26rem]"
                : "page-xl:grid-cols-[17rem_1fr] page-2xl:grid-cols-[1fr_5fr]",
          )}
        >
          {/* Not a tab any more. The sitemap is what the site currently is, which
          is context for every edit rather than a place to go — and it redraws
          as the draft changes, so it doubles as a readout of what hiding
          something will actually do. */}
          {/* Each column its own scroller. Sticky positioning did this job while
          the page scrolled as one document; now the grid is exactly one
          screen tall, so `min-h-0` is what lets a track shrink below its
          content and `overflow-y-auto` is what gives that content somewhere
          to go. Without `min-h-0` a grid track floors at its content height
          and the whole page grows again. */}
          <aside
            aria-label="Site map"
            className={cn("min-w-0 page-xl:min-h-0 page-xl:overflow-y-auto page-xl:pb-10", full && full !== "map" && "page-xl:hidden", sheetCls("map"))}
          >
            {closeSheet}
            {whole("map")}
            <AdminSitemap
              projects={orderedProjects.map((p) => ({
                slug: p.slug,
                name: p.name,
                category: p.category,
                cover: p.cover,
              }))}
              hidden={hidden}
              categories={categoryLinks}
              origin={origin}
              onGo={(t) => {
                go(t);
                setSheet(null);
              }}
              onReorder={reorderSlugs}
              compact
            />
          </aside>

          <div className={cn("min-w-0 compact:order-first page-xl:min-h-0 page-xl:overflow-y-auto page-xl:pb-10", full && full !== "work" && "page-xl:hidden")}>
            {whole("work")}
            {/* Not a gate: the form works from what the last build published,
            so the sign-in matters only at the commit. Signed in, the repo
            loads on mount, so the usual visit never sees this. */}
            {!sha && (signedOut || status.kind === "error") ? <Connect status={status} /> : null}

            {/* Three views over one draft, rather than three pages. Everything the
            tabs switch between edits the same object, and the preview beside
            them reflects all of it — so moving between them never loses work
            and never needs saving first. */}
            {/* Sticky to the top of its own column.
             *
             * The column is a scroller now and the form inside it is long — four
             * sections, a picker, seventy projects — so a tab row that scrolls
             * away takes the only way between views with it, and Publish along
             * with it. Pinned, the two things you always want are always there.
             * `bg-background` is not decoration: without it the form scrolls
             * through the row. */}
            {/* One sticky block, not two stacked ones. Pinning the tabs and the
            index separately means the second has to be offset by the height
            of the first, and that number is a guess about a font — it was 13px
            short, which is 13px of form scrolling through the gap between
            them. Nested inside one pinned container they simply sit together
            and nothing has to be measured. */}
            <EditorBar
              status={status}
              awaitingDeploy={awaitingDeploy}
              view={view}
              setView={setView}
              moved={moved}
              dirty={dirty}
              committed={committed}
              sha={sha}
              publish={publish}
              onSheet={setSheet}
              canPreview={showPreview}
            />

            {page
              ? (() => {
                  const p = orderedProjects.find((x) => x.slug === page);
                  if (!p) return null;
                  return (
                    <AdminPage
                      project={p}
                      disciplines={categories}
                      overrides={overrides}
                      onClose={() => {
                        setPage(null);
                        setView("projects");
                        setOpened(p.slug);
                      }}
                    />
                  );
                })()
              : null}
            {!page && view === "coverart" ? <CoverArtFields draft={draft} set={set} releases={releases} /> : null}

            {!page && view === "video" ? <AdminVideos videos={draft.videos} onChange={(next) => set("videos", next)} /> : null}

            {!page && view === "disciplines" ? (
              <AdminDisciplines
                disciplines={categories}
                /* In the draft's running order, so the list this view drags is
               the list the site will publish — including the projects added
               in this session, which the manifest has never seen. */
                projects={orderedProjects}
                hidden={hidden}
                onOrder={setOrder}
                covers={covers}
                onCover={(category, src) =>
                  setCovers((c) => {
                    const next = { ...c };
                    // Removed rather than stored as null, so going back to the
                    // derived cover leaves no entry behind to publish.
                    if (src) next[category] = src;
                    else delete next[category];
                    return next;
                  })
                }
                opened={openDiscipline}
                onOpened={setOpenDiscipline}
              />
            ) : null}

            {!page && view === "projects" ? (
              <>
                <AdminProjects
                  token={token}
                  /* The draft's running order, not the build's. The list here
                 and the list in Disciplines are the same list, and showing
                 one in an order the other has already changed is how you
                 stop trusting either. */
                  projects={orderedProjects}
                  listDraft={listDraft}
                  onListDraft={listEdit}
                  changed={changed}
                  onRemoved={setTrash}
                  disciplines={categories}
                  overrides={overrides}
                  publishedBts={baseline.manifest.bts}
                  opened={opened}
                  onOpened={setOpened}
                  onOpenPage={(slug) => {
                    setOpened(slug);
                    setPage(slug);
                  }}
                  query={filter}
                  onQuery={setFilter}
                />
                <AdminTrash token={token} trash={trash} onChanged={setTrash} />

                {/* Adding a project belongs with the projects, not on every tab.
                Reached only once the token has proved itself against the repo:
                the form commits several files at once, and a rejected token
                halfway through would leave photographs in the branch with no
                manifest pointing at them. */}
                <AdminNewProject token={token} categories={categories} existingSlugs={known} />
              </>
            ) : null}

            {/* One area at a time, so switching tabs is not a scroll and the
            widest column holds only the fields you came for. The panels are
            top-level components (`components/admin/editor/fields.tsx`), so their type
            is stable across renders and the pickers inside keep their state. */}
            {!page && view === "home" ? (
              <HomeFields
                draft={draft}
                set={set}
                releases={releases}
                releaseLimit={releaseLimit}
                slugs={slugs}
                unknownSlugs={unknownSlugs}
                projects={projects}
                hidden={hidden}
                heroChoices={heroChoices}
              />
            ) : null}
            {!page && view === "clients" ? <ClientFields draft={draft} set={set} clients={clients} /> : null}
            {!page && view === "sessions" ? <SessionFields draft={draft} set={set} /> : null}
            {!page && view === "testimonials" ? <QuoteFields draft={draft} set={set} /> : null}
            {!page && view === "contact" ? <ContactFields draft={draft} set={set} /> : null}

            {/* The slug list, shared by every field that takes one, so it has to
            outlive the tab that uses it. */}
            <datalist id="project-slugs">
              {slugs.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>

            {/* The token and the status line, under every tab. Publish itself is
            up in the app bar; what stays down here is the thing you set once
            and the thing you read after pressing it. */}
            <div className="sticky bottom-0 mt-12 flex flex-wrap items-center gap-4 border-t border-border bg-background py-6">
              {sha ? (
                <PublishStatus status={status} />
              ) : (
                <p className="label max-w-prose text-muted-foreground">
                  Arrange anything you like. Publishing needs the /admin sign-in, and nothing is committed until then.
                </p>
              )}
            </div>
          </div>

          {/* Sticky, so it stays beside the field being edited on a long form.
          Below `xl` it is a sheet, opened from the bar. */}
          {showPreview ? (
            <aside
              aria-label="Preview"
              className={cn(
                "min-w-0 page-xl:min-h-0 page-xl:overflow-y-auto page-xl:pb-10",
                full && full !== "preview" && "page-xl:hidden",
                sheetCls("preview"),
              )}
            >
              {closeSheet}
              {whole("preview")}
              {/* Ordered too: the preview's whole job is to be what publishing
            would produce, and the homepage band it draws is in running
            order. */}
              <AdminPreview
                draft={draft}
                projects={orderedProjects}
                hidden={hidden}
                view={view}
                opened={opened}
                discipline={(() => {
                  const d = categories.find((c) => c.slug === openDiscipline);
                  return d ? { slug: d.slug, name: d.name } : null;
                })()}
                frames={reframed}
                unlisted={unlisted}
              />
            </aside>
          ) : null}
        </div>
      </CreditDesk>
    </EditorStagingProvider>
  );
}
