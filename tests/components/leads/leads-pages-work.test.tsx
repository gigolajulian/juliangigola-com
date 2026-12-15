import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AdminEditor } from "@/components/admin/editor";
import { CONTENT } from "@/lib/content";

/* lib/flags/deskpages.ts, flipped per test. */
const flag = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/flags/deskpages", () => ({
  get DESK_PAGES() {
    return flag.on;
  },
}));

import { LeadsDesk } from "@/components/leads/desk";

const editorProps = {
  initial: CONTENT,
  slugs: ["ghostlight"],
  categories: [{ slug: "editorial", name: "Editorial", group: "Work" }],
  projects: [],
  categoryLinks: [],
  initialTrash: [],
  published: {
    hidden: [],
    unlisted: [],
    categories: {},
    frames: {},
    credits: {},
    copy: {},
    slugs: {},
    spreads: {},
    order: [],
    covers: {},
    avatars: {},
    bts: {},
  },
  releases: [],
  releaseLimit: 10,
  heroChoices: [],
  clients: [],
};
const pagesWork = {
  projects: [{ slug: "ghostlight", name: "GHOSTLIGHT", cover: "/work/ghostlight.jpg", color: "#080808", frames: 12, hidden: false }],
  pages: [{ id: "home" as const, label: "Home", meta: "10 selected projects" }],
  editor: <AdminEditor {...editorProps} />,
};

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      Promise.resolve(
        url.includes("/api/admin")
          ? Response.json({ error: "Not authorized." }, { status: 401 })
          : Response.json(
              url.includes("templates") ? { templates: [] } : url.includes("traffic") ? { visits: 0, days: [] } : { leads: [] },
            ),
      ),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  flag.on = false;
});

describe("LeadsDesk, Pages and work", () => {
  it("with the flag off keeps the nav entry as a link to /admin and draws no page of its own", async () => {
    render(<LeadsDesk pagesWork={pagesWork} />);
    const link = (await screen.findByText("Pages and work")).closest("a");
    expect(link?.getAttribute("href")).toBe("/admin");
    expect(screen.queryByRole("navigation", { name: "Editor sections" })).toBeNull();
  });

  it("with the flag on, the Setup entry opens the list and the editor", async () => {
    flag.on = true;
    render(<LeadsDesk pagesWork={pagesWork} />);
    const entry = await screen.findByText("Pages and work");
    expect(entry.closest("a")).toBeNull();
    fireEvent.click(entry);
    expect(await screen.findByRole("heading", { level: 1, name: "Pages and work" })).toBeTruthy();
    const list = screen.getByLabelText("Projects and pages");
    expect(within(list).getByText("GHOSTLIGHT")).toBeTruthy();
    expect(within(list).getByText("12 frames · Live")).toBeTruthy();
    fireEvent.click(within(list).getByText("Pages"));
    expect(within(list).getByText("10 selected projects")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Editor sections" })).toBeTruthy();
  });

  describe("on a phone", () => {
    const mm = window.matchMedia;
    beforeEach(() => {
      flag.on = true;
      window.matchMedia = ((q: string) => ({ ...mm(q), matches: q.includes("max-width: 760px") })) as typeof window.matchMedia;
    });
    afterEach(() => {
      window.matchMedia = mm;
    });

    // the layers EdgeBack moves and dims, and the ones it hides while something is pushed
    const layers = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>("[style*='position: absolute'][style*='inset: 0']")];
    const dirty = (c: HTMLElement) =>
      layers(c).filter((el) =>
        /translate|^[1-9.]/.test(el.style.transform + (el.style.background.includes("0, 0, 0") ? el.style.opacity : "")),
      );
    const editorNav = () => screen.getByRole("navigation", { name: "Editor sections", hidden: true });
    const hidden = (el: HTMLElement) => el.closest("[style*='display: none']") !== null;

    async function openEditor() {
      const view = render(<LeadsDesk pagesWork={pagesWork} />);
      const tabs = await screen.findByRole("navigation", { name: "Desk" });
      fireEvent.click(within(tabs).getByRole("button", { name: /More$/ }));
      fireEvent.click(await screen.findByText("Pages and work"));
      fireEvent.click(await screen.findByText("GHOSTLIGHT"));
      return { ...view, tabs };
    }

    it("More > Pages and work > a row pushes the editor over the list, and back pops to the list with the editor kept", async () => {
      await openEditor();
      // pushed: the editor is up and the list page is covered
      await waitFor(() => expect(screen.queryByText("GHOSTLIGHT")).toBeNull());
      const nav = editorNav();
      expect(hidden(nav)).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "Pages and work" }));
      // back: the list returns, the editor is hidden, not gone
      await waitFor(() => expect(screen.getByText("GHOSTLIGHT")).toBeTruthy());
      await waitFor(() => expect(hidden(editorNav())).toBe(true));
      expect(editorNav()).toBe(nav);
    });

    it("a browser Back from the editor returns to the list, not to More", async () => {
      await openEditor();
      await waitFor(() => expect(screen.queryByText("GHOSTLIGHT")).toBeNull());
      act(() => {
        dispatchEvent(new PopStateEvent("popstate"));
      });
      await waitFor(() => expect(screen.getByText("GHOSTLIGHT")).toBeTruthy());
      expect(screen.getByRole("heading", { level: 1, name: "Pages and work" })).toBeTruthy();
    });

    it("a tab tap from the pushed editor leaves no transform or dim on any layer, and nothing pushed", async () => {
      const { container, tabs } = await openEditor();
      await waitFor(() => expect(dirty(container).length).toBeGreaterThan(0));
      fireEvent.click(within(tabs).getByRole("button", { name: /Today$/ }));
      await waitFor(() => expect(dirty(container)).toHaveLength(0));
      // depth 0: no page below is hidden behind a push
      expect(layers(container).filter((el) => el.hasAttribute("aria-hidden"))).toHaveLength(0);
    });

    it("a tab tap from the pushed list leaves no transform or dim on any layer", async () => {
      const view = render(<LeadsDesk pagesWork={pagesWork} />);
      const tabs = await screen.findByRole("navigation", { name: "Desk" });
      fireEvent.click(within(tabs).getByRole("button", { name: /More$/ }));
      fireEvent.click(await screen.findByText("Pages and work"));
      await waitFor(() => expect(dirty(view.container).length).toBeGreaterThan(0));
      fireEvent.click(within(tabs).getByRole("button", { name: /Today$/ }));
      await waitFor(() => expect(dirty(view.container)).toHaveLength(0));
      expect(layers(view.container).filter((el) => el.hasAttribute("aria-hidden"))).toHaveLength(0);
    });
  });
});
