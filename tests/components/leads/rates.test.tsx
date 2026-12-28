import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { forgetOwn, OwnToast } from "@/components/leads/own";
import { RatesDesk } from "@/components/leads/rates";
import { json } from "./leads-fixtures";

/* The Rates page over a made-up store. Private figures here are made up. */

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20_000 });
let rates: object[];
let sent: { method: string; body: { kind: string; item: Record<string, unknown>; fields?: string[] } }[];
let reply: string;
let down: boolean;
const half = { id: "h1", at: "2026-12-20T10:00:00.000Z", name: "Half day", price: 1111 };

beforeEach(() => {
  forgetOwn();
  rates = [half];
  sent = [];
  reply = "Thanks for writing.";
  down = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method && init.method !== "GET") {
        const body = JSON.parse(String(init.body));
        sent.push({ method: init.method, body });
        return down ? json({ error: "Try again." }, 500) : json({ item: body.item });
      }
      if (url.includes("/own?kinds=rate")) return json({ items: { rate: rates } });
      if (url.includes("/api/contract?templates")) return json({ templates: [] });
      if (url.endsWith("/templates")) return json({ templates: [{ id: "q", name: "Quote", subject: "", body: reply }] });
      return json({ error: "Off." }, 404);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const show = (toTemplates = vi.fn()) => (render(<><OwnToast bottom="0" /><RatesDesk size="wide" toTemplates={toTemplates} /></>), toTemplates);
const panel = (name: string) => within(screen.getByRole("region", { name }));

it("opens on Portraits, and shows where a rate goes", async () => {
  show();
  expect(panel("Portraits").getByText("Booking page")).toBeTruthy();
  fireEvent.click(panel("On the site").getByRole("button", { name: /^Weddings/ }));
  expect(panel("Weddings").getByText("By quote, with a call")).toBeTruthy();
});

it("changes a private rate, and keeps the drafts out of it until the switch is on", async () => {
  show();
  fireEvent.click(await panel("Only you").findByRole("button", { name: /^Half day/ }));
  const form = panel("Half day");
  expect(form.getByText("Off. Drafts are not given it")).toBeTruthy();
  fireEvent.click(form.getByRole("switch", { name: /Reply drafts may mention it/ }));
  expect(form.getByText("Half day, $1,111")).toBeTruthy();
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0].body).toMatchObject({ kind: "rate", item: { id: "h1", price: 1111, reply: true } });
});

it("does not lose a rate he is typing when he presses another", async () => {
  show();
  fireEvent.click(await panel("Only you").findByRole("button", { name: /^Half day/ }));
  fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Half day, brand" } });
  fireEvent.click(panel("On the site").getByRole("button", { name: /^Headshots/ }));
  expect(await screen.findByText("Save or cancel the one that is open first.")).toBeTruthy();
  expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe("Half day, brand");
});

it("brings his words back when the save fails", async () => {
  down = true;
  show();
  fireEvent.click(await panel("Only you").findByRole("button", { name: /^Half day/ }));
  fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Half day, brand" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText(/Not saved. Try again/)).toBeTruthy();
  expect((await screen.findByLabelText(/^Name/) as HTMLInputElement).value).toBe("Half day, brand");
});

it("never saves back an old price or switch that another device changed under the open form", async () => {
  rates = [{ ...half, reply: true }];
  show();
  fireEvent.click(await panel("Only you").findByRole("button", { name: /^Half day/ }));
  rates = [{ ...half, price: 1500 }];
  fireEvent.change(screen.getByLabelText(/^Length/), { target: { value: "3 hours" } });
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => expect((screen.getByRole("switch") as HTMLInputElement).checked).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0].body.fields).toEqual(["length"]);
  expect(sent[0].body.item).toMatchObject({ price: 1500, length: "3 hours" });
  expect(sent[0].body.item.reply).toBeUndefined();
});

it("keeps a new rate with no name yet, says what is missing, and does not send it", async () => {
  show();
  await panel("Only you").findByRole("button", { name: /^Half day/ });
  fireEvent.click(screen.getByRole("button", { name: "Add a rate" }));
  fireEvent.change(screen.getByLabelText(/^Photos/), { target: { value: "12 retouched photos" } });
  fireEvent.click(panel("On the site").getByRole("button", { name: /^Headshots/ }));
  expect((screen.getByLabelText(/^Photos/) as HTMLInputElement).value).toBe("12 retouched photos");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("The rate needs a name.")).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Mini" } });
  expect(await screen.findByText("Type a price above zero.")).toBeTruthy();
  expect(sent).toEqual([]);
});

it("holds what he typed while he is on another page", async () => {
  show();
  fireEvent.click(await panel("Only you").findByRole("button", { name: /^Half day/ }));
  fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Half day, brand" } });
  cleanup();
  show();
  expect((await screen.findByLabelText(/^Name/) as HTMLInputElement).value).toBe("Half day, brand");
});

it("brings a failed save back over another rate he only opened", async () => {
  rates = [half, { ...half, id: "h2", name: "Full day" }];
  down = true;
  show();
  fireEvent.click(await panel("Only you").findByRole("button", { name: /^Half day/ }));
  fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Half day, brand" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  fireEvent.click(panel("Only you").getByRole("button", { name: /^Full day/ }));
  await waitFor(() => expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe("Half day, brand"));
  expect(screen.getAllByRole("alert").some((a) => /Not saved. Try again/.test(a.textContent ?? ""))).toBe(true);
});

it("stops naming a number he says is fine", async () => {
  reply = "Late fee $55.";
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Fine as is" }));
  await waitFor(() => expect(screen.queryByText(/matches no rate/)).toBeNull());
  expect(sent[0].body.kind).toBe("setting");
});

it("names an old price left in a saved reply, and goes to the templates", async () => {
  reply = "Portraits are $777.";
  const toTemplates = show();
  expect(await screen.findByText('Your reply "Quote" says $777.')).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open templates" }));
  expect(toTemplates).toHaveBeenCalled();
});
