import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LeadsDesk } from "@/components/leads/desk";
import type { LeadSummary } from "@/lib/leads/leads";
import { inv, json, lead } from "./leads-fixtures";

/* lib/flags/leadkeys.ts and leadrules.ts, flipped per test. */
const flags = vi.hoisted(() => ({ keys: true, rules: false }));
vi.mock("@/lib/flags/leadkeys", () => ({
  get LEAD_KEYS() {
    return flags.keys;
  },
}));
vi.mock("@/lib/flags/leadrules", () => ({
  get LEAD_RULES() {
    return flags.rules;
  },
}));

const DAY = 864e5;
const at = (min: number) => new Date(Date.now() - min * 60e3).toISOString();
// Newest first is the order on screen: Ana, Bo, Cy.
const three = () => [
  lead("ana", { name: "Ana", unread: true, lastAt: at(1), rev: 1 }),
  lead("bo", { name: "Bo", unread: true, lastAt: at(2), rev: 1 }),
  lead("cy", { name: "Cy", unread: true, lastAt: at(3), rev: 1 }),
];
type Sent = { id: string; rev?: number; snoozeUntil?: string; ifNoReply?: boolean; seen?: boolean };

/** The desk over made-up leads. `answer` decides a PATCH; none means it is stored as the server stores it. */
function desk(rows: LeadSummary[], { answer, more }: { answer?: (b: Sent) => Promise<Response> | undefined; more?: (url: string) => unknown } = {}) {
  const store = new Map(rows.map((l) => [l.id!, { ...l }]));
  const sent: Sent[] = [];
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      urls.push(url);
      if (init?.method === "PATCH") {
        const b = JSON.parse(String(init.body)) as Sent;
        sent.push(b);
        const own = await answer?.(b);
        if (own) return own;
        const l = store.get(b.id)!;
        if (b.rev !== undefined && b.rev !== l.rev) return json({ error: "Stale." }, 409);
        Object.assign(l, { rev: (l.rev ?? 0) + 1 });
        if (b.snoozeUntil !== undefined) Object.assign(l, { snoozeUntil: b.snoozeUntil || undefined, ifNoReply: b.ifNoReply, unread: b.snoozeUntil ? l.unread : true });
        if (b.seen !== undefined) l.unread = !b.seen;
        return json({ lead: { ...l, events: [] } });
      }
      const extra = more?.(url);
      if (extra) return json(extra);
      const id = /\/api\/leads\?id=(\w+)/.exec(url)?.[1];
      if (id) return json({ lead: { ...store.get(id), events: [] } });
      if (url === "/api/leads") return json({ leads: [...store.values()] });
      if (url.includes("/templates")) return json({ templates: [] });
      if (url.includes("/invoices")) return json({ invoices: [], quotes: [] });
      if (url.includes("/tasks")) return json({ tasks: [] });
      if (url.includes("traffic")) return json({ visits: 0, days: [] });
      if (url.includes("/log")) return json({ log: [] });
      if (url.includes("/proof")) return json({ proofs: [] });
      return json({ error: "Off." }, 404);
    }),
  );
  render(<LeadsDesk />);
  return { sent, urls, store };
}
const press = (key: string, o: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...o });
const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-key-row="${id}"]`);
const focused = () => document.activeElement?.closest("[data-key-row]")?.getAttribute("data-key-row");
const ready = () => screen.findByRole("heading", { name: /^Your move: \d/ });
const status = () => screen.getAllByRole("status").map((e) => e.textContent).join(" ");
const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));

beforeEach(() => {
  flags.keys = true;
  flags.rules = false;
  // jsdom has no <dialog> methods.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
  };
});
afterEach(() => vi.unstubAllGlobals());

describe("Today by keyboard", () => {
  it("J and K move real focus and stop at the ends; arrows only from inside the list", async () => {
    desk(three());
    await ready();
    press("ArrowDown");
    expect(focused()).toBeUndefined();
    press("j");
    expect(focused()).toBe("ana");
    expect(rowOf("ana")!.querySelector("[aria-current=true]")).toBeTruthy();
    press("k");
    expect(focused()).toBe("ana");
    press("ArrowDown");
    press("j");
    press("j");
    expect(focused()).toBe("cy");
    press("ArrowUp");
    expect(focused()).toBe("bo");
  });

  it("does nothing on E or H before a row is chosen", async () => {
    const { sent } = desk(three());
    await ready();
    press("e");
    press("h");
    await settle();
    expect(sent).toEqual([]);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("E sends the desk's Done once, selects the next row at once, and Z brings the last ones back in turn", async () => {
    const { sent } = desk(three());
    await ready();
    press("j");
    press("e");
    expect(rowOf("ana")).toBeNull();
    expect(focused()).toBe("bo");
    press("e", { repeat: true });
    expect(rowOf("bo")).toBeTruthy();
    press("e");
    expect(focused()).toBe("cy");
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.map((s) => s.id)).toEqual(["ana", "bo"]);
    expect(Math.round((Date.parse(sent[0].snoozeUntil!) - Date.now()) / DAY)).toBe(30);
    expect(status()).toContain("Bo is done");
    await settle();
    press("z");
    expect(focused()).toBe("bo");
    expect(status()).toContain("Bo is back");
    press("z");
    expect(focused()).toBe("ana");
    await waitFor(() => expect(sent).toHaveLength(4));
    expect(sent.slice(2)).toEqual([
      { id: "bo", snoozeUntil: "", seen: false, rev: 2 },
      { id: "ana", snoozeUntil: "", seen: false, rev: 2 },
    ]);
    await settle();
    press("z");
    expect(status()).toContain("Nothing to undo");
    expect(rowOf("ana") && rowOf("bo") && rowOf("cy")).toBeTruthy();
  });

  it("Z while the save is still going waits for it, and goes out on the new rev", async () => {
    let go = () => {};
    const { sent } = desk(three(), { answer: () => (sent.length === 1 ? new Promise<undefined>((r) => (go = () => r(undefined))) as never : undefined) });
    await ready();
    press("j");
    press("e");
    await waitFor(() => expect(sent).toHaveLength(1));
    press("z");
    expect(focused()).toBe("ana");
    await settle();
    expect(sent).toHaveLength(1);
    go();
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ id: "ana", snoozeUntil: "", rev: 2 });
    await settle();
    expect(rowOf("ana")).toBeTruthy();
  });

  it("a failed save puts the row back, says so, keeps the selection where it went, and leaves nothing to undo", async () => {
    const { sent } = desk(three(), { answer: () => json({ error: "The store is down." }, 500) });
    await ready();
    press("j");
    press("e");
    expect(focused()).toBe("bo");
    await waitFor(() => expect(status()).toContain("Ana is back. The store is down."));
    expect(rowOf("ana")).toBeTruthy();
    expect(focused()).toBe("bo");
    press("z");
    expect(status()).toContain("Nothing to undo");
    await settle();
    expect(sent).toHaveLength(1);
  });

  it("leaves a lead alone when it changed after it was put off", async () => {
    const { sent, store } = desk(three());
    await ready();
    press("j");
    press("e");
    await waitFor(() => expect(sent).toHaveLength(1));
    await settle();
    Object.assign(store.get("ana")!, { snoozeUntil: undefined, rev: 9 });
    fireEvent.click(screen.getByRole("button", { name: /refresh|check/i }));
    await waitFor(() => expect(rowOf("ana")).toBeTruthy());
    press("z");
    expect(status()).toContain("Ana has changed since");
    await settle();
    expect(sent).toHaveLength(1);
  });

  it("a row that leaves on its own takes the selection with it: E and H never land on its neighbor", async () => {
    const { sent, store } = desk(three());
    await ready();
    press("j");
    Object.assign(store.get("ana")!, { snoozeUntil: new Date(Date.now() + DAY).toISOString(), rev: 2 });
    fireEvent.click(screen.getByRole("button", { name: /refresh|check/i }));
    await waitFor(() => expect(rowOf("ana")).toBeNull());
    expect(document.querySelector("[data-key-row] [aria-current=true]")).toBeNull();
    press("e");
    press("h");
    await settle();
    expect(sent).toEqual([]);
    expect(screen.queryByRole("menu")).toBeNull();
    press("j");
    expect(focused()).toBe("bo");
  });

  it("Shift with E, H or Z does nothing", async () => {
    const { sent } = desk(three());
    await ready();
    press("j");
    press("e");
    await waitFor(() => expect(sent).toHaveLength(1));
    await settle();
    for (const k of ["E", "H", "Z"]) press(k, { shiftKey: true });
    await settle();
    expect(sent).toHaveLength(1);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(rowOf("ana")).toBeNull();
    expect(focused()).toBe("bo");
  });

  it("S opens no menu here", async () => {
    desk(three());
    await ready();
    press("j");
    press("s");
    await settle();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(focused()).toBe("ana");
  });

  it("on the lead, Z leaves it alone once they have written, and S still snoozes", async () => {
    const { sent, store } = desk(three());
    await ready();
    press("j");
    fireEvent.click(document.activeElement!);
    await screen.findByText(/archive is in the menu/);
    await settle();
    fireEvent.keyDown(document.body, { key: "e" });
    await screen.findByText(/^Done\. Back in/);
    await settle();
    // They write: the server wakes it. The page learns that when its next save is refused.
    Object.assign(store.get("ana")!, { snoozeUntil: undefined, unread: true, rev: 9 });
    fireEvent.keyDown(document.body, { key: "s" });
    fireEvent.keyDown(document.body, { key: "1" });
    await screen.findByText("Stale.");
    await settle();
    const n = sent.length;
    fireEvent.keyDown(document.body, { key: "z" });
    await settle();
    expect(sent).toHaveLength(n);
    expect(await screen.findByText(/Ana has changed since/)).toBeTruthy();
    expect(store.get("ana")).toMatchObject({ snoozeUntil: undefined, unread: true });
  });

  it("a due reminder keeps its lead here, and E says why", async () => {
    const { sent } = desk([lead("ana", { name: "Ana", due: at(5), dueText: "Call" })]);
    await ready();
    press("j");
    press("e");
    expect(status()).toContain("A reminder is due");
    expect(focused()).toBe("ana");
    await settle();
    expect(sent).toEqual([]);
  });

  it("focus goes to the heading when the last row leaves", async () => {
    desk(three().slice(0, 1));
    await ready();
    press("j");
    press("e");
    expect(document.activeElement?.textContent).toBe("Your move: 0");
    press("z");
    expect(focused()).toBe("ana");
  });

  it("H opens the menu; its own keys pick; Escape and H close it", async () => {
    const { sent } = desk(three());
    await ready();
    press("j");
    press("h");
    expect(await screen.findByRole("menuitem", { name: /Tomorrow/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Until they reply/ })).toBeNull();
    // E and Z are not the list's while the menu is open.
    press("e");
    press("z");
    press("r");
    press("h", { repeat: true });
    expect(screen.queryByRole("menu")).toBeTruthy();
    press("h");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(sent).toEqual([]);
    press("h");
    await screen.findByRole("menuitem", { name: /Tomorrow/ });
    press("3");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(Math.round((Date.parse(sent[0].snoozeUntil!) - Date.now()) / DAY)).toBe(3);
    expect(sent[0].ifNoReply).toBeUndefined();
    expect(focused()).toBe("bo");
  });

  it("offers Until they reply on a quote under the rules, and sends it as the lead page does", async () => {
    flags.rules = true;
    const { sent } = desk([lead("q", { name: "Quin", stage: "Quoted", unread: true, rev: 1 }), lead("i", { name: "Ira", unread: true, lastAt: at(9) })]);
    await ready();
    press("j");
    // The inquiry is mail in, so it is first: no such choice there.
    const first = focused();
    press("h");
    await screen.findByRole("menuitem", { name: /Tomorrow/ });
    expect(!!screen.queryByRole("menuitem", { name: /Until they reply, or/ })).toBe(first === "q");
    press("h");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    if (first !== "q") press("j");
    press("h");
    fireEvent.click(await screen.findByRole("menuitem", { name: /Until they reply, or/ }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ id: "q", ifNoReply: true });
  });

  it("keeps off while typing, with Ctrl, Alt or Cmd, in an input method, and under a dialog", async () => {
    const { sent } = desk(three());
    await ready();
    press("j");
    for (const o of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { isComposing: true }]) press("e", o);
    const field = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(field, { key: "e" });
    field.remove();
    press("/");
    await screen.findByRole("combobox");
    fireEvent.keyDown(document.body, { key: "e" });
    fireEvent.keyDown(document.body, { key: "j" });
    await settle();
    expect(sent).toEqual([]);
    expect(rowOf("ana")!.querySelector("[aria-current=true]")).toBeTruthy();
  });

  it("comes back to the row after a lead is closed; on the lead E is done and Z undoes it", async () => {
    const { sent } = desk(three());
    await ready();
    press("j");
    press("j");
    fireEvent.click(document.activeElement!);
    expect(await screen.findByText(/archive is in the menu/)).toBeTruthy();
    await settle();
    const seen = sent.length;
    fireEvent.keyDown(document.body, { key: "e", repeat: true });
    fireEvent.keyDown(document.body, { key: "e" });
    fireEvent.keyDown(document.body, { key: "e" });
    await screen.findByText(/^Done\. Back in 30 days/);
    expect(sent.slice(seen)).toHaveLength(1);
    expect(sent.at(-1)).not.toHaveProperty("archive");
    expect(sent.at(-1)!.snoozeUntil).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "z" });
    await screen.findByText("Undone.");
    expect(sent.at(-1)).toMatchObject({ id: "bo", snoozeUntil: "" });
    fireEvent.click(screen.getByRole("button", { name: "Leads" }));
    await ready();
  });
});

describe("the search with filters", () => {
  const rows = () => [
    lead("ana", { name: "Ana Ruiz", stage: "Quoted", dm: "instagram", contract: "Sent" }),
    lead("noor", { name: "Noor Vale", stage: "Quoted" }),
    lead("theo", { name: "Theo Brandt", stageAt: at(60 * 24 * 9), lastAt: at(60 * 24 * 9) }),
  ];
  const more = (url: string) =>
    url.includes("/invoices")
      ? { invoices: [inv("11262", { lead: "ana", date: "2026-01-02" })], quotes: [inv("Q1226-5", { lead: "noor", name: "Noor Vale" })] }
      : url.includes("/proof")
        ? { proofs: [{ token: "t1", name: "Team jackets", email: "noor@x.com", url: "#" }] }
        : url.includes("/desk")
          ? { mail: [{ id: "m1", thread: null, category: "other", state: "new", received: 1, body: { from: "theo@x.com", name: "Theo", subject: "Who owns the images", text: "" } }] }
          : undefined;
  const type = (value: string) => fireEvent.change(screen.getByRole("combobox"), { target: { value } });
  const found = () => screen.queryAllByRole("option").map((o) => o.textContent);

  it("filters every kind of row, by typing and by chip", async () => {
    desk(rows(), { more });
    await ready();
    press("/");
    await screen.findByRole("combobox");
    type("11262");
    await waitFor(() => expect(found()).toEqual([expect.stringContaining("Invoice 11262, Ana Ruiz")]));
    type("source:instagram stage:quoted");
    await waitFor(() => expect(found()).toHaveLength(3));
    expect(found().join()).toMatch(/Ana Ruiz.*Invoice 11262.*Contract, Ana Ruiz/);
    const chips = within(screen.getByRole("group", { name: "Filters" }));
    expect(chips.getByRole("button", { name: "source:ig" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chips.getByRole("button", { name: "source:site" }));
    await waitFor(() => expect(found().join()).toMatch(/Noor Vale.*Quote Q1226-5.*Team jackets/));
    expect((screen.getByRole("combobox") as HTMLInputElement).value).toBe("stage:quoted source:site ");
    type("is:late");
    await waitFor(() => expect(found().join()).toMatch(/Theo Brandt.*Who owns the images.*Invoice 11262/));
    expect(found().join()).not.toMatch(/Noor|Today|New lead/);
    type("from:ig");
    // In the palette: the same words are also read out from the page's live region.
    expect(await within(screen.getByRole("dialog")).findByText(/Nothing matches/)).toBeTruthy();
  });

  it("leaves out the papers and galleries of a trashed lead", async () => {
    desk(rows().map((l) => (l.id === "theo" ? l : { ...l, trashedAt: at(5) })), { more });
    await ready();
    press("/");
    await screen.findByRole("combobox");
    type("theo");
    await waitFor(() => expect(found().join()).toMatch(/Theo Brandt/));
    await settle();
    for (const q of ["11262", "Q1226", "contract, ana", "jackets"]) {
      type(q);
      await settle();
      expect(await within(screen.getByRole("dialog")).findByText(/Nothing matches/)).toBeTruthy();
      expect(found()).toEqual([]);
    }
  });

  it("opens the lead an invoice belongs to, and Enter on a chip is only the chip's", async () => {
    desk(rows(), { more });
    await ready();
    press("k", { ctrlKey: true });
    await screen.findByRole("combobox");
    type("11262");
    await waitFor(() => expect(found()).toHaveLength(1));
    fireEvent.keyDown(screen.getByRole("button", { name: "is:late" }), { key: "Enter" });
    expect(screen.queryByRole("heading", { level: 1, name: "Ana Ruiz" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    expect(await screen.findByRole("heading", { level: 1, name: "Ana Ruiz" })).toBeTruthy();
  });

  it("says what did not load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { urls } = desk(rows());
    await ready();
    expect(urls.some((u) => u.includes("/proof"))).toBe(false);
    const was = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (url.includes("/proof") ? json({ error: "Down." }, 500) : was(url, init)));
    press("/");
    expect(await screen.findByText(/Galleries did not load/)).toBeTruthy();
  });
});

describe("with the flag off", () => {
  it("is today's desk: no keys, no hints, no filters, no extra reads, and E archives on the lead", async () => {
    flags.keys = false;
    const { sent, urls } = desk(three());
    await ready();
    for (const k of ["j", "e", "h", "z", "/"]) press(k);
    await settle();
    expect(document.querySelector("[data-key-row],[data-key-home]")).toBeNull();
    expect(screen.queryByText("Undo")).toBeNull();
    expect(screen.queryByRole("button", { name: "Search" })?.closest("header")).toBeFalsy();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(sent).toEqual([]);
    const before = urls.length;
    press("k", { ctrlKey: true });
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "source:site" } });
    expect(await screen.findByText(/No results/)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Filters" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Bo" } });
    fireEvent.click(await screen.findByRole("option", { name: /Bo/ }));
    expect(urls.slice(before).filter((u) => u.includes("/invoices"))).toEqual([]);
    expect(await screen.findByText(/archive/)).toBeTruthy();
    expect(screen.queryByText(/archive is in the menu/)).toBeNull();
    await settle();
    fireEvent.keyDown(document.body, { key: "h" });
    fireEvent.keyDown(document.body, { key: "e" });
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ id: "bo", archive: true }));
  });
});
