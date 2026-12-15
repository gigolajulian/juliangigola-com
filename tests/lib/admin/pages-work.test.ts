import { describe, expect, it } from "vitest";
import { pagesWorkList } from "@/lib/admin/pages-work";
import type { AdminEditorProps } from "@/components/admin/editor/props";
import { CONTENT } from "@/lib/content";

const project = (slug: string, images: number) =>
  ({ slug, name: slug.toUpperCase(), images: Array(images).fill("/x.jpg"), cover: { src: `/${slug}.jpg`, color: "#111" } }) as never;

describe("pagesWorkList", () => {
  it("lists a project with its frame count and whether the last build hides it, and the five pages", () => {
    const list = pagesWorkList({
      initial: { ...CONTENT, featured: ["a", "b"], clientsHome: [], sessions: [], testimonials: [], bookingUrl: null },
      projects: [project("a", 1), project("b", 12)],
      published: { hidden: ["b"] },
    } as unknown as AdminEditorProps);
    expect(list.projects).toEqual([
      { slug: "a", name: "A", cover: "/a.jpg", color: "#111", frames: 1, hidden: false },
      { slug: "b", name: "B", cover: "/b.jpg", color: "#111", frames: 12, hidden: true },
    ]);
    expect(list.pages.map((p) => [p.id, p.meta])).toEqual([
      ["home", "2 selected projects"],
      ["clients", "0 on the homepage"],
      ["sessions", "0 session types"],
      ["testimonials", "None yet"],
      ["contact", "No booking link"],
    ]);
  });
});
