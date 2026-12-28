import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ContractsDesk } from "@/components/leads/contracts";
import { forgetOwn, OwnToast } from "@/components/leads/own";
import { CONTRACT_TEMPLATES, type ContractRow } from "@/lib/contracts/contract";
import { fillText, type ContractFields } from "@/lib/contracts/fields";
import { json, lead } from "./leads-fixtures";

/* The Contracts tab over a made-up store. Made-up people, and private figures made up too. */

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20_000 });
const T = (days: number) => new Date(Date.now() + days * 864e5).toISOString();
const body = CONTRACT_TEMPLATES[0].body;
const row = (id: string, who: string, name: string, f: ContractFields, o: Partial<ContractRow> = {}): ContractRow => {
  const filled = { body, client: name, today: "Monday, December 28, 2026", ...f };
  return { id: id.repeat(16), lead: who, name, filled, text: fillText(filled), updatedAt: T(-1), ...o };
};
let rows: ContractRow[];
let sent: { method: string; body: Record<string, unknown> }[];
let down: boolean;
const half = { rate: "h1", name: "Half day", fee: 999 };
const leads = [lead("jonah", { name: "Jonah Pike", stage: "Quoted", kind: "brand" }), lead("ana", { name: "Ana Vale", stage: "Confirmed", kind: "headshots" }), lead("noor", { name: "Noor Vale", stage: "Confirmed", kind: "portraits" })];

beforeEach(() => {
  forgetOwn();
  sent = [];
  down = false;
  rows = [row("A", "jonah", "Jonah Pike", half), row("B", "noor", "Noor Vale", { name: "Portraits", fee: 650, terms: "booked" }, { sentAt: T(-6) })];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method && init.method !== "GET") {
        const b = JSON.parse(String(init.body));
        sent.push({ method: init.method, body: b });
        if (down) return json({ error: "Try again." }, 500);
        if (init.method === "PUT") return json({ templates: b.templates });
        if (init.method === "POST") return json({ row: row("C", b.lead, "Ana Vale", { rate: b.rate, name: "Headshots", fee: 400 }) });
        const was = rows.find((r) => r.id === b.id)!;
        const filled = { ...was.filled!, ...Object.fromEntries(Object.entries(b.fields).map(([k, v]) => [k, v ?? undefined])) };
        return json({ row: { ...was, filled, text: fillText(filled) } });
      }
      if (url.includes("/own?kinds=rate")) return json({ items: { rate: [{ id: "h1", at: T(-9), name: "Half day", price: 1111 }] } });
      if (url.includes("?templates")) return json({ templates: [{ ...CONTRACT_TEMPLATES[0], body: body.replace("Deliverables: {photos}", "Deliverables: to be set") }] });
      if (url.includes("?all")) return json({ contracts: rows });
      return json({ error: "Off." }, 404);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const show = async () => {
  const view = render(
    <>
      <OwnToast bottom="0" />
      <ContractsDesk leads={leads} size="wide" open={() => undefined} />
    </>,
  );
  await screen.findByRole("group", { name: "Jonah Pike" });
  return view;
};
const last = () => sent.at(-1)!.body;
const side = (name: string) => within(screen.getByRole("group", { name }));

it("shows who needs one, with a late signature in red, and what a draft still lacks", async () => {
  await show();
  const need = within(screen.getByRole("region", { name: "Needs you" }));
  expect(need.getByText("Not signed, 6 days").hasAttribute("data-late")).toBe(true);
  expect(side("Jonah Pike").getByText(/^To fill before it can go out: .*deposit/)).toBeTruthy();
  expect(side("Jonah Pike").getByRole("button", { name: "Open lead" })).toBeTruthy();
});

it("offers the new numbers once, sends only what changed, and takes it back with Undo", async () => {
  await show();
  await side("Jonah Pike").findByText(/price \$999 to \$1,111/);
  fireEvent.click(screen.getByRole("button", { name: "Use the new numbers" }));
  await waitFor(() => expect(sent.at(-1)!.body).toEqual({ id: "A".repeat(16), fields: { fee: 1111 } }));
  expect(screen.queryByText(/price \$999 to/)).toBeNull();
  await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(sent.at(-1)!.body).toEqual({ id: "A".repeat(16), fields: { fee: 999 } }));
});

it("keeps it as written, and does not ask again", async () => {
  await show();
  fireEvent.click(await screen.findByRole("button", { name: "Keep it as written" }));
  await waitFor(() => expect(sent.at(-1)!.body.fields).toEqual({ kept: "price $999 to $1,111" }));
  expect(screen.queryByRole("button", { name: "Keep it as written" })).toBeNull();
});

it("writes a typed line into the paper at once, and a failed save gives it back", async () => {
  await show();
  fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Pier 7" } });
  expect(side("Jonah Pike").getAllByText("Pier 7").length).toBeGreaterThan(0);
  down = true;
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByText(/^Not saved/);
  expect((screen.getByLabelText("Location") as HTMLInputElement).value).toBe("Pier 7");
  // Another contract does not open over what he typed.
  fireEvent.click(screen.getByRole("button", { name: "Noor Vale" }));
  expect(screen.getByRole("group", { name: "Jonah Pike" })).toBeTruthy();
});

it("reads one that is out and never sends: a nudge is only words", async () => {
  await show();
  fireEvent.click(screen.getByRole("button", { name: "Noor Vale" }));
  expect(side("Noor Vale").queryByLabelText("Location")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Write a nudge" }));
  expect((screen.getByLabelText(/^Nudge/) as HTMLTextAreaElement).value).toMatch(/^Hi Noor, your contract/);
  expect(sent).toEqual([]);
});

it("asks who a new one is for, and offers nobody who has one waiting", async () => {
  await show();
  fireEvent.click(screen.getByRole("button", { name: "New contract" }));
  fireEvent.click(screen.getByRole("button", { name: "Write the draft" }));
  expect(screen.getByRole("alert").textContent).toBe("Pick who it is for.");
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: /Who for/ }));
  expect(await screen.findByRole("option", { name: "Ana Vale" })).toBeTruthy();
  expect(screen.queryByRole("option", { name: "Noor Vale" })).toBeNull();
  fireEvent.click(screen.getByRole("option", { name: "Ana Vale" }));
  fireEvent.click(screen.getByRole("button", { name: "Write the draft" }));
  await waitFor(() => expect(sent).toEqual([{ method: "POST", body: { lead: "ana", rate: "headshots", fresh: true } }]));
  await screen.findByRole("group", { name: "Ana Vale" });
});

it("offers his saved template the new fields, and changes it only when he presses", async () => {
  await show();
  fireEvent.click(await screen.findByRole("button", { name: /^Photography Services Agreement/ }));
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Fill them in" }));
  await waitFor(() => expect((sent.at(-1)!.body.templates as { body: string }[])[0].body).toBe(body));
});

it("clears the old rate's numbers when he picks another as his first edit", async () => {
  rows = [row("A", "jonah", "Jonah Pike", { rate: "headshots", name: "Headshots", fee: 400, deposit: 200, photos: "3 retouched photos", length: "45 minutes", back: "3 business days" })];
  await show();
  fireEvent.click(side("Jonah Pike").getByRole("combobox", { name: /^Rate/ }));
  fireEvent.click(await screen.findByRole("option", { name: "Half day" }));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(last().fields).toEqual({ rate: "h1", name: "Half day", fee: 1111, deposit: null, photos: null, length: null, back: null });
});

it("clears a line as the first edit", async () => {
  rows = [row("A", "jonah", "Jonah Pike", { ...half, fee: 1111, usage: "Personal use" })];
  await show();
  fireEvent.change(screen.getByLabelText("Usage"), { target: { value: "" } });
  expect((screen.getByLabelText("Usage") as HTMLInputElement).value).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(last().fields).toEqual({ usage: null }));
});

it.each([
  ["left the list", () => [rows[1]]],
  ["went out", () => [{ ...rows[0], sentAt: T(0) }, rows[1]]],
])("never saves typed words into another contract, or says saved, when theirs %s", async (_, after) => {
  const view = await show();
  fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Pier 7" } });
  view.unmount();
  rows = after();
  render(<ContractsDesk leads={leads} size="wide" open={() => undefined} />);
  const note = within(await screen.findByRole("region", { name: "Not saved" }));
  expect(note.getByText("Pier 7")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Noor Vale" }));
  expect(screen.getByRole("group", { name: "Noor Vale" })).toBeTruthy();
  expect(note.getByText("Pier 7")).toBeTruthy();
  fireEvent.click(note.getByRole("button", { name: "Drop these words" }));
  expect(screen.queryByRole("region", { name: "Not saved" })).toBeNull();
  expect(sent).toEqual([]);
});

it("keeps what he typed since when he takes a save back", async () => {
  await show();
  fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Pier 7" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  fireEvent.change(screen.getByLabelText("Final payment"), { target: { value: "Friday" } });
  fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
  await waitFor(() => expect(last().fields).toEqual({ location: null }));
  await waitFor(() => expect((screen.getByLabelText("Location") as HTMLInputElement).value).toBe(""));
  expect((screen.getByLabelText("Final payment") as HTMLInputElement).value).toBe("Friday");
});

it("does not write a template over one that changed meanwhile", async () => {
  await show();
  fireEvent.click(await screen.findByRole("button", { name: /^Photography Services Agreement/ }));
  const saved = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    url.includes("?templates") && !init?.method ? Promise.resolve(json({ templates: [{ ...CONTRACT_TEMPLATES[0], body: "Newer terms" }] })) : saved(url, init),
  );
  fireEvent.click(screen.getByRole("button", { name: "Fill them in" }));
  await screen.findByText(/changed somewhere else/);
  expect(sent).toEqual([]);
  expect(screen.getByText("Newer terms")).toBeTruthy();
});
