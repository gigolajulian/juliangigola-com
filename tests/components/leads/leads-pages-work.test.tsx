import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CONTENT } from "@/lib/content";

/* lib/flags/deskpages.ts, flipped per test. */
const flag = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/flags/deskpages", () => ({
  get DESK_PAGES() {
    return flag.on;
  },
}));

import { LeadsDesk } from "@/components/leads/desk";

/* The editor itself is tested in tests/components/admin; here it is a stand-in that keeps the props the desk gave it. */
const editor = vi.hoisted(() => ({ props: null as null | (Record<string, (...a: unknown[]) => void> & Record<string, unknown>) }));
vi.mock("@/components/admin/editor", () => ({
  AdminEditor: (p: NonNullable<typeof editor.props>) => {
    editor.props = p;
    return <nav aria-label="Editor sections" />;
  },
}));

const editorProps = {
  initial: { ...CONTENT, featured: Array(10).fill("x") },
  slugs: ["ghostlight"],
  categories: [],
  projects: [
    {
      slug: "ghostlight",
      name: "GHOSTLIGHT",
      images: Array(12).fill("/work/g.jpg"),
      cover: { src: "/work/ghostlight.jpg", color: "#080808", width: 4, height: 5 },
    },
  ],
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
} as never;
const pagesWork = { editorProps };
const call = (name: string, ...args: unknown[]) => act(() => editor.props![name](...args));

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
  editor.props = null;
  vi.restoreAllMocks();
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
    expect(await screen.findByRole("navigation", { name: "Editor sections" })).toBeTruthy();
    expect(editor.props!.layout).toBe("desk");
  });

  describe("the editor's API", () => {
    async function openPage() {
      flag.on = true;
      render(<LeadsDesk pagesWork={pagesWork} />);
      fireEvent.click(await screen.findByText("Pages and work"));
      await screen.findByRole("navigation", { name: "Editor sections" });
      return screen.getByLabelText("Projects and pages");
    }

    it("a row opens that project in the editor, and a page row opens that tab", async () => {
      const list = await openPage();
      fireEvent.click(within(list).getByText("GHOSTLIGHT"));
      expect(editor.props!.nav).toEqual({ view: "projects", opened: "ghostlight" });
      fireEvent.click(within(list).getByText("Pages"));
      fireEvent.click(within(list).getByText("Home"));
      expect(editor.props!.nav).toEqual({ view: "home" });
    });

    it("the selected row follows the editor's own moves", async () => {
      const list = await openPage();
      const row = () => within(list).getByText("GHOSTLIGHT").closest("li")!;
      const before = row().outerHTML;
      call("onNav", { view: "projects", opened: "ghostlight" });
      expect(row().outerHTML).not.toBe(before);
      expect(editor.props!.nav).toEqual({ view: "projects", opened: "ghostlight" });
    });

    it("marks a project with unpublished edits as a draft", async () => {
      const list = await openPage();
      expect(within(list).queryByText("Draft")).toBeNull();
      call("onDraft", { edited: ["ghostlight"] });
      expect(within(list).getByText("Draft")).toBeTruthy();
      call("onDraft", { edited: [] });
      expect(within(list).queryByText("Draft")).toBeNull();
    });

    it("asks before leaving with unpublished edits: cancel stays, OK leaves", async () => {
      const list = await openPage();
      const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
      call("onDirty", true);
      fireEvent.click(screen.getAllByText("Today")[0]);
      expect(ask).toHaveBeenCalledTimes(1);
      expect(String(ask.mock.calls[0][0])).toContain("Leave without publishing?");
      expect(screen.getByLabelText("Projects and pages")).toBe(list);
      ask.mockReturnValue(true);
      fireEvent.click(screen.getAllByText("Today")[0]);
      await waitFor(() => expect(screen.queryByLabelText("Projects and pages")).toBeNull());
    });

    it("leaves without asking when nothing is unpublished", async () => {
      await openPage();
      const ask = vi.spyOn(window, "confirm");
      call("onDirty", true);
      call("onDirty", false);
      fireEvent.click(screen.getAllByText("Today")[0]);
      expect(ask).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByLabelText("Projects and pages")).toBeNull());
    });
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
      const nav = await screen.findByRole("navigation", { name: "Editor sections", hidden: true });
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

    it("a tab tap from the pushed editor with unpublished edits asks first, and cancel keeps the editor", async () => {
      const { tabs } = await openEditor();
      await screen.findByRole("navigation", { name: "Editor sections", hidden: true });
      const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
      call("onDirty", true);
      fireEvent.click(within(tabs).getByRole("button", { name: /Today$/ }));
      expect(ask).toHaveBeenCalledTimes(1);
      expect(hidden(editorNav())).toBe(false);
      ask.mockReturnValue(true);
      fireEvent.click(within(tabs).getByRole("button", { name: /Today$/ }));
      await waitFor(() => expect(screen.queryByRole("navigation", { name: "Editor sections", hidden: true })).toBeNull());
    });

    it("a browser Back from the list past unpublished edits asks first, and cancel stays on the list", async () => {
      render(<LeadsDesk pagesWork={pagesWork} />);
      const tabs = await screen.findByRole("navigation", { name: "Desk" });
      fireEvent.click(within(tabs).getByRole("button", { name: /More$/ }));
      fireEvent.click(await screen.findByText("Pages and work"));
      await screen.findByRole("navigation", { name: "Editor sections", hidden: true });
      const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
      call("onDirty", true);
      act(() => {
        dispatchEvent(new PopStateEvent("popstate"));
      });
      expect(ask).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("heading", { level: 1, name: "Pages and work" })).toBeTruthy();
      // the cancelled Back put its history step back, so the next one asks again
      act(() => {
        dispatchEvent(new PopStateEvent("popstate"));
      });
      expect(ask).toHaveBeenCalledTimes(2);
      ask.mockReturnValue(true);
      act(() => {
        dispatchEvent(new PopStateEvent("popstate"));
      });
      await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "More" })).toBeTruthy());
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
