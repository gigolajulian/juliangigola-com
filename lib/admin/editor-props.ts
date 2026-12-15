import { CLIENT_MARKS, type ClientMarkData } from "@/lib/work/clients-data";
import { CONTENT } from "@/lib/content";
import { SHOWN as HOMEPAGE_RELEASES } from "@/components/cover/cover-art";
import { PROJECTS, ALL_PROJECTS, HIDDEN, UNLISTED, CATEGORIES, COVER_RELEASES, categoryLabel, categoryHref } from "@/lib/work/work";
import { categoryFrame } from "@/lib/work/disciplines";
import { PRESS } from "@/lib/work/press";
import {
  ADDED,
  TRASH,
  RECATEGORISED,
  REFRAMED,
  RECREDITED,
  RECOPIED,
  SLUGS,
  ORDER,
  AVATARS,
  DISCIPLINE_COVERS,
  SPREADS,
  BTS,
} from "@/lib/work/added";
import type { AdminEditorProps } from "@/components/admin/editor/props";

/* What `app/admin/page.tsx` hands the editor, built here for the Leads desk's Pages and work page.
   A copy of that mapping (page.tsx is UI's); see "Needs UI" in the PR: /admin should call this too. */

const markSrc = (m: ClientMarkData | undefined): string =>
  !m
    ? ""
    : m.kind === "mask"
      ? m.src
      : `data:image/svg+xml,${encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${m.viewBox}" fill="#fff">${m.body}</svg>`,
        )}`;

export function adminEditorProps(): AdminEditorProps {
  const addedSlugs = new Set(ADDED.map((p) => p.slug));
  return {
    initial: CONTENT,
    clients: PRESS.map((c) => ({
      slug: c.slug,
      name: c.name,
      detail: c.href,
      cover: { src: markSrc(CLIENT_MARKS[c.slug]), color: "#111111" },
    })),
    slugs: PROJECTS.map((p) => p.slug),
    categories: CATEGORIES.map((c) => ({
      slug: c.slug,
      name: categoryLabel(c),
      group: c.section === "SESSIONS" ? "Sessions" : "Work",
      cover: categoryFrame(c.slug)?.src,
    })),
    projects: ALL_PROJECTS.map((p) => ({
      slug: p.slug,
      origin: p.origin ?? p.slug,
      name: p.name,
      category: p.categories[0] ? categoryLabel(p.categories[0]) : "Unfiled",
      categorySlug: p.categories[0]?.slug ?? "",
      images: p.images.map((f) => f.src),
      frames: p.images.map((f) => ({ src: f.src, width: f.width, height: f.height, color: f.color })),
      intent: p.intent,
      title: p.headline ?? p.name,
      cover: { src: p.cover.src, width: p.cover.width, height: p.cover.height, color: p.cover.color },
      added: addedSlugs.has(p.slug),
      credits: p.credits,
    })),
    initialTrash: TRASH,
    published: {
      hidden: [...HIDDEN],
      unlisted: [...UNLISTED],
      categories: RECATEGORISED,
      frames: REFRAMED,
      credits: RECREDITED,
      copy: RECOPIED,
      slugs: SLUGS,
      order: [...ORDER],
      covers: { ...DISCIPLINE_COVERS },
      spreads: { ...SPREADS },
      avatars: { ...AVATARS },
      bts: { ...BTS },
    },
    releaseLimit: HOMEPAGE_RELEASES,
    heroChoices: CATEGORIES.filter(
      (c) => PROJECTS.some((p) => p.categories.some((x) => x.slug === c.slug)) && categoryFrame(c.slug) !== null,
    ).map((c) => ({
      slug: c.slug,
      name: categoryLabel(c),
      detail: (() => {
        const n = PROJECTS.filter((p) => p.categories.some((x) => x.slug === c.slug)).length;
        return `${n} ${n === 1 ? "project" : "projects"}`;
      })(),
      cover: { src: categoryFrame(c.slug)?.src ?? "", color: categoryFrame(c.slug)?.color ?? "transparent" },
    })),
    releases: COVER_RELEASES.map((r) => ({
      slug: r.slug,
      name: r.title,
      detail: r.artist,
      cover: { src: r.frames[0]?.thumb ?? "", color: r.frames[0]?.color ?? "transparent" },
    })),
    categoryLinks: CATEGORIES.map((c) => ({
      slug: c.slug,
      name: categoryLabel(c),
      href: categoryHref(c.slug),
      branch: c.section === "SESSIONS" ? "/#sessions" : "/portfolio",
    })),
  };
}
