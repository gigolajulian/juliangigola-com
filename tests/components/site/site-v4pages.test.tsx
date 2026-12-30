import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { CoverPage } from "@/components/cover/cover-page";
import { CampusSpots } from "@/components/booking/campus-spots";
import { ServiceBar } from "@/components/booking/service-bar";
import { ClientBar, ClientGrid } from "@/components/about/client-marks";
import { LogoBand } from "@/components/about/logo-band";
import { PageFoot } from "@/components/site/foot";
import { GOOGLE_REVIEW } from "@/lib/reviews";
import { ProjectViewer } from "@/components/portfolio/project-viewer";
import { Drift } from "@/components/portfolio/drift";
import { BOOK_ROWS, QUOTE_OPTS } from "@/lib/home/data";
import { ABOUT } from "@/components/home/book-online";
import type { CoverRelease } from "@/lib/work/cover-art-types";

const nav = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.path,
  useRouter: () => ({ push() {}, back() {} }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/cover/lightbox", () => ({ useLightbox: () => ({ show() {} }), Lightbox: () => null }));
if (!globalThis.CSS?.escape) vi.stubGlobal("CSS", { escape: (s: string) => s });

/* The inner-pages plan. s1, s2, a2, m2p, foot, next, c1, s4 and p3 are folded into the pages, so they are
   there from the server's first paint; view is still on trial (`?v4pages`) and do nothing without their key. */
const flag = (keys: string) => (document.documentElement.dataset.v4pages = keys);
// Every query matches but reduced motion: a desktop mouse with motion allowed.
const desktop = () =>
  vi
    .spyOn(window, "matchMedia")
    .mockImplementation(
      (q: string) => ({ matches: !q.includes("reduce)"), media: q, addEventListener() {}, removeEventListener() {} }) as never,
    );
// An observer that reports everything it watches on screen at once.
const onScreen = () =>
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private cb: IntersectionObserverCallback) {}
      observe(target: Element) {
        this.cb([{ target, isIntersecting: true } as IntersectionObserverEntry], this as never);
      }
      disconnect() {}
      unobserve() {}
    },
  );

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.v4pages;
  nav.path = "/";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (!globalThis.CSS?.escape) vi.stubGlobal("CSS", { escape: (s: string) => s });
  document.body.innerHTML = "";
});

const frame = (src: string) => ({ src, width: 800, height: 800, color: "#000", alt: "", thumb: src, side: null });
const releases: CoverRelease[] = [
  { slug: "one", title: "One", artist: "Ana", frames: [frame("/c/1.jpg")] },
  { slug: "two", title: "Two", artist: "Bo", frames: [frame("/c/2.jpg")] },
];

describe("CoverPage (c1)", () => {
  it("is in the server's first paint", () => {
    const html = renderToString(<CoverPage releases={releases} />);
    expect(html).toContain("Cover art</h1>");
    expect(html).toContain("2<!-- --> releases");
  });

  it("counts the releases and asks for cover art, with the onward link", () => {
    render(<CoverPage releases={releases} onwards={{ href: "/portfolio/video", name: "Video" }} />);
    expect(screen.getByRole("heading", { name: "Cover art" })).toBeTruthy();
    expect(screen.getByText(/^2 releases/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Inquire" }).getAttribute("href")).toBe("/contact/form?type=coverart&ref=Cover+art");
    expect(screen.getByRole("link", { name: "Up next: Video" }).getAttribute("href")).toBe("/portfolio/video");
  });
});

describe("CampusSpots (s4)", () => {
  const spots = [
    { name: "Sather Gate", note: "Early light.", src: "/a.jpg", alt: "Gate" },
    { name: "Memorial Glade", note: "Open lawn.", src: "/b.jpg", alt: "Glade" },
  ];

  it("is in the server's first paint, every spot with its photo", () => {
    const html = renderToString(<CampusSpots spots={spots} />);
    expect(html).toContain("Sather Gate");
    expect(html).toContain("Memorial Glade");
    expect(html.match(/class="s4-ph"/g)).toHaveLength(2);
  });

  it("numbers each spot and lights the row crossing the middle", () => {
    onScreen();
    const { container } = render(<CampusSpots spots={spots} />);
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["01 Sather Gate", "02 Memorial Glade"]);
    const rows = container.querySelectorAll(".s4-row");
    // both rows crossed in turn: the last one stays lit, with its photo
    expect(rows[1].hasAttribute("data-on")).toBe(true);
    expect(rows[0].hasAttribute("data-on")).toBe(false);
    expect(container.querySelectorAll(".s4-ph")[1].hasAttribute("data-on")).toBe(true);
  });
});

describe("ServiceBar (s1)", () => {
  const bar = <ServiceBar name="Portraits" rate="$450" label="Book portraits" href="#book" />;

  it("renders nothing on the server, where there is no <body> to mount on", () => {
    expect(renderToString(bar)).toBe("");
  });

  it("mounts the bar on <body>, linking to the page's booking", () => {
    render(bar);
    const link = screen.getByRole("link", { name: "Book portraits" });
    expect(link.getAttribute("href")).toBe("#book");
    expect(link.closest(".sv-bar")!.parentElement!.parentElement).toBe(document.body);
    expect(screen.getByText("$450")).toBeTruthy();
  });
});

describe("client marks", () => {
  it("name every client once, still in the grid and drifting in the bar", () => {
    const grid = render(<ClientGrid />).container;
    expect(screen.getAllByRole("img")).toHaveLength(10);
    expect(grid.querySelector(".lg-row")).toBeNull();
    cleanup();
    const bar = render(<ClientBar />).container;
    expect(screen.getAllByRole("img")).toHaveLength(10);
    expect(bar.querySelector(".lg-row")).toBeTruthy();
  });
});

describe("LogoBand (a2)", () => {
  it("is the plain line under reduced motion", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} }) as never,
    );
    const { container } = render(
      <LogoBand>
        <i>A</i>
        <i>B</i>
      </LogoBand>,
    );
    expect(container.querySelectorAll(".lg > i")).toHaveLength(2);
  });

  it("copies the marks to fill the line, hidden from readers, and takes them back on unmount", () => {
    desktop();
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(250);
    const fill: ResizeObserverCallback[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: ResizeObserverCallback) {
          fill.push(cb);
        }
        observe() {
          fill.forEach((f) => f([], this as never));
        }
        disconnect() {}
      },
    );
    const { container, unmount } = render(
      <LogoBand>
        <i>A</i>
        <i>B</i>
      </LogoBand>,
    );
    const marks = container.querySelectorAll(".lg > i");
    // ceil(250 / 100) + 1 = 4 sets of two
    expect(marks).toHaveLength(8);
    expect([...marks].filter((m) => m.getAttribute("aria-hidden") === "true")).toHaveLength(6);
    const track = container.querySelector(".lg")!;
    unmount();
    expect(track.children).toHaveLength(2);
  });
});

describe("PageFoot", () => {
  it("leaves a last block marked data-no-sink where it is", () => {
    desktop();
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(9000);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 100, bottom: 500, height: 400, width: 800 } as DOMRect);
    onScreen();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
    const sunk = (still: boolean) => {
      frames.length = 0;
      const { container } = render(
        <>
          <section {...(still ? { "data-no-sink": "" } : {})} />
          <PageFoot />
        </>,
      );
      frames.splice(0).forEach((f) => f(16));
      const on = container.querySelector("section")!.hasAttribute("data-v4-sink");
      cleanup();
      return on;
    };
    expect(sunk(false)).toBe(true);
    expect(sunk(true)).toBe(false);
  });

  it("lists the sessions, the inquiry types, the pages and the ways to reach me", () => {
    render(<PageFoot />);
    const nav = screen.getByRole("navigation", { name: "Footer" });
    for (const b of BOOK_ROWS) expect(screen.getByRole("link", { name: b.name }).getAttribute("href")).toBe(ABOUT[b.slug]);
    const types: Record<string, string> = {
      Music: "/contact/form?type=coverart",
      Fashion: "/contact/form?type=editorial",
      Commercial: "/contact/form?type=campaign",
      Weddings: "/contact/form",
    };
    for (const o of QUOTE_OPTS) expect(screen.getByRole("link", { name: o.name }).getAttribute("href")).toBe(types[o.name]);
    // foot.tsx keeps its own copy of the names: same rows, same order.
    expect(BOOK_ROWS.map((b) => nav.querySelector(`a[href="${ABOUT[b.slug]}"]`)?.textContent)).toEqual(BOOK_ROWS.map((b) => b.name));
    expect([...nav.querySelectorAll('a[href^="/contact/form"]')].map((a) => a.textContent)).toEqual(QUOTE_OPTS.map((o) => o.name));
    expect(nav.querySelector('a[href="mailto:hello@juliangigola.com"]')).toBeTruthy();
    expect(screen.getByRole("link", { name: "Leave a review" }).getAttribute("href")).toBe(GOOGLE_REVIEW);
    expect(screen.getByRole("link", { name: "Legal" }).getAttribute("href")).toBe("/legal");
    expect(document.body.textContent).toContain(`© ${new Date().getFullYear()} Julian Gigola`);
  });

  it("sends a brand's page to its own inquiry, not the sessions", () => {
    render(
      <>
        <section data-ask="/brand-inquiry" />
        <PageFoot />
      </>,
    );
    expect(screen.getByRole("link", { name: "Work with me" }).getAttribute("href")).toBe("/brand-inquiry");
  });

  it("says Book me off a project page and the same line on every visit to one", () => {
    render(<PageFoot />);
    expect(screen.getByRole("link", { name: "Book me" }).getAttribute("href")).toBe("/book");
    cleanup();
    nav.path = "/portfolio/paradox";
    const a = render(<PageFoot />)
      .container.querySelector(".v4f-phrase")!
      .getAttribute("aria-label");
    const b = render(<PageFoot />)
      .container.querySelectorAll(".v4f-phrase")[0]
      .getAttribute("aria-label");
    expect(a).toBe(b);
    expect(a).toBeTruthy();
  });
});

describe("ProjectViewer (view)", () => {
  const frames = [
    { s: "x", src: "/x/01.jpg", alt: "", wide: false, sq: false },
    { s: "x", src: "/x/02.jpg", alt: "", wide: false, sq: false },
  ];
  const page = () => {
    document.body.innerHTML = `<div id="p-project"><figure class="pj-big"><a href="/c">logo</a></figure><div class="pj-flow"><figure class="pj-r"></figure></div></div>`;
  };

  it("leaves the frames alone with the key off", () => {
    page();
    render(<ProjectViewer frames={frames} />);
    expect(document.querySelector(".pj-big")!.getAttribute("role")).toBeNull();
  });

  it("makes each frame a button that names its place, and undoes it on unmount", () => {
    page();
    flag("view");
    const { unmount } = render(<ProjectViewer frames={frames} />);
    const figs = document.querySelectorAll("#p-project figure");
    expect([...figs].map((f) => f.getAttribute("aria-label"))).toEqual(["Open frame 1 of 2", "Open frame 2 of 2"]);
    expect(figs[0].getAttribute("role")).toBe("button");
    unmount();
    expect(figs[0].getAttribute("role")).toBeNull();
  });

  it("feeds the Next stage's wipe on desktop", () => {
    document.body.innerHTML = `<div id="p-project"><a class="pj-next"></a></div>`;
    desktop();
    render(<ProjectViewer frames={frames} />);
    expect((document.querySelector(".pj-next") as HTMLElement).style.getPropertyValue("--in")).toMatch(/^\d\.\d{3}$/);
  });
});

// whenIdle (lib/when-idle.ts) runs its setup at once here, so the assert sees what the browser has once idle.
const idleNow = () => {
  vi.stubGlobal("requestIdleCallback", (fn: () => void) => (fn(), 1));
  vi.stubGlobal("cancelIdleCallback", () => {});
};

describe("Drift (p3)", () => {
  const grid = () => (document.body.innerHTML = `<div id="p-work"><div class="wgrid"><a class="wt"></a><a class="wt"></a></div></div>`);

  it("marks nothing where scroll timelines do not run", () => {
    grid();
    desktop();
    onScreen();
    vi.stubGlobal("CSS", { supports: () => false, escape: (s: string) => s });
    render(<Drift k="a" />);
    expect(document.querySelectorAll("[data-v4d]")).toHaveLength(0);
  });

  it("marks the tiles near the screen where scroll timelines run, and lags them on scroll", () => {
    grid();
    desktop();
    onScreen();
    vi.stubGlobal("CSS", { supports: () => true, escape: (s: string) => s });
    idleNow();
    render(<Drift k="a" />);
    expect(document.querySelectorAll(".wt[data-v4d]")).toHaveLength(2);
    fireEvent.scroll(window);
    expect(document.querySelector(".wgrid")!.hasAttribute("data-v4lag")).toBe(true);
  });
});
