import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LeadsDesk } from "@/components/leads/desk";

/* lib/flags/leadsios.ts, flipped per test: these tests are the earlier phone layout, so it starts off. */
const ios = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/flags/leadsios", () => ({
  get LEADS_IOS() {
    return ios.on;
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  ios.on = false;
});

const iso = new Date().toISOString();
const lead = {
  id: "a",
  email: "ana@x.com",
  name: "Ana",
  stage: "Inquiry",
  stageAt: iso,
  firstAt: iso,
  lastAt: iso,
  unread: true,
  snippet: "Hi",
};

describe("LeadsDesk", () => {
  it("opens on Today with the lead under Your move, and Leads switches to the list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          new Response(
            JSON.stringify(
              url.includes("templates") ? { templates: [] } : url.includes("traffic") ? { visits: 0, days: [] } : { leads: [lead] },
            ),
            { status: 200 },
          ),
        ),
      ),
    );
    render(<LeadsDesk />);
    expect(await screen.findByRole("heading", { level: 1, name: "Today" })).toBeTruthy();
    expect((await screen.findAllByText("Ana")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByText("Leads")[0]);
    expect(await screen.findByRole("heading", { level: 1, name: "Leads" })).toBeTruthy();
    expect((await screen.findAllByText("Ana")).length).toBeGreaterThan(0);
    expect(screen.getByText(/Your move/)).toBeTruthy();
  });

  it("shows an Instagram lead on Today while the Leads list is on Website", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          Response.json(
            url.includes("templates")
              ? { templates: [] }
              : url.includes("traffic")
                ? { visits: 0, days: [] }
                : { leads: [{ ...lead, id: "ig", email: "ig@x.com", name: "Igor", dm: "instagram" }] },
          ),
        ),
      ),
    );
    render(<LeadsDesk />);
    expect((await screen.findAllByText("Igor")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByText("Leads")[0]);
    expect(await screen.findByRole("heading", { level: 1, name: "Leads" })).toBeTruthy();
    expect(screen.queryByText("Igor")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Instagram" }));
    expect((await screen.findAllByText("Igor")).length).toBeGreaterThan(0);
  });

  it("moves a lead to the stage the LEADS app's right-click asks for, and ignores what is not a stage", async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === "PATCH"
          ? Response.json({ lead: { ...lead, stage: "Quoted", events: [] } })
          : Response.json(
              url.includes("templates") ? { templates: [] } : url.includes("traffic") ? { visits: 0, days: [] } : { leads: [lead] },
            ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<LeadsDesk />);
    expect((await screen.findAllByText("Ana")).length).toBeGreaterThan(0);
    const patches = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");
    act(() => {
      dispatchEvent(new CustomEvent("leads:stage", { detail: { id: "a", stage: "Nonsense" } }));
      dispatchEvent(new CustomEvent("leads:stage", { detail: { id: "nobody", stage: "Quoted" } }));
      dispatchEvent(new CustomEvent("leads:stage", { detail: { id: "a", stage: "Inquiry" } }));
    });
    expect(patches()).toHaveLength(0);
    act(() => {
      dispatchEvent(new CustomEvent("leads:stage", { detail: { id: "a", stage: "Quoted" } }));
    });
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(JSON.parse(String(patches()[0][1]!.body))).toMatchObject({ id: "a", stage: "Quoted" });
  });

  it("moves a lead asked for the moment the list is in", async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === "PATCH"
          ? Response.json({ lead: { ...lead, stage: "Quoted", events: [] } })
          : Response.json(
              url.includes("templates") ? { templates: [] } : url.includes("traffic") ? { visits: 0, days: [] } : { leads: [lead] },
            ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    // In the same turn as the change to the page, before anything React has left for later.
    const seen = new MutationObserver(() => {
      if (!screen.queryAllByText("Ana").length) return;
      seen.disconnect();
      dispatchEvent(new CustomEvent("leads:stage", { detail: { id: "a", stage: "Quoted" } }));
    });
    seen.observe(document.body, { childList: true, subtree: true, characterData: true });
    render(<LeadsDesk />);
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1));
  });

  it("says which parts of Today did not load instead of showing them empty", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(url === "/api/leads" ? Response.json({ leads: [lead] }) : Response.json({ error: "Down." }, { status: 500 })),
      ),
    );
    render(<LeadsDesk />);
    expect(await screen.findByText("Couldn't load overdue invoices.")).toBeTruthy();
    expect(await screen.findByText(/Owed did not load/)).toBeTruthy();
  });

  it("opens the lead a tapped notification names, even before the list has it, and keeps it", async () => {
    const sw = new EventTarget();
    Object.defineProperty(navigator, "serviceWorker", { value: sw, configurable: true });
    const fetchMock = vi.fn((url: string, init?: RequestInit) =>
      Promise.resolve(
        Response.json(
          url.includes("templates")
            ? { templates: [] }
            : url.includes("traffic")
              ? { visits: 0, days: [] }
              : url.includes("?id=new") || init?.method === "PATCH"
              ? { lead: { ...lead, id: undefined, email: "new@x.com", name: "Noor", events: [] } }
              : { leads: [lead] },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    history.replaceState(null, "", "/admin/leads?lead=new");
    render(<LeadsDesk />);
    expect((await screen.findAllByRole("heading", { name: "Noor" })).length).toBeGreaterThan(0);
    expect(location.search).toBe("");
    // The list still lacks Noor: another load must not close her page under him.
    const lists = () => fetchMock.mock.calls.filter(([u]) => u === "/api/leads").length;
    const before = lists();
    vi.stubGlobal("confirm", vi.fn(() => false));
    act(() => void sw.dispatchEvent(new MessageEvent("message", { data: { lead: "a" } })));
    await waitFor(() => expect(window.confirm).toHaveBeenCalled());
    expect(lists()).toBeGreaterThan(before);
    expect(screen.getAllByRole("heading", { name: "Noor" }).length).toBeGreaterThan(0);
  });

  it("asks before a notification leaves a lead that has only just come up", async () => {
    const sw = new EventTarget();
    Object.defineProperty(navigator, "serviceWorker", { value: sw, configurable: true });
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) =>
        Promise.resolve(
          Response.json(
            url.includes("templates")
              ? { templates: [] }
              : url.includes("traffic")
                ? { visits: 0, days: [] }
                : url.includes("?id=new") || init?.method === "PATCH"
                  ? { lead: { ...lead, id: undefined, email: "new@x.com", name: "Noor", events: [] } }
                  : { leads: [lead] },
          ),
        ),
      ),
    );
    vi.stubGlobal("confirm", vi.fn(() => false));
    history.replaceState(null, "", "/admin/leads?lead=new");
    // In the same turn as the change to the page, before anything React has left for later.
    const seen = new MutationObserver(() => {
      if (!screen.queryAllByRole("heading", { name: "Noor" }).length) return;
      seen.disconnect();
      sw.dispatchEvent(new MessageEvent("message", { data: { lead: "a" } }));
    });
    seen.observe(document.body, { childList: true, subtree: true, characterData: true });
    render(<LeadsDesk />);
    await waitFor(() => expect(window.confirm).toHaveBeenCalled(), { timeout: 4000 });
    expect(screen.getAllByRole("heading", { name: "Noor" }).length).toBeGreaterThan(0);
  });

  it("opens the notification's lead after a failed load, on Retry", async () => {
    let down = true;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          url === "/api/leads"
            ? down
              ? Response.json({ error: "Down." }, { status: 500 })
              : Response.json({ leads: [lead] })
            : Response.json(url.includes("traffic") ? { visits: 0, days: [] } : { templates: [] }),
        ),
      ),
    );
    history.replaceState(null, "", "/admin/leads?lead=a");
    render(<LeadsDesk />);
    expect(await screen.findByText("Couldn't load leads.")).toBeTruthy();
    down = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findAllByRole("heading", { level: 1, name: "Ana" })).length).toBeGreaterThan(0);
  });

  it("says so when a tapped notification's lead is gone", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(url === "/api/leads" ? Response.json({ leads: [lead] }) : Response.json({ error: "No such lead." }, { status: 404 })),
      ),
    );
    history.replaceState(null, "", "/admin/leads?lead=gone");
    render(<LeadsDesk />);
    expect(await screen.findByText(/That lead did not open/)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Today" })).toBeTruthy();
  });

  it("asks for the sign-in again when the desk is not authorized", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: "Not authorized." }), { status: 401 }))),
    );
    render(<LeadsDesk />);
    expect(await screen.findByRole("button", { name: "Sign in again" })).toBeTruthy();
  });
});

/* The phone's push: More > Money slides in over More, which shifts and dims; a tab switch from there must leave nothing of it behind. */
describe("LeadsDesk push stack on a phone", () => {
  // With the iPhone layout on, Money is a tab, so the push goes through another More page.
  it.each([
    [false, "Money"],
    [true, "Numbers"],
  ])("clears the page below's shift and dim when a tab replaces a pushed page (iPhone layout %s)", async (on, page) => {
    ios.on = on;
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ ...mm(q), matches: q.includes("max-width: 760px") })) as typeof window.matchMedia;
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn((url: string) =>
          Promise.resolve(Response.json(url.includes("templates") ? { templates: [] } : url.includes("traffic") ? { visits: 0, days: [] } : { leads: [lead] })),
        ),
      );
      const { container } = render(<LeadsDesk />);
      const tabs = await screen.findByRole("navigation", { name: "Desk" });
      const tab = (name: string) => within(tabs).getByRole("button", { name: new RegExp(`${name}$`) });
      // under the push: the layer that holds the page below, and its dim
      const layers = () => [...container.querySelectorAll<HTMLElement>("[style*='position: absolute'][style*='inset: 0']")];
      const dirty = () => layers().filter((el) => /translate|^[1-9.]/.test(el.style.transform + (el.style.background.includes("0, 0, 0") ? el.style.opacity : "")));
      fireEvent.click(tab("More"));
      fireEvent.click(await screen.findByText(page));
      // the push runs on two animation frames and a timer, and ends with the page below shifted and dimmed
      await waitFor(() => expect(dirty().length).toBeGreaterThan(0));
      fireEvent.click(tab("Today"));
      await waitFor(() => expect(dirty()).toHaveLength(0));
      for (const name of on ? ["Leads", "Calendar", "Money", "More"] : ["Leads", "Calendar", "More"]) {
        fireEvent.click(tab(name));
        expect(dirty()).toHaveLength(0);
      }
      // depth 0: nothing is pushed, so the page below is no longer hidden behind one
      expect(layers().filter((el) => el.hasAttribute("aria-hidden"))).toHaveLength(0);
    } finally {
      window.matchMedia = mm;
    }
  });
});
