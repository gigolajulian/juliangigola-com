import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const ios = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/flags/leadsios", () => ({
  get LEADS_IOS() {
    return ios.on;
  },
}));

/* What the desk hands createSwipe, kept: the gesture is Astryx's (a full swipe fires the side's outermost entry, a tap fires
   an entry of an open row), so these tests call the entries the desk declared. */
const swipes = vi.hoisted(() => ({ made: [] as { leading?: Entry[]; trailing?: Entry[] }[] }));
type Entry = { id: string; label: string; hasRemoval?: boolean; onActivate: (e: { id: string; itemKey: undefined }) => void };
vi.mock("@astryxdesign/core/Swipe", async (orig) => {
  const a = await orig<typeof import("@astryxdesign/core/Swipe")>();
  return {
    ...a,
    createSwipe: (o: Parameters<typeof a.createSwipe>[0]) => (swipes.made.push(o as never), a.createSwipe(o)),
  };
});

import { LeadsDesk } from "@/components/leads/desk";
import { lead } from "./leads-fixtures";

// jsdom has no modal dialogs (a bottom sheet is one).
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const DAY = 86_400_000;
let patches: { snoozeUntil?: string; seen?: boolean; rev?: number }[] = [];
let unread = true;
let mm: typeof window.matchMedia;

beforeEach(() => {
  patches = [];
  unread = true;
  mm = window.matchMedia;
  window.matchMedia = ((q: string) => ({ ...mm(q), matches: q.includes("max-width: 760px") })) as typeof window.matchMedia;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      const ana = lead("a", { name: "Ana Ruiz", unread, stage: "Quoted" });
      if (init?.method === "PATCH") {
        const b = JSON.parse(String(init.body));
        patches.push(b);
        return Promise.resolve(Response.json({ lead: { ...ana, events: [], invoices: [], snoozeUntil: b.snoozeUntil || undefined, rev: 2 } }));
      }
      return Promise.resolve(
        Response.json(
          url.includes("templates") ? { templates: [] } : url.includes("traffic") ? { visits: 0, days: [] } : url.includes("id=") ? { lead: { ...ana, email: "ana@x.com", events: [], invoices: [] } } : { leads: [ana] },
        ),
      );
    }),
  );
});
afterEach(() => {
  swipes.made.length = 0;
  cleanup();
  window.matchMedia = mm;
  vi.unstubAllGlobals();
  ios.on = true;
});

const row = async () => (render(<LeadsDesk />), await screen.findByText("Ana Ruiz"));
const last = () => swipes.made.at(-1)!;
const fire = (e: Entry) =>
  act(() => {
    e.onActivate({ id: e.id, itemKey: undefined });
  });

describe("swipes on a phone row", () => {
  it("right is Reply; left is Snooze then Done, so a full swipe, which fires the outermost, is Done", async () => {
    await row();
    expect(last().leading?.map((e) => e.label)).toEqual(["Reply"]);
    expect(last().trailing?.map((e) => e.label)).toEqual(["Snooze", "Done"]);
    expect(last().trailing?.map((e) => !!e.hasRemoval)).toEqual([true, true]);
  });

  it("Done snoozes the lead for 30 days, says so, and Undo clears the snooze", async () => {
    await row();
    await fire(last().trailing!.at(-1)!);
    await waitFor(() => expect(patches).toHaveLength(1));
    const days = (Date.parse(patches[0].snoozeUntil!) - Date.now()) / DAY;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    expect(screen.getByText("Ana Ruiz is done")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(patches).toHaveLength(2));
    // it was unread, so it stays unread
    expect(patches[1]).toMatchObject({ snoozeUntil: "", seen: false });
    expect(screen.queryByText(/is done/)).toBeNull();
  });

  it("Undo puts a lead that was read back as read", async () => {
    unread = false;
    render(<LeadsDesk />);
    fireEvent.click(await screen.findByRole("button", { name: "Leads" }));
    await screen.findByText("Ana Ruiz");
    await fire(last().trailing!.at(-1)!);
    await waitFor(() => expect(patches).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]).toMatchObject({ snoozeUntil: "", seen: true });
  });

  it("Done takes the row off the Leads list (Astryx holds a removed row out until it goes) and Undo brings it back", async () => {
    render(<LeadsDesk />);
    fireEvent.click(await screen.findByRole("button", { name: "Leads" }));
    await screen.findByText("Ana Ruiz");
    await fire(last().trailing!.at(-1)!);
    await waitFor(() => expect(screen.queryAllByText("Ana Ruiz").filter((e) => !e.closest("[role=status],[role=alert]"))).toHaveLength(0));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Ana Ruiz")).toBeTruthy();
  });

  it("Snooze is the existing day, with no Done toast", async () => {
    await row();
    await fire(last().trailing![0]);
    await waitFor(() => expect(patches).toHaveLength(1));
    const days = (Date.parse(patches[0].snoozeUntil!) - Date.now()) / DAY;
    expect(days).toBeGreaterThan(0.99);
    expect(days).toBeLessThan(1.01);
    expect(screen.queryByText(/is done/)).toBeNull();
  });

  it("Reply opens the Reply sheet and sends nothing", async () => {
    await row();
    await fire(last().leading![0]);
    expect(await screen.findByRole("dialog", { name: /Reply to Ana/ })).toBeTruthy();
    expect(patches).toHaveLength(0);
  });

  it("flag off: the rows declare no swipes of the new kind (the Leads list keeps its Tomorrow and Archived)", async () => {
    ios.on = false;
    render(<LeadsDesk />);
    fireEvent.click(await screen.findByRole("button", { name: "Leads" }));
    expect(await screen.findByText("Ana Ruiz")).toBeTruthy();
    expect(swipes.made).toHaveLength(0);
  });
});
