import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { AdminEditor } from "@/components/admin/editor";
import { CONTENT } from "@/lib/content";
import type { AdminProject } from "@/components/admin/editor/props";

const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 }));

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockClear();
  window.localStorage.clear();
});

const frame = { src: "/work/x/01.jpg", width: 100, height: 150, color: "#111" };
const project = (slug: string, name: string): AdminProject => ({
  slug,
  origin: slug,
  name,
  category: "Editorial",
  categorySlug: "editorial",
  images: [frame.src],
  frames: [frame],
  cover: frame,
  intent: null,
  title: name,
  added: false,
  credits: [],
});

const props = {
  initial: CONTENT,
  slugs: [],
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
    slugs: {}, spreads: {},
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

describe("AdminEditor", () => {
  it("renders the sitemap, the tabs and, once the pass-through refuses, the sign-in note, with no token box", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Not authorized." }, { status: 401 })));
    render(<AdminEditor {...props} />);
    // Not before the answer: a signed-in visit never flashes it.
    expect(screen.queryByRole("button", { name: "Sign in again" })).toBeNull();
    expect(screen.getByRole("complementary", { name: "Site map" })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Editor sections" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Sign in again" })).toBeTruthy();
    expect(screen.queryByLabelText("GitHub token")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("switches tabs", () => {
    render(<AdminEditor {...props} />);
    const tab = screen.getByRole("button", { name: "Motion" });
    fireEvent.click(tab);
    expect(tab.getAttribute("aria-current")).toBe("true");
  });

  it("has no Leads, Inbox, Traffic or SEO tabs, and opens the site map and preview as sheets", () => {
    render(<AdminEditor {...props} />);
    for (const gone of ["Leads", "Inbox", "Traffic", "SEO"]) expect(screen.queryByRole("button", { name: gone })).toBeNull();
    expect(screen.getByRole("complementary", { name: "Preview" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByRole("complementary", { name: "Preview" }).className).toContain("compact:fixed");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("complementary", { name: "Preview" }).className).not.toContain("compact:fixed");
    // Motion has nothing on the site to show: no Preview column, no button.
    fireEvent.click(screen.getByRole("button", { name: "Motion" }));
    expect(screen.queryByRole("complementary", { name: "Preview" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
  });

  it("reads the repo through the site's pass-through, and says so when the Worker has no GitHub token", async () => {
    const fetch = vi.fn(async () => Response.json({ message: "This build has no GITHUB_TOKEN." }, { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    render(<AdminEditor {...props} />);
    // the editor's first render takes about a second on a busy machine, the default limit
    expect(await screen.findByText(/no GITHUB_TOKEN/, {}, { timeout: 5000 })).toBeTruthy();
    expect(fetch.mock.calls.some((c) => String((c as unknown[])[0]).includes("/api/admin/github/contents/"))).toBe(true);
    vi.unstubAllGlobals();
  }, 10_000);

  describe("embedded in the Leads desk", () => {
    const withProject = { ...props, slugs: ["valgur"], projects: [project("valgur", "VALGUR")] };

    it("goes where the nav prop says, and follows it when it changes", async () => {
      // jsdom has no scrollIntoView: an opened row scrolls to itself.
      Element.prototype.scrollIntoView = vi.fn();
      const { rerender } = render(<AdminEditor {...withProject} nav={{ view: "projects", opened: "valgur" }} />);
      await act(async () => {});
      expect(screen.getByRole("button", { name: "Projects" }).getAttribute("aria-current")).toBe("true");
      expect(document.querySelector("#admin-row-valgur [aria-expanded='true']")).toBeTruthy();
      rerender(<AdminEditor {...withProject} nav={{ view: "contact" }} />);
      await act(async () => {});
      expect(screen.getByRole("button", { name: "Contact" }).getAttribute("aria-current")).toBe("true");
    });

    it("reports its own moves through onNav, not its first state", async () => {
      const onNav = vi.fn();
      render(<AdminEditor {...withProject} onNav={onNav} />);
      await act(async () => {});
      expect(onNav).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Motion" }));
      expect(onNav).toHaveBeenLastCalledWith({ view: "video", opened: null });
      fireEvent.click(screen.getByRole("button", { name: "Projects" }));
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      expect(onNav).toHaveBeenLastCalledWith({ view: "projects", opened: "valgur" });
    });

    it("tells the host when something is unpublished, and which project", async () => {
      const onDirty = vi.fn();
      const onDraft = vi.fn();
      render(<AdminEditor {...withProject} onDirty={onDirty} onDraft={onDraft} />);
      await act(async () => {});
      expect(onDirty).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Contact" }));
      fireEvent.change(screen.getByPlaceholderText("within 24 hours"), { target: { value: "same day" } });
      expect(onDirty).toHaveBeenLastCalledWith(true);
      expect(onDraft).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Projects" }));
      fireEvent.click(screen.getByRole("button", { name: "Hide" }));
      expect(onDraft).toHaveBeenLastCalledWith({ edited: ["valgur"] });
    });

    it("takes the compact layout at any width with layout=desk", () => {
      const { container, rerender } = render(<AdminEditor {...props} />);
      expect(container.querySelector("[data-editor-desk]")).toBeNull();
      rerender(<AdminEditor {...props} layout="desk" />);
      expect(container.querySelector("[data-editor-desk]")).toBeTruthy();
    });
  });
});
