import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProjectView } from "@/components/portfolio/project";
import { spreadFor } from "@/lib/work/spreads";
import { PROJECTS } from "@/lib/work/work";

describe("ProjectView", () => {
  afterEach(() => {
    delete document.documentElement.dataset.ds;
    vi.unstubAllGlobals();
  });

  it("renders a real project with its credits and the next link", () => {
    const project = PROJECTS.find((p) => p.credits.length && p.images.length > 3)!;
    const next = PROJECTS.find((p) => p !== project)!;
    const { container } = render(
      <ProjectView project={project} next={{ href: `/portfolio/${next.slug}`, name: `Next: ${next.name}`, cover: next.images[0] }} />,
    );
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Credits" })).toBeTruthy();
    expect(container.querySelector(`a[href="/portfolio/${next.slug}"]`)).toBeTruthy();
    expect(container.querySelectorAll("img").length).toBeGreaterThanOrEqual(project.images.length);
  });

  const hrefs = (slug: string) => {
    const project = PROJECTS.find((p) => p.slug === slug)!;
    const { container } = render(<ProjectView project={project} />);
    return [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
  };

  it("offers the session next to Inquire on a bookable set, and nowhere else", () => {
    const portraits = PROJECTS.find((p) => p.categories.some((c) => c.slug === "portraits"))!;
    expect(hrefs(portraits.slug)).toContain("/book/portraits");
    expect(hrefs("nova")).not.toContain("/book/portraits");
  });

  it("keeps today's opening until the new one is switched on", () => {
    const valgur = PROJECTS.find((p) => p.slug === "valgur")!;
    const off = render(<ProjectView project={valgur} />).container;
    expect(off.querySelector(".pj-rack, [data-op]")).toBeNull();
    expect(off.querySelector(".pj-big img")!.getAttribute("src")).toContain("02.jpg");
    const on = render(<ProjectView project={valgur} open />).container;
    expect(on.querySelectorAll(".pj-big")).toHaveLength(1);
    expect(on.querySelector(".pj-big img")!.getAttribute("src")).toContain("06.jpg");
  });

  // The tall window's "one fewer" is drawn by CSS (data-n), so the text holds the true total once.
  it("says the frame count once as text", () => {
    const lithe = PROJECTS.find((p) => p.slug === "lithe")!;
    const { container } = render(<ProjectView project={lithe} />);
    const line = container.querySelector(".pj-row p")!;
    expect(line.textContent!.match(/\d+/g)).toEqual([String(lithe.images.length)]);
    expect(line.querySelector(".pj-ct.tall")!.getAttribute("data-n")).toBe(String(lithe.images.length - 1));
  });

  it("pre-tags the commission form for Automotive and Places", () => {
    for (const slug of ["automotive", "places"]) expect(hrefs(slug).some((h) => h?.includes("type=campaign"))).toBe(true);
  });

  it("gives a page without spreads the phone's bar too, counting its frames", () => {
    const diesel = PROJECTS.find((p) => p.slug === "diesel")!;
    expect(spreadFor(diesel.slug, diesel.images.length)).toBeNull();
    document.documentElement.dataset.ds = ""; // the head script sets it on the site
    render(<ProjectView project={diesel} />);
    const bar = screen.getByRole("region", { name: "Frame count and inquire" });
    expect(bar.textContent).toContain(`/ 0${diesel.images.length}`);
    expect(bar.querySelector('a[href^="/contact/form"]')).toBeTruthy();
  });

  it("steps the phone's bar out at the closing ask when no project follows", () => {
    const watched: Element[] = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe = (e: Element) => watched.push(e);
        disconnect() {}
        unobserve() {}
      },
    );
    document.documentElement.dataset.ds = "";
    const { container } = render(<ProjectView project={PROJECTS.find((p) => p.slug === "weddings") ?? PROJECTS[0]} />);
    expect(watched).toContain(container.querySelector(".pj-ask"));
  });
});
