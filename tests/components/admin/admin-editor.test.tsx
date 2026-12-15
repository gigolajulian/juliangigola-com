import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AdminEditor } from "@/components/admin/editor";
import { CONTENT } from "@/lib/content";

const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 }));

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockClear();
  window.localStorage.clear();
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
    expect(screen.getByRole("complementary", { name: "Preview" }).className).toContain("max-xl:fixed");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("complementary", { name: "Preview" }).className).not.toContain("max-xl:fixed");
    // Motion has nothing on the site to show: no Preview column, no button.
    fireEvent.click(screen.getByRole("button", { name: "Motion" }));
    expect(screen.queryByRole("complementary", { name: "Preview" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
  });

  it("reads the repo through the site's pass-through, and says so when the Worker has no GitHub token", async () => {
    const fetch = vi.fn(async () => Response.json({ message: "This build has no GITHUB_TOKEN." }, { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    render(<AdminEditor {...props} />);
    expect(await screen.findByText(/no GITHUB_TOKEN/)).toBeTruthy();
    expect(fetch.mock.calls.some((c) => String((c as unknown[])[0]).includes("/api/admin/github/contents/"))).toBe(true);
    vi.unstubAllGlobals();
  });
});
