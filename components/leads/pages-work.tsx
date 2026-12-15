"use client";

/* ── Pages and work: the site editor inside the desk ──────────────
 * A list column (Projects | Pages, filter, a row per project or page), then the editor that /admin renders
 * (components/admin/editor.tsx), whole. Behind lib/flags/deskpages.ts.
 *
 * The editor owns its own tab, open project and draft, and takes no prop to select anything, so a row cannot
 * point it at a project yet (see "Needs UI" in the PR). On a phone a row pushes the editor over the list with the
 * desk's EdgeBack (slide, edge drag, browser Back); the editor stays mounted, hidden, once opened, so an unpublished
 * draft survives going back. Publishing is the editor's own, to the same API.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Layout, LayoutContent, LayoutHeader, LayoutPanel, VStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { glyph } from "@/components/desk/chrome";
import { Eyebrow } from "@/components/leads/desk-nav";
import { EdgeBack } from "@/components/leads/swipe-back";
import type { PagesWorkList } from "@/lib/admin/pages-work";
import type { Size } from "@/lib/leads/lead-desk";

export type PagesWorkData = PagesWorkList & { editor: React.ReactNode };

const PAGE_GLYPH = {
  home: glyph(<path d="M4 11l8-7 8 7v9h-5v-6h-6v6H4z" />),
  clients: glyph(
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5a3 3 0 010 6M21 20c0-2.5-1.5-4.6-4-5.5" />
    </>,
  ),
  sessions: glyph(
    <>
      <path d="M3 12V4h8l9 9-8 8z" />
      <circle cx="7.5" cy="8.5" r="1.2" />
    </>,
  ),
  testimonials: glyph(<path d="M5 6h14v10H10l-5 4z" />),
  contact: glyph(
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </>,
  ),
} as const;

const thumb: React.CSSProperties = {
  width: 44,
  aspectRatio: "4 / 5",
  borderRadius: 6,
  overflow: "hidden",
  display: "grid",
  placeItems: "center",
  background: "var(--color-background-muted)",
};

const BackGlyph = glyph(<path d="M15 5l-7 7 7 7" />);

export function PagesDesk({
  data,
  size,
  editing,
  setEditing,
  animated,
  live,
}: {
  data: PagesWorkData;
  size: Size;
  /** Phone only: the editor is pushed over the list. Held by the desk, which makes it a history step. */
  editing: boolean;
  setEditing: (on: boolean) => void;
  /** The desk's push motion is on (not `?swipeback=0`). */
  animated: boolean;
  /** The installed app: the editor can be dragged off from the left edge. */
  live: boolean;
}) {
  const [mode, setMode] = React.useState<"projects" | "pages">("projects");
  const [q, setQ] = React.useState("");
  const edgePop = React.useRef<(() => void) | null>(null);
  const phone = size === "phone";
  const words = q.trim().toLowerCase();
  const projects = data.projects.filter((p) => !words || `${p.name} ${p.slug}`.toLowerCase().includes(words));
  const pages = data.pages.filter((p) => !words || p.label.toLowerCase().includes(words));
  const open = phone ? () => setEditing(true) : undefined;
  const back = () => (animated && edgePop.current ? edgePop.current() : setEditing(false));

  const rows =
    mode === "projects" ? (
      projects.length ? (
        <List hasDividers={phone}>
          {projects.map((p) => (
            <ListItem
              key={p.slug}
              align="center"
              onClick={open}
              startContent={
                <span style={{ ...thumb, background: p.color }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a 44px thumb of a path the editor also draws */}
                  <img src={p.cover} alt="" loading="lazy" decoding="async" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                </span>
              }
              label={
                <Text type="large" weight="semibold" maxLines={1}>
                  {p.name}
                </Text>
              }
              description={
                <Text type="code" size="xsm" color="secondary">
                  {`${p.frames} ${p.frames === 1 ? "frame" : "frames"} · ${p.hidden ? "Hidden" : "Live"}`}
                </Text>
              }
            />
          ))}
        </List>
      ) : (
        <Text color="secondary">Nothing matches that.</Text>
      )
    ) : pages.length ? (
      <List hasDividers={phone}>
        {pages.map((p) => (
          <ListItem
            key={p.id}
            align="center"
            onClick={open}
            startContent={
              <span style={thumb}>
                <Icon icon={PAGE_GLYPH[p.id]} color="secondary" />
              </span>
            }
            label={
              <Text type="large" weight="semibold" maxLines={1}>
                {p.label}
              </Text>
            }
            description={
              <Text type="code" size="xsm" color="secondary">
                {p.meta}
              </Text>
            }
          />
        ))}
      </List>
    ) : (
      <Text color="secondary">Nothing matches that.</Text>
    );

  const listColumn = (
    <VStack gap={3} padding={phone ? 4 : 3}>
      <SegmentedControl label="List" value={mode} onChange={(v) => setMode(v as "projects" | "pages")} size={phone ? "lg" : "sm"}>
        <SegmentedControlItem value="projects" label="Projects" />
        <SegmentedControlItem value="pages" label="Pages" />
      </SegmentedControl>
      <TextInput
        label="Filter"
        isLabelHidden
        type="search"
        size={phone ? "lg" : "sm"}
        value={q}
        onChange={setQ}
        placeholder={mode === "projects" ? "Filter by name or slug" : "Filter pages"}
      />
      {rows}
    </VStack>
  );

  // The editor's own columns are `xl:` and one screen tall from there; below that the box scrolls. `--editor-top`
  // is the site header's height in /admin; the desk has no such header.
  const editor = (
    <div
      className="flex h-full min-h-0 flex-col overflow-y-auto px-4 pb-4 xl:overflow-hidden"
      style={{ ["--editor-top" as string]: "0px" }}
    >
      {data.editor}
    </div>
  );

  const title = (
    <VStack gap={0}>
      <Eyebrow>{`${data.projects.length} PROJECTS · ${data.pages.length} PAGES`}</Eyebrow>
      <Heading level={1} weight="bold">
        Pages and work
      </Heading>
    </VStack>
  );

  if (phone) {
    const listPage = (
      <Layout
        height="fill"
        header={<LayoutHeader>{title}</LayoutHeader>}
        content={
          <LayoutContent role="main" label="Pages and work" padding={0}>
            {listColumn}
          </LayoutContent>
        }
      />
    );
    const editorPage = (
      <Layout
        height="fill"
        header={
          <LayoutHeader>
            <Button label="Pages and work" variant="ghost" size="lg" icon={<Icon icon={BackGlyph} />} onClick={back} />
          </LayoutHeader>
        }
        content={
          <LayoutContent role="main" label="Editor" padding={0}>
            {editor}
          </LayoutContent>
        }
      />
    );
    if (animated)
      return (
        <EdgeBack
          under={listPage}
          top={editorPage}
          pushed={editing}
          depth={editing ? 1 : 0}
          pop={() => setEditing(false)}
          popRef={edgePop}
          live={live}
        />
      );
    // No motion: both stay mounted and one is hidden, so the editor keeps its draft here too.
    return (
      <>
        <div style={{ height: "100%", display: editing ? "none" : undefined }}>{listPage}</div>
        <div style={{ height: "100%", display: editing ? undefined : "none" }}>{editorPage}</div>
      </>
    );
  }
  return (
    <Layout
      height="fill"
      header={<LayoutHeader>{title}</LayoutHeader>}
      start={
        <LayoutPanel width={300} padding={0} hasDivider label="Projects and pages">
          {listColumn}
        </LayoutPanel>
      }
      content={
        <LayoutContent role="main" label="Editor" padding={0}>
          {editor}
        </LayoutContent>
      }
    />
  );
}
