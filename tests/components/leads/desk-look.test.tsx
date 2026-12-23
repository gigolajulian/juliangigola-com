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
// jsdom draws no dialog.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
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
/** A phone or a tablet's width: max-width queries under it match. Called again, the page is told. */
const heard = new Set<() => void>();
let px = 1440;
const width = (to: number) => {
  px = to;
  vi.stubGlobal("matchMedia", (q: string) => ({
    get matches() {
      return px <= Number(/max-width: (\d+)px/.exec(q)?.[1] ?? 0);
    },
    media: q,
    addEventListener: (_: string, f: () => void) => void heard.add(f),
    removeEventListener: (_: string, f: () => void) => void heard.delete(f),
    addListener() {},
    removeListener() {},
  }));
  act(() => heard.forEach((f) => f()));
};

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

  it("does not count the next one as opened after Done, until he picks it", async () => {
    flags.keys = true;
    const { sent } = desk(three());
    fireEvent.click(await row("Ana Vale"));
    await beside("Ana Vale");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "e" });
    await beside("Bo Vale");
    await stay();
    expect(sent.filter((s) => s.body.id === "bo")).toEqual([]);
    fireEvent.click(await row("Bo Vale"));
    await stay();
    expect(sent.filter((s) => s.body.id === "bo").map((s) => s.body.seen)).toEqual([true]);
  });

  it("keeps one marked unread by hand unread, though it is still open beside the list", async () => {
    const { sent } = desk([wrote("ana", 1, { unread: false }), wrote("bo", 2)]);
    fireEvent.click(await row("Ana Vale"));
    await beside("Ana Vale");
    fireEvent.click(within(pane()).getByRole("button", { name: /^More/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Mark unread" }));
    await stay();
    await stay();
    expect(sent.map((s) => s.body.seen)).toEqual([false]);
  });

  it("has Search in reach on a phone", async () => {
    width(390);
    desk(three());
    fireEvent.click(within(await list()).getByRole("button", { name: "Search" }));
    expect(await screen.findByPlaceholderText(/./)).toBeTruthy();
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

describe("text typed on a lead and not saved", () => {
  const contract = { id: "c1", to: { name: "Ana Vale", email: "ana@x.com" }, text: "Words." };
  const ask = vi.fn(() => false);
  const box = () => within(pane()).getByRole<HTMLTextAreaElement>("textbox", { name: "Contract" });
  const typed = async () => {
    vi.stubGlobal("confirm", ask);
    const d = desk([wrote("ana", 1, { stage: "Quoted", quote: 950 }), wrote("bo", 2)], { contract });
    fireEvent.click(await row("Ana Vale"));
    await beside("Ana Vale");
    fireEvent.click(await within(pane()).findByRole("button", { name: "Edit" }));
    fireEvent.change(box(), { target: { value: "New words." } });
    return d;
  };
  beforeEach(() => void (ask.mockReset(), ask.mockReturnValue(false), (flags.keys = true)));
  const key = (k: string) => fireEvent.keyDown(document.body, { key: k });

  it.each<[string, () => unknown]>([
    ["a row", async () => fireEvent.click(await row("Bo Vale"))],
    ["J", () => key("j")],
    ["E", () => key("e")],
    ["Done", () => fireEvent.click(within(pane()).getByRole("button", { name: "Done" }))],
    ["the rail", () => fireEvent.click(screen.getByRole("button", { name: "Calendar" }))],
  ])("is asked about before %s changes the lead", async (_, go) => {
    const { sent } = await typed();
    await go();
    await wait();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(box().value).toBe("New words.");
    expect(sent.filter((s) => "snoozeUntil" in s.body)).toEqual([]);
    ask.mockReturnValue(true);
    await go();
    await wait();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(pane()?.querySelector("h1")?.textContent).not.toBe("Ana Vale");
  });

  it("is still there after Day", async () => {
    await typed();
    const day = () => screen.getByRole("button", { name: "Day" });
    fireEvent.click(day());
    expect(screen.getByRole("heading", { name: "Day" })).toBeTruthy();
    fireEvent.click(day());
    expect(box().value).toBe("New words.");
    expect(ask).not.toHaveBeenCalled();
  });

  it("is kept when a stage move takes the lead off the list", async () => {
    const { store } = await typed();
    fireEvent.click(within(pane()).getAllByRole("combobox", { name: "Stage" })[0]);
    fireEvent.click(await screen.findByRole("option", { name: "Lost" }));
    await waitFor(() => expect(store.get("ana")!.stage).toBe("Lost"));
    await wait(200);
    expect(within(await list()).queryByText("Ana Vale")).toBeNull();
    expect(pane().querySelector("h1")!.textContent).toBe("Ana Vale");
    expect(box().value).toBe("New words.");
    expect(ask).not.toHaveBeenCalled();
  });

  it("is kept in the lead's details while another change to it lands", async () => {
    vi.stubGlobal("confirm", ask);
    const { store } = desk([wrote("ana", 1, { stage: "Quoted", quote: 950 }), wrote("bo", 2)]);
    fireEvent.click(await row("Ana Vale"));
    await beside("Ana Vale");
    fireEvent.click(await within(pane()).findByRole("button", { name: /^Contact/ }));
    fireEvent.click(within(pane()).getByRole("button", { name: "Edit details" }));
    const company = () => within(pane()).getByRole<HTMLInputElement>("textbox", { name: "Brand or company" });
    fireEvent.change(company(), { target: { value: "Vale Knits" } });
    fireEvent.click(within(pane()).getByRole("button", { name: "They said yes" }));
    await waitFor(() => expect(store.get("ana")!.quoteYes).toBeTruthy());
    await wait(100);
    expect(company().value).toBe("Vale Knits");
  });

  it.each([900, 700, 390])("is kept when the window goes to %ipx, and the lead takes the page once it is let go", async (to) => {
    width(1440);
    await typed();
    width(to);
    expect(box().value).toBe("New words.");
    fireEvent.click(within(pane()).getByRole("button", { name: "Cancel" }));
    await own("Ana Vale");
  });

  it("asks nothing once the form is shut", async () => {
    await typed();
    fireEvent.click(within(pane()).getByRole("button", { name: "Cancel" }));
    fireEvent.click(await row("Bo Vale"));
    await beside("Bo Vale");
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("the lead", () => {
  it("has a plain reply and Gmail on a phone beside the step's own mail", async () => {
    width(390);
    desk([wrote("ana", 60 * 24 * 5, { stage: "Quoted", quote: 950, stageAt: at(60 * 24 * 5), mail: { at: at(60 * 24 * 5), in: false } as never })]);
    fireEvent.click(await row("Ana Vale"));
    await own("Ana Vale");
    fireEvent.click(await screen.findByRole("button", { name: /^Next step/ }));
    expect(screen.getByRole("button", { name: "Write reply" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Reply in Gmail" })).toBeTruthy();
  });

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

  it("offers no Undo for a move that opens a closed lead as a new job", async () => {
    await board([wrote("ana", 1, { stage: "Delivered", stageAt: at(60), shootOn: "2026-12-10" } as never), wrote("bo", 2)]);
    fireEvent.click(column("Delivered").getByRole("button", { name: "Move Ana Vale" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Quoted" }));
    expect(await screen.findByText("Ana Vale moved to Quoted")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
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
