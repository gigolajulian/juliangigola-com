import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import * as about from "@/app/about/page";
import * as bts from "@/app/bts/page";
import * as contact from "@/app/contact/page";
import * as commission from "@/app/contact/form/page";
import * as brandInquiry from "@/app/brand-inquiry/page";
import * as legal from "@/app/legal/page";
import * as notFound from "@/app/not-found";
import * as home from "@/app/page";
import * as portfolio from "@/app/portfolio/(index)/page";
import * as video from "@/app/portfolio/(index)/video/page";
import * as layout from "@/app/layout";
import { CATEGORIES, PROJECTS, WITH_BTS, categoryLabel, titleCase } from "@/lib/work/work";
import { DISCIPLINES } from "@/lib/work/disciplines";
import { MOTION_SEO } from "@/lib/og/seo";
import { CONTENT } from "@/lib/content";
import { HOME_DATA } from "@/lib/home/server";
import ORDER from "@/lib/work/portfolio-order.json";

/* The big client views are stand-ins that keep their props, so the page's
   own work (which projects, in which order, which frames) is what is checked. */
const { got, keep } = vi.hoisted(() => {
  const got: Record<string, unknown> = {};
  const keep = (name: string) =>
    Object.assign(
      (props: Record<string, unknown>) => {
        got[name] = props;
        return <div data-testid={name}>{props.children as React.ReactNode}</div>;
      },
      { displayName: name },
    );
  return { got, keep };
});
vi.mock("@/components/portfolio/work", () => ({ WorkIndex: keep("WorkIndex") }));
vi.mock("@/components/home/home", () => ({ Home: keep("Home") }));
vi.mock("@/components/portfolio/video", () => ({ VideoIndex: keep("VideoIndex") }));
vi.mock("@/components/about/about", () => ({ About: keep("About") }));
vi.mock("@/components/contact/brand-inquiry", () => ({ BrandInquiry: keep("BrandInquiry") }));
vi.mock("@/components/contact/inquire", () => ({ Contact: keep("Contact"), CommissionForm: keep("CommissionForm") }));
// next/font is compiled by Next; outside it the loader is only a class name.
vi.mock("next/font/local", () => ({ default: () => ({ variable: "font", className: "font" }) }));

beforeAll(() => {
  // jsdom has no Web Animations API (the 404's drift wall).
  Element.prototype.animate = vi.fn(() => ({
    pause() {},
    play() {},
    cancel() {},
    updatePlaybackRate() {},
    currentTime: 0,
    playState: "paused",
    effect: { getComputedTiming: () => ({ progress: 0 }) },
  })) as never;
});

const og = (title: string) => ({ openGraph: { title: `${title} | Julian Gigola` }, twitter: { title: `${title} | Julian Gigola` } });

describe("static page metadata", () => {
  it.each([
    ["about", about.metadata, { absolute: "About Julian Gigola | Photographer, SF Bay Area" }, "/about", "About"],
    ["bts", bts.metadata, "Behind the scenes", "/bts", null],
    ["contact", contact.metadata, "Inquire", "/contact", "Inquire"],
    ["contact/form", commission.metadata, "Commissions", "/contact/form", "Commissions"],
    ["brand-inquiry", brandInquiry.metadata, "Brand campaign inquiry", "/brand-inquiry", "Brand campaign inquiry"],
    ["legal", legal.metadata, "Legal", "/legal", "Terms and privacy"],
    ["portfolio", portfolio.metadata, "Photography Portfolio, San Francisco Bay Area", "/portfolio", "Portfolio"],
    ["video", video.metadata, MOTION_SEO.title, "/portfolio/video", "Video"],
  ])("%s claims its title, canonical and share text", (_, m, title, canonical, share) => {
    expect(m.title).toEqual(title);
    expect(m.description).toBeTruthy();
    expect(m.alternates?.canonical).toBe(canonical);
    if (share) expect(m).toMatchObject(og(share));
  });

  it("keeps the 404 out of the index", () => {
    expect(notFound.metadata).toMatchObject({ robots: { index: false, follow: true }, alternates: { canonical: null } });
    expect(home.metadata).toMatchObject(og("Photographer and creative director"));
  });

  it("frames every page title with the site name at the root", () => {
    expect(layout.metadata.title).toMatchObject({ template: "%s | Julian Gigola" });
    expect(layout.metadata.alternates?.canonical).toBe("/");
    expect(layout.metadata.metadataBase?.toString()).toMatch(/^https:\/\/juliangigola\.com/);
    expect(layout.viewport).toMatchObject({ width: "device-width", viewportFit: "cover" });
    expect(layout.viewport.themeColor).toEqual([
      { media: "(prefers-color-scheme: light)", color: "#ffffff" },
      { media: "(prefers-color-scheme: dark)", color: "#000000" },
    ]);
  });
});

describe("page bodies", () => {
  it("about, contact, commissions and video hand off to their views", () => {
    render(<about.default />);
    render(<contact.default />);
    render(<commission.default />);
    render(<video.default />);
    for (const id of ["About", "Contact", "CommissionForm", "VideoIndex"]) expect(screen.getByTestId(id)).toBeTruthy();
    expect((got.VideoIndex as { videos: unknown }).videos).toBe(CONTENT.videos);
  });

  it("legal sets the terms and the privacy policy on one page", () => {
    render(<legal.default />);
    expect(screen.getAllByRole("heading").length).toBeGreaterThan(1);
    expect(document.body.textContent).toMatch(/privacy/i);
  });

  it("bts lists every shoot with BTS, numbered, each linking to its project", () => {
    render(<bts.default />);
    expect(screen.getByRole("heading", { level: 1, name: "Behind the scenes" })).toBeTruthy();
    const rows = screen.getAllByRole("heading", { level: 2 });
    expect(rows.map((h) => h.textContent)).toEqual(WITH_BTS.map((p) => titleCase(p.headline ?? p.name)));
    const first = document.getElementById(WITH_BTS[0].slug)!;
    expect(within(first).getByRole("link", { name: "See the shoot" }).getAttribute("href")).toBe(`/portfolio/${WITH_BTS[0].slug}`);
  });

  it("the 404 offers four disciplines and the two asks", async () => {
    render(<notFound.default />);
    // the scene loads through next/dynamic (components/site/not-found-lazy.tsx)
    expect(await screen.findByRole("heading", { name: "This frame never made the edit." })).toBeTruthy();
    const list = within(document.querySelector(".nf-list ol") as HTMLElement).getAllByRole("link");
    const discs = DISCIPLINES.filter((d) => d.href.startsWith("/portfolio")).slice(0, 4);
    expect(list.map((a) => a.getAttribute("href"))).toEqual([...discs.map((d) => d.href), "/#sessions", "/contact/form"]);
    expect(document.body.textContent).toContain(`© ${new Date().getFullYear()} Julian Gigola`);
  });
});

describe("/portfolio", () => {
  type Work = {
    work: { s: string; cover: string }[];
    chip: Record<string, string>;
    frames: Record<string, { src: string; back?: { src: string } }[]>;
  };
  const props = () => (render(<portfolio.default />), got.WorkIndex as Work);

  it("lists every project but real estate, in Julian's order first", () => {
    const { work } = props();
    const slugs = work.map((w) => w.s);
    expect(slugs).not.toContain("realestate");
    expect(new Set(slugs)).toEqual(new Set(PROJECTS.filter((p) => p.slug !== "realestate").map((p) => p.slug)));
    const known = slugs.filter((s) => ORDER.includes(s));
    expect(known).toEqual(ORDER.filter((s) => known.includes(s)));
    expect(slugs.slice(0, known.length)).toEqual(known);
  });

  it("names a chip for each discipline; cover art is its own page, not frames here", () => {
    const { chip, frames } = props();
    expect(frames.coverart).toBeUndefined();
    for (const c of CATEGORIES) expect(chip[c.slug]).toBe(categoryLabel(c));
    for (const list of Object.values(frames)) for (const f of list) expect(f.src).not.toMatch(/-b\.\w+$/);
    for (const list of Object.values(frames))
      for (const f of list) if (f.back) expect(f.back.src).toBe(f.src.replace(/-a(\.\w+)$/, "-b$1"));
  });
});

describe("/", () => {
  it("renders the v4 home with the server's data", () => {
    render(home.default());
    expect((got.Home as { data: unknown }).data).toBe(HOME_DATA);
  });
});
