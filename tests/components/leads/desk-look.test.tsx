import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LeadsDesk } from "@/components/leads/desk";
import type { LeadSummary } from "@/lib/leads/leads";
import { json, lead } from "./leads-fixtures";

/* The desk's new layout (lib/flags/leadlook.ts) beside the other two flags, each flipped per test. Fake people only. */

const flags = vi.hoisted(() => ({ look: true, rules: false, keys: false }));
vi.mock("@/lib/flags/leadlook", () => ({
  get LEAD_LOOK() {
    return flags.look;
  },
}));
vi.mock("@/lib/flags/leadrules", () => ({
  get LEAD_RULES() {
    return flags.rules;
  },
}));
vi.mock("@/lib/flags/leadkeys", () => ({
  get LEAD_KEYS() {
    return flags.keys;
  },
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const at = (min: number) => new Date(Date.now() - min * 60e3).toISOString();
const wrote = (id: string, min: number, o: Partial<LeadSummary> = {}) =>
  lead(id, { name: `${id[0].toUpperCase()}${id.slice(1)} Vale`, stage: "Replied", lastAt: at(min), mail: { at: at(min), in: true } as never, unread: true, rev: 1, ...o });
const three = () => [wrote("ana", 1), wrote("bo", 2), wrote("cy", 3)];
type Sent = { path: string; method: string; body: Record<string, unknown> };

/** The desk over made-up leads, stored as the server stores them. `answer` stands in for one write. */
function desk(rows: LeadSummary[], { answer, contract = null }: { answer?: (s: Sent) => Promise<Response> | undefined; contract?: unknown } = {}) {
  const store = new Map<string, Record<string, unknown>>(rows.map((l) => [l.id!, { ...l }]));
  const sent: Sent[] = [];
  let rules = { date: true, paid: true };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace("/api/leads", "");
      if (init?.method && init.method !== "GET") {
        const s = { path, method: init.method, body: JSON.parse(String(init.body)) };
        sent.push(s);
        const own = await answer?.(s);
        if (own) return own;
        if (path === "/stage-rules") return json({ rules: (rules = s.body.rules as typeof rules) });
        const l = store.get(s.body.id as string)!;
        if (s.body.rev !== undefined && s.body.rev !== l.rev) return json({ error: "Stale." }, 409);
        const { seen, quoteYes, snoozeUntil, stage } = s.body;
        Object.assign(l, { rev: (l.rev as number) + 1 });
        if (seen !== undefined) l.unread = !seen;
        if (stage) l.stage = stage;
        if (snoozeUntil !== undefined) l.snoozeUntil = snoozeUntil || undefined;
        if (quoteYes !== undefined) l.quoteYes = quoteYes ? at(0) : undefined;
        return json({ lead: { ...l, events: [] } });
      }
      const id = /\?id=(\w+)/.exec(path)?.[1];
      if (path.startsWith("?id=")) return json({ lead: { ...store.get(id!), events: [] } });
      if (path === "") return json({ leads: [...store.values()] });
      if (path === "/stage-rules") return json({ rules });
      if (path === "/templates") return json({ templates: [] });
      if (path === "/invoices") return json({ invoices: [] });
      if (path === "/tasks") return json({ tasks: [] });
      if (path.startsWith("/log")) return json({ log: [] });
      if (url.includes("traffic")) return json({ visits: 0, days: [] });
      if (url.includes("/api/contract?templates")) return json({ templates: [{ id: "t", name: "Portraits", body: "" }] });
      if (url.includes("/api/contract")) return json({ contract, url: null });
      if (url.includes("proof")) return json({ proofs: [] });
      return json({ error: "Off." }, 404);
    }),
  );
  render(<LeadsDesk />);
  return { sent, store };
}
// By selector: a role query over a whole desk takes jsdom a second.
const find = <T extends HTMLElement = HTMLElement>(css: string) => waitFor(() => (expect(document.querySelector(css)).toBeTruthy(), document.querySelector<T>(css)!));
const list = () => find('[role=main][aria-label="Your move"]');
const pane = () => document.querySelector<HTMLElement>('[role=region][aria-label="Lead"]')!;
const row = async (name: string) => (await within(await list()).findByText(name)).closest("button")!;
const own = async (name: string) => expect((await find('[role=main][aria-label="Lead"]')).querySelector("h1")!.textContent).toBe(name);
const wait = (ms = 40) => act(() => new Promise((r) => setTimeout(r, ms)));
/** The lead beside the list, once the keys have caught up with it. */
const beside = async (name: string) => {
  await waitFor(() => expect(pane()?.querySelector("h1")?.textContent).toBe(name));
  await wait();
};
const stay = () => wait(900);
/** A phone or a tablet's width: max-width queries under it match. */
const width = (px: number) =>
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: px <= Number(/max-width: (\d+)px/.exec(q)?.[1] ?? 0),
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));

beforeEach(() => {
  localStorage.clear();
  Object.assign(flags, { look: true, rules: false, keys: false });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("every mix of the three flags", () => {
  const all = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ look: !!(n & 1), rules: !!(n & 2), keys: !!(n & 4) }));
  it.each(all)("opens on Today and reaches the leads: look $look, rules $rules, keys $keys", async (f) => {
    Object.assign(flags, f);
    const { sent } = desk(three());
    if (f.look) {
      expect(await row("Ana Vale")).toBeTruthy();
      await beside("Ana Vale");
    } else {
      expect(await screen.findByRole("heading", { name: "Your move: 3" })).toBeTruthy();
      expect(screen.queryByRole("main", { name: "Your move" })).toBeNull();
      expect(document.querySelector("[data-look],[class*=jgl-]")).toBeNull();
    }
    // E is Done with the keys on, once, whichever part has it; without them nothing on Today takes a key.
    if (f.keys && !f.look) fireEvent.keyDown(document.body, { key: "j" });
    fireEvent.keyDown(document.body, { key: "3" });
    fireEvent.keyDown(document.body, { key: "e" });
    await wait();
    expect(sent.map((s) => [s.body.id, Object.keys(s.body).includes("snoozeUntil")])).toEqual(f.keys ? [["ana", true]] : []);
    fireEvent.click(screen.getAllByRole("button", { name: /^Leads/ })[0]);
    expect(await screen.findByRole("main", { name: "Leads" })).toBeTruthy();
  });
});

describe("Your move", () => {
  it("shows the first lead without opening it, and counts one he picks as opened once he stays", async () => {
    const { sent } = desk(three());
    await beside("Ana Vale");
    await stay();
    expect(sent).toEqual([]);
    expect(within(await row("Ana Vale")).getByRole("img", { name: "Not opened" })).toBeTruthy();
    fireEvent.click(await row("Bo Vale"));
    await beside("Bo Vale");
    fireEvent.click(await row("Cy Vale"));
    await waitFor(() => expect(sent.length).toBeGreaterThan(0));
    await stay();
    expect(sent.map((s) => [s.body.id, s.body.seen])).toEqual([["cy", true]]);
    await waitFor(async () => expect(within(await row("Cy Vale")).queryByRole("img", { name: "Not opened" })).toBeNull());
  });

  it("puts one off from its page with Done, goes on to the next, and brings it back with Undo", async () => {
    const { sent } = desk(three());
    fireEvent.click(await row("Bo Vale"));
    fireEvent.click(within(pane()).getByRole("button", { name: "Done" }));
    await beside("Cy Vale");
    expect(await screen.findByText("Bo Vale is done")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await beside("Bo Vale");
    expect(sent.filter((s) => s.body.id === "bo" && "snoozeUntil" in s.body)).toHaveLength(2);
    // The lead beside the list is read again once the undo is saved: it does not still say it is snoozed.
    await waitFor(() => expect(within(pane()).getByText("Snooze")).toBeTruthy());
    expect(within(pane()).queryByText(/^Snoozed to/)).toBeNull();
  });

  it("keeps Today's other parts behind Day", async () => {
    desk(three());
    fireEvent.click(await screen.findByRole("button", { name: "Day" }));
    expect(screen.getByRole("button", { name: "Day" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { name: "Day" })).toBeTruthy();
    expect(screen.getByText("This week")).toBeTruthy();
    expect(await screen.findByText(/^Owed/)).toBeTruthy();
    fireEvent.click(await row("Bo Vale"));
    await beside("Bo Vale");
  });

  it("is the page itself on a phone, where a row opens the lead", async () => {
    width(390);
    desk(three());
    fireEvent.click(await row("Bo Vale"));
    expect(screen.queryByRole("region", { name: "Lead" })).toBeNull();
    const own = await screen.findByRole("main", { name: "Lead" });
    expect(within(own).getByRole("button", { name: "Your move" })).toBeTruthy();
  });
});

describe("the keys on the list", () => {
  beforeEach(() => void (flags.keys = true));
  const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });

  it("move the pick and the lead beside it, and Enter opens its own page", async () => {
    desk(three());
    await beside("Ana Vale");
    press("j");
    await beside("Bo Vale");
    press("k");
    await beside("Ana Vale");
    press("Enter");
    await own("Ana Vale");
  });

  it("H opens the choices, Z brings back the last one", async () => {
    const { sent } = desk(three());
    await beside("Ana Vale");
    press("h");
    expect(await screen.findByRole("menuitem", { name: /Tomorrow/ })).toBeTruthy();
    press("3");
    await beside("Bo Vale");
    press("z");
    await beside("Ana Vale");
    await wait();
    expect(sent.filter((s) => "snoozeUntil" in s.body)).toHaveLength(2);
  });
});

describe("the lead", () => {
  const quoted = (o: Partial<LeadSummary> = {}) => [wrote("ana", 1, { stage: "Quoted", quote: 950, unread: false, ...o })];

  it("reads in the agreed order, with everything else folded under it and remembered", async () => {
    desk(quoted());
    await waitFor(() => expect(within(pane()).getByRole("button", { name: /^Paperwork/ })).toBeTruthy());
    const heads = within(pane()).getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(heads.slice(0, 2)).toEqual(["Deal", "Conversation"]);
    for (const name of [/^Next step/, /^Stage/, /^Money/, /^Session/, /^Shoot plan/, /^Tasks/, /^Paperwork/, /^Contact/, /^People/, /^Notes/, /^Timeline/])
      expect(heads.filter((h) => name.test(h!))).toHaveLength(1);
    const fold = () => within(pane()).getByRole("button", { name: /^Money/ });
    expect(fold().getAttribute("aria-expanded")).toBe("false");
    expect(within(pane()).queryByRole("button", { name: "Log payment" })).toBeNull();
    fireEvent.click(fold());
    expect(within(pane()).getByRole("button", { name: "Log payment" })).toBeTruthy();
    cleanup();
    desk(quoted());
    await waitFor(() => expect(fold().getAttribute("aria-expanded")).toBe("true"));
  });

  it("has a contract prepared before the yes and sent only after it", async () => {
    const contract = { id: "c1", to: { name: "Ana Vale", email: "ana@x.com" }, text: "Words." };
    const { sent } = desk(quoted(), { contract });
    const send = await waitFor(() => within(pane()).getByText("Send after their yes").closest("button")!);
    expect(send.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(within(pane()).getByRole("button", { name: "Edit" }));
    expect(within(pane()).getByRole("button", { name: "Save" })).toBeTruthy();
    expect(within(pane()).queryByRole("button", { name: "Send" })).toBeNull();
    fireEvent.click(within(pane()).getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(pane()).getByRole("button", { name: "They said yes" }));
    // The line's Send opens the sheet; nothing goes out until the sheet's own Send.
    fireEvent.click(await within(pane()).findByRole("button", { name: "Send" }));
    expect(within(pane()).getByRole("textbox", { name: "Contract" })).toBeTruthy();
    expect(sent.map((s) => Object.keys(s.body).filter((k) => k !== "id" && k !== "rev"))).toEqual([["quoteYes"]]);
  });
});

describe("the board", () => {
  const board = async (rows: LeadSummary[], o?: Parameters<typeof desk>[1]) => {
    localStorage.setItem("jg-leads-board", "1");
    const d = desk(rows, o);
    await list();
    fireEvent.click(screen.getByRole("button", { name: /^Leads/ }));
    await screen.findByRole("group", { name: "Board" });
    return d;
  };
  const column = (s: string) => within(screen.getByRole("region", { name: s }));
  const rows = () => [wrote("ana", 1, { stage: "Quoted", quote: 950, when: "2099-01-16T20:00:00Z" }), wrote("bo", 2)];

  it("has the name, the shoot day and the amount on a card, and the whole card opens the lead", async () => {
    await board(rows());
    const card = column("Quoted").getByRole("button", { name: /^Ana Vale/ });
    expect(card.textContent).toBe("Ana ValeJan 16$950");
    expect(column("Quoted").getByRole("heading").textContent).toBe("Quoted1");
    fireEvent.click(card);
    await own("Ana Vale");
  });

  it("moves a card without a mouse, and takes it back with Undo", async () => {
    const { sent } = await board(rows());
    fireEvent.click(column("Replied").getByRole("button", { name: "Move Bo Vale" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Quoted" }));
    expect(await screen.findByText("Bo Vale moved to Quoted")).toBeTruthy();
    expect(column("Quoted").getByRole("button", { name: /^Bo Vale/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(column("Replied").getByRole("button", { name: /^Bo Vale/ })).toBeTruthy());
    expect(sent.map((s) => s.body.stage)).toEqual(["Quoted", "Replied"]);
  });

  it("says why a move was refused, with nothing to undo", async () => {
    await board(rows(), { answer: () => json({ error: "Confirmed needs a paid deposit." }, 409) });
    fireEvent.click(column("Quoted").getByRole("button", { name: "Move Ana Vale" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Confirmed" }));
    expect(await screen.findByText("Ana Vale: Confirmed needs a paid deposit.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("offers the stage rules only under the rules, and saves one as it is pressed", async () => {
    await board(rows());
    expect(screen.queryByRole("button", { name: "Stage rules" })).toBeNull();
    cleanup();
    flags.rules = true;
    const { sent } = await board(rows());
    fireEvent.click(screen.getByRole("button", { name: "Stage rules" }));
    const paid = await screen.findByRole("checkbox", { name: "A paid deposit" });
    expect((paid as HTMLInputElement).checked).toBe(true);
    fireEvent.click(paid);
    await waitFor(() => expect(sent.map((s) => [s.path, s.method, s.body.rules])).toEqual([["/stage-rules", "PUT", { date: true, paid: false }]]));
  });
});
