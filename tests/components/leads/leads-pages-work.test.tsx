import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

  it("on a phone, More opens the list and a row opens the editor, which stays mounted under the list", async () => {
    flag.on = true;
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ ...mm(q), matches: q.includes("max-width: 760px") })) as typeof window.matchMedia;
    try {
      render(<LeadsDesk pagesWork={pagesWork} />);
      const tabs = await screen.findByRole("navigation", { name: "Desk" });
      fireEvent.click(within(tabs).getByRole("button", { name: /More$/ }));
      fireEvent.click(await screen.findByText("Pages and work"));
      fireEvent.click(await screen.findByText("GHOSTLIGHT"));
      const editor = screen.getByRole("navigation", { name: "Editor sections", hidden: true });
      expect(editor.closest("[style*='display: none']")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Pages and work" }));
      // back on the list: the editor is hidden, not gone
      expect(screen.getByText("GHOSTLIGHT")).toBeTruthy();
      expect(editor.closest("[style*='display: none']")).not.toBeNull();
    } finally {
      window.matchMedia = mm;
    }
  });
});
