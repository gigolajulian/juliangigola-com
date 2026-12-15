import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { AdminPreview } from "@/components/admin/admin-preview";
import type { SiteContent } from "@/lib/content";
import type { AdminProject } from "@/components/admin/editor/props";

const draft = {
  responseTime: "within a day",
  bookingUrl: null,
  featured: ["ghost"],
  sessions: [{ slug: "portraits", name: "Portraits", from: null }],
  testimonials: [],
} as unknown as SiteContent;

describe("AdminPreview", () => {
  it("names missing slugs and summarises the draft", () => {
    render(<AdminPreview draft={draft} projects={[]} hidden={new Set()} />);
    expect(screen.getByText(/No project called "ghost"/)).toBeTruthy();
    expect(screen.getByText("Sessions: 1")).toBeTruthy();
    expect(screen.getByText("On request")).toBeTruthy();
    expect(screen.getByText(/Replies within a day\./)).toBeTruthy();
    expect(screen.getByText(/None\. The section is left out/)).toBeTruthy();
  });

  const frame = (n: number) => ({ src: `/work/a/${n}.jpg`, width: 4, height: 5, color: "#111" });
  const project = {
    slug: "a",
    name: "Alpha",
    category: "Editorial",
    categorySlug: "editorial",
    images: [1, 2].map((n) => `/work/a/${n}.jpg`),
    frames: [1, 2].map(frame),
    cover: frame(1),
  } as unknown as AdminProject;

  it("shows the open project's frames in the draft order, first as the cover", () => {
    render(
      <AdminPreview
        draft={draft}
        projects={[project]}
        hidden={new Set(["a"])}
        view="projects"
        opened="a"
        frames={{ a: ["/work/a/2.jpg", "/work/a/1.jpg", "/work/a/3.jpg"] }}
      />,
    );
    expect(screen.getByText("Project: Alpha")).toBeTruthy();
    expect(screen.getByText("Editorial · 3 frames · hidden")).toBeTruthy();
    expect(screen.getByText("Cover")).toBeTruthy();
    expect(screen.getByText("Preview: the draft, not the live site")).toBeTruthy();
    expect(screen.queryByText("Sessions: 1")).toBeNull();
  });

  it("shows only the block for the open page tab", () => {
    render(<AdminPreview draft={draft} projects={[]} hidden={new Set()} view="sessions" />);
    expect(screen.getByText("Sessions: 1")).toBeTruthy();
    expect(screen.queryByText("Contact")).toBeNull();
  });

  it("lists an open discipline's visible projects", () => {
    const b = { ...project, slug: "b", name: "Beta" } as AdminProject;
    render(
      <AdminPreview
        draft={draft}
        projects={[project, b]}
        hidden={new Set(["a"])}
        view="disciplines"
        discipline={{ slug: "editorial", name: "Editorial" }}
      />,
    );
    expect(screen.getByText("Editorial: 1")).toBeTruthy();
    expect(screen.getByText("Beta")).toBeTruthy();
    expect(screen.queryByText("Alpha")).toBeNull();
  });
});
