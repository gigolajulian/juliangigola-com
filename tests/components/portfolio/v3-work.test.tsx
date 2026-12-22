import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { WorkIndex } from "@/components/portfolio/work";
import type { WorkPayload } from "@/components/portfolio/work-tiles";
import { CATEGORIES, PROJECTS, categoryLabel } from "@/lib/work/work";
import { filing } from "@/lib/work/lenses";
import { loadFlip } from "@/lib/motion/gsap-lazy";

const WORK: WorkPayload[] = PROJECTS.filter((p) => p.slug !== "realestate").map((p) => ({
  s: p.slug,
  n: p.name,
  d: p.categories.map(categoryLabel),
  c: p.credits.map((c) => (c.handle ? `@${c.handle}` : c.name)).join(" "),
  f: p.images.length,
  cover: p.cover.src,
}));
const CHIP = Object.fromEntries(CATEGORIES.map((c) => [c.slug, categoryLabel(c)]));

// The Wall is the default page (lib/flags/wall.ts); these cover the page under it, as `?wall=0` shows it.
describe("WorkIndex, the Wall off", () => {
  beforeEach(() => sessionStorage.setItem("jg-wall", "0"));
  afterEach(() => sessionStorage.removeItem("jg-wall"));

  it("links every project in the grid", () => {
    const { container } = render(<WorkIndex work={WORK} />);
    for (const w of WORK.slice(0, 5)) expect(container.querySelector(`a[href="/portfolio/${w.s}"]`)).toBeTruthy();
    expect(screen.getByRole("group", { name: "View" })).toBeTruthy();
  });

  it("a discipline chip narrows the grid", async () => {
    const { container } = render(<WorkIndex work={WORK} />);
    const d = WORK[0].d[0];
    const group = screen.getByRole("group", { name: "Filter by discipline" });
    const chip = [...group.querySelectorAll("button")].find((b) => b.textContent?.startsWith(d))!;
    fireEvent.click(chip);
    const outside = WORK.find((w) => !w.d.includes(d));
    expect(chip.getAttribute("aria-pressed")).toBe("true"); // the chip answers at once, the grid two frames later
    if (outside) await waitFor(() => expect(container.querySelector(`.wgrid:not(.wghost) a[href="/portfolio/${outside.s}"]`)).toBeNull());
  });

  it("search keeps the spaces typed, matches on the trimmed words, and Esc clears", () => {
    const { container } = render(<WorkIndex work={WORK} />);
    const input = screen.getByRole("searchbox", { name: /Search the work/ }) as HTMLInputElement;
    const two = WORK.find((w) => w.n.includes(" "))!;
    fireEvent.change(input, { target: { value: `${two.n.toLowerCase()} ` } });
    expect(input.value).toBe(`${two.n.toLowerCase()} `);
    expect(container.querySelector(`.wgrid a[href="/portfolio/${two.s}"]`)).toBeTruthy();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
  });

  it("the canvas is a view of its own, and `?view=canvas` opens on it", () => {
    const { unmount } = render(<WorkIndex work={WORK} />);
    const btn = screen.getByRole("button", { name: "Canvas view" });
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(location.search).toBe("?view=canvas");
    unmount();
    render(<WorkIndex work={WORK} />);
    expect(screen.getAllByRole("button", { name: "Canvas view" })[0].getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getAllByRole("button", { name: "Grid view" })[0]);
    expect(location.search).toBe("");
  });

  it("from the canvas, the Color button lands on Color when Color is the view under it", () => {
    render(<WorkIndex work={WORK} />);
    const pressed = (name: string) => screen.getAllByRole("button", { name })[0].getAttribute("aria-pressed");
    const click = (name: string) => fireEvent.click(screen.getAllByRole("button", { name })[0]);
    click("Color view");
    expect(pressed("Color view")).toBe("true");
    click("Canvas view");
    expect(pressed("Canvas view")).toBe("true");
    expect(pressed("Color view")).toBe("false");
    click("Color view");
    expect(pressed("Canvas view")).toBe("false");
    expect(pressed("Color view")).toBe("true");
    // Off again goes back to the view Color was opened from.
    click("Color view");
    expect(pressed("Grid view")).toBe("true");
  });
});

describe("WorkIndex, the Wall on (the default)", () => {
  /* jsdom has neither Element.scrollTo (the scroll spy keeps the lit room chip in view with it) nor element.animate
     (the grid fades its leaving covers out once GSAP Flip has loaded). Only here: other suites test the no-WAAPI path. */
  const own = { scrollTo: Element.prototype.scrollTo, animate: Element.prototype.animate };
  beforeAll(() => {
    Element.prototype.scrollTo ??= () => {};
    Element.prototype.animate ??= function () {
      return { finished: Promise.resolve(), cancel() {}, finish() {} } as never;
    };
  });
  afterAll(() => Object.assign(Element.prototype, own));
  beforeEach(() => sessionStorage.removeItem("jg-wall"));
  const slugs = (lens: string) => WORK.filter((w) => filing(w.s, []).lens === lens).map((w) => w.s);

  it("links every project, with the view buttons in the toolbar and the lens tabs under it", () => {
    const { container } = render(<WorkIndex work={WORK} chip={CHIP} />);
    for (const w of WORK.slice(0, 5)) expect(container.querySelector(`a[href="/portfolio/${w.s}"]`)).toBeTruthy();
    expect(within(container.querySelector<HTMLElement>(".wtools")!).getByRole("group", { name: "View" })).toBeTruthy();
    const tabs = screen.getByRole("group", { name: "Portfolio lens" });
    expect([...tabs.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["All137", "Editorial66", "Brands17", "Artists9", "People17", "Art28"]);
  });

  it("a lens tab narrows the grid to that lens", async () => {
    await loadFlip(); // as on CI, where Flip has loaded by the click: the leaving covers fade out in a ghost
    const { container } = render(<WorkIndex work={WORK} chip={CHIP} />);
    const tab = within(screen.getByRole("group", { name: "Portfolio lens" })).getByRole("button", { name: /^Brands/ });
    fireEvent.click(tab);
    expect(tab.getAttribute("aria-pressed")).toBe("true"); // the tab answers at once, the grid two frames later
    const only = WORK.find((w) => { const f = filing(w.s, []); return f.lens === "editorial" && !f.also; })!;
    const live = (s: string) => [...container.querySelectorAll(`#p-work a[href="/portfolio/${s}"]`)].filter((a) => !a.closest(".wghost"));
    await waitFor(() => expect(live(only.s)).toHaveLength(0));
    await waitFor(() => expect(slugs("brands").some((b) => live(b).length > 0)).toBe(true));
    expect(within(screen.getByRole("group", { name: "Rooms" })).getByRole("button", { name: /^Brand Campaigns/ })).toBeTruthy();
  });

  it("the canvas is a view of its own under the Wall too", () => {
    render(<WorkIndex work={WORK} chip={CHIP} />);
    const btn = screen.getAllByRole("button", { name: "Canvas view" })[0];
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(location.search).toBe("?view=canvas");
    fireEvent.click(screen.getAllByRole("button", { name: "Grid view" })[0]);
    expect(location.search).toBe("");
  });
});
