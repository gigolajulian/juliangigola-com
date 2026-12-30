import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { forgetOwn, OwnToast } from "@/components/leads/own";
import { PitchesDesk, TouchDesk } from "@/components/leads/outreach";
import { ContractsDesk } from "@/components/leads/contracts";
import { CostsDesk, GearDesk } from "@/components/leads/paperwork";
import { EditingDesk, ShootDesk } from "@/components/leads/shoot";
import { TodoDesk } from "@/components/leads/todo";
import { ymdPT } from "@/lib/leads/lead-desk";
import type { LeadSummary } from "@/lib/leads/leads";
import { json, lead } from "./leads-fixtures";

/* The desk's own pages (components/leads/own.tsx) over a made-up store. Fake people only. */

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20_000 });
const DAY = 864e5;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
// calendar days from today in California: adding hours instead is a day off near midnight across a clock change
const day = (days: number) => new Date(Date.parse(`${ymdPT()}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
type Item = { id: string } & Record<string, unknown>;
let own: Record<string, Item[]>;
let sent: { url: string; method: string; body: Record<string, unknown> }[];
let down: boolean;
let full: Record<string, unknown>;
const item = (id: string, o: object): Item => ({ id, at: at(-3), ...o });
const nothing = () => undefined;

beforeEach(() => {
  forgetOwn();
  own = { todo: [], pitch: [], cost: [], gear: [], renewal: [], bag: [], touch: [], edit: [], setting: [] };
  sent = [];
  down = false;
  full = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method !== "GET") {
        const body = JSON.parse(String(init!.body)) as Record<string, unknown>;
        sent.push({ url, method, body });
        if (down) return json({ error: "Try again." }, 500);
        if (method === "PATCH") return json({ lead: (full = { ...full, ...body, rev: (full.rev as number) + 1 }) });
        return json({ item: body.item });
      }
      if (url.includes("/own?kinds=")) return json({ items: Object.fromEntries(url.split("kinds=")[1].split(",").map((k) => [k, own[k]])) });
      if (url.endsWith("/tasks")) return json({ tasks: [{ lead: "maya", id: "t1", name: "Maya Vale", text: "Send the parking note", due: day(0) }] });
      if (url.includes("/api/leads?id=")) return json({ lead: full });
      if (url.includes("/api/calendar")) return json({ events: [], busy: [] });
      if (url.includes("/stats")) return json({ ledger: { rows: [], byMonth: [{ month: day(0).slice(0, 7), paid: 1000 }] } });
      if (url.includes("/api/contract?all"))
        return json({
          contracts: [
            { id: "A".repeat(16), lead: "maya", name: "Maya Vale", text: "Words for Maya", updatedAt: at(-1), sentAt: at(-2) },
            { id: "B".repeat(16), lead: "gone", name: "Rae Lind", text: "Words for Rae", updatedAt: at(-3) },
          ],
        });
      if (url.includes("/api/proof/list")) return json({ proofs: [{ token: "p1", name: "Dec 23 event", submittedAt: at(-1), sentAt: at(-2), selects: ["a", "b"], frames: [] }] });
      return json({ error: "Off." }, 404);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const maya = (o: Partial<LeadSummary> = {}) => lead("maya", { name: "Maya Vale", stage: "Confirmed", stageAt: at(-9), ...o });
const panel = (name: string) => within(screen.getByRole("region", { name }));

describe("To do", () => {
  const show = (changed = vi.fn()) => render(<><OwnToast bottom="0" /><TodoDesk leads={[maya()]} size="wide" open={nothing} changed={changed} /></>);
  it("puts each line in its panel by its day, with the tasks from the leads", async () => {
    own.todo = [item("a", { text: "Late one", area: "Photos", due: day(-2) }), item("b", { text: "No day", area: "Mine" })];
    show();
    await screen.findByRole("checkbox", { name: "Send the parking note" });
    expect(panel("Today").getByRole("checkbox", { name: "Late one" })).toBeTruthy();
    expect(panel("Today").getByRole("checkbox", { name: "Send the parking note" })).toBeTruthy();
    expect(panel("Later").getByRole("checkbox", { name: "No day" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Photos" }));
    expect(screen.queryByRole("checkbox", { name: "No day" })).toBeNull();
  });
  it("adds a line, and takes it back with the reason when the save fails", async () => {
    show();
    await screen.findByRole("checkbox", { name: "Send the parking note" });
    down = true;
    fireEvent.change(screen.getByLabelText("Add something"), { target: { value: "Buy cards" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(panel("Today").getByRole("checkbox", { name: "Buy cards" })).toBeTruthy();
    await screen.findByText("Not saved. Try again.");
    expect(screen.queryByRole("checkbox", { name: "Buy cards" })).toBeNull();
    // The words are not lost with it.
    expect((screen.getByLabelText("Add something") as HTMLInputElement).value).toBe("Buy cards");
  });
  it("ticks a lead's task on the lead, with the version just read", async () => {
    full = { id: "maya", rev: 7, tasks: [{ id: "t0", text: "Other" }, { id: "t1", text: "Send the parking note" }] };
    const changed = vi.fn();
    show(changed);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Send the parking note" }));
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({ id: "maya", rev: 7, tasks: [{ id: "t0" }, { id: "t1", doneAt: expect.any(String) }] });
    expect((sent[0].body.tasks as { doneAt?: string }[])[0].doneAt).toBeUndefined();
  });
  it("ticks its own line off, and Undo puts it back", async () => {
    own.todo = [item("a", { text: "Buy cards", area: "Mine" })];
    show();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Buy cards" }));
    expect(screen.queryByRole("checkbox", { name: "Buy cards" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("checkbox", { name: "Buy cards" })).toBeTruthy();
  });
});

it("sends only the newest of several quick changes to one number", async () => {
  own.edit = [item("maya", { edited: 1 })];
  render(<EditingDesk leads={[maya({ stage: "Shot", deliver: { due: day(3), count: 40 } })]} size="wide" open={nothing} gallery={nothing} />);
  const box = await screen.findByRole("spinbutton", { name: "Edited for Maya Vale" });
  for (const v of ["2", "24", "25"]) {
    fireEvent.change(box, { target: { value: v } });
    fireEvent.blur(box);
  }
  await screen.findByText("25 of 40 edited, about 5 a day");
  await act(() => new Promise((r) => setTimeout(r, 1500)));
  expect(sent.length).toBeLessThanOrEqual(2);
  expect(sent.at(-1)!.body).toMatchObject({ kind: "edit", item: { id: "maya", edited: 25 } });
  expect(screen.getByText("Picks are in, 2 to finish")).toBeTruthy();
});

it("Shoot day ticks a shot on the lead's plan and keeps the rest of the plan", async () => {
  full = { id: "maya", rev: 3, plan: { brief: "Cold light", sheet: { call: "9:30 AM" }, shots: [{ text: "Close" }, { text: "Wide" }] } };
  render(<ShootDesk leads={[maya({ shootOn: day(1) })]} size="wide" open={nothing} changed={nothing} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Wide" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0].body).toEqual({ id: "maya", rev: 3, plan: { brief: "Cold light", sheet: { call: "9:30 AM" }, shots: [{ text: "Close" }, { text: "Wide", done: true }] } });
});

it("Keep in touch leaves someone off after Done", async () => {
  render(<TouchDesk leads={[maya({ stage: "Delivered", stageAt: at(-10) })]} size="wide" open={nothing} />);
  fireEvent.click(await screen.findByRole("button", { name: "Done" }));
  await waitFor(() => expect(sent[0].body).toMatchObject({ kind: "touch", item: { id: "maya", until: day(90) } }));
  expect(screen.queryByText("Maya Vale")).toBeNull();
});

it("Pitches: I wrote moves it to Waiting, two weeks out", async () => {
  own.pitch = [item("a", { who: "A magazine", what: "Four pages", step: "To write" })];
  render(<PitchesDesk size="wide" />);
  fireEvent.click(await screen.findByRole("button", { name: "I wrote" }));
  expect(panel("Waiting").getByText("A magazine")).toBeTruthy();
  await waitFor(() => expect(sent[0].body).toMatchObject({ item: { step: "Waiting", next: day(14) } }));
});

it("Costs counts the month, and what is left after costs and tax", async () => {
  own.cost = [item("a", { what: "Rentals", amount: 20000, on: day(0), lead: "maya" }), item("b", { what: "Travel", amount: 0, miles: 42, on: day(0) }), item("c", { what: "Old", amount: 999, on: "2020-01-02" })];
  render(<CostsDesk leads={[maya({ quote: 650 })]} size="wide" />);
  await screen.findByText("$600.00");
  for (const s of ["$1,000.00", "And 42 miles", "$450.00"]) expect(screen.getByText(s)).toBeTruthy();
  expect(screen.queryByText("Old")).toBeNull();
});

it("Contracts opens the text of the one he picks, and never sends", async () => {
  render(<ContractsDesk leads={[maya()]} size="wide" open={nothing} />);
  await screen.findByText("Words for Maya");
  expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Rae Lind" }));
  await screen.findByText("Words for Rae");
  expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Open lead" })).toBeNull();
  expect(sent).toEqual([]);
});

it("Gear lists the next renewal by its day", async () => {
  own.renewal = [item("a", { name: "Insurance", on: "2020-01-14", every: "year" })];
  render(<GearDesk size="wide" />);
  await screen.findByText("Insurance");
  expect(screen.getByText(/^Jan 14, 20(2[7-9]|[3-9]\d)$/)).toBeTruthy();
});
