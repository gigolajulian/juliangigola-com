import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { COLOR_CSS } from "@/components/leads/color";
import { LeadsDesk } from "@/components/leads/desk";
import type { LeadSummary } from "@/lib/leads/leads";
import { json, lead } from "./leads-fixtures";

/* The desk in color (lib/flags/deskcolor.ts), on and off. Fake people only. */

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
type Sent = { path: string; method: string; body: Record<string, unknown> };

/** The desk over made-up leads, stored as the server stores them. `answer` stands in for one write. */
function desk(rows: LeadSummary[], { answer, contract = null, mail }: { mail?: unknown[]; answer?: (s: Sent) => Promise<Response> | undefined; contract?: unknown } = {}) {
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
      if (path === "/desk" && mail) return json({ mail });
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
const wait = (ms = 40) => act(() => new Promise((r) => setTimeout(r, ms)));
const find = <T extends HTMLElement = HTMLElement>(css: string) => waitFor(() => (expect(document.querySelector(css)).toBeTruthy(), document.querySelector<T>(css)!));
const all = (css: string) => [...document.querySelectorAll<HTMLElement>(css)];
const text = (s: string, css = "button,a") => all(css).find((e) => e.textContent?.trim() === s)!;
let narrow = false;
let mouse = true;
const go = async (name: string) => {
  fireEvent.click(all("nav button, nav a").find((e) => e.textContent?.includes(name))!);
  await wait();
};

beforeEach(() => {
  narrow = false;
  mouse = true;
  localStorage.clear();
  localStorage.setItem("jg-deskcolor", "1");
  // The look under Daylight, which has its own tests.
  localStorage.setItem("jg-daylight", "0");
  vi.stubGlobal("matchMedia", (q: string) => ({
    get matches() {
      return /max-width/.test(q) ? narrow : /reduced-motion/.test(q) ? !mouse : false;
    },
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the desk in color", () => {
  it("leaves the plain desk on a device that turned it off", async () => {
    localStorage.setItem("jg-deskcolor", "0");
    desk([wrote("ana", 1)]);
    const root = await find("[data-astryx-desk]");
    await wait();
    expect(root.dataset.color).toBeUndefined();
    expect(all(".jgc")).toHaveLength(0);
  });

  it("opens Today on who is waiting, and Tomorrow takes them off with an Undo", async () => {
    const { sent } = desk([wrote("ana", 1), wrote("bo", 2)]);
    await waitFor(() => expect(document.querySelector("h1")?.textContent).toBe("Two people are waiting on you"));
    fireEvent.click(text("Tomorrow"));
    await waitFor(() => expect(document.querySelector("h1")?.textContent).toBe("One person is waiting on you"));
    expect(sent.some((s) => s.body.snoozeUntil)).toBe(true);
    expect(await screen.findByRole("button", { name: "Undo" })).toBeTruthy();
  });

  it("says late in words on a card, not by red alone", async () => {
    desk([wrote("ana", 1, { stage: "Inquiry", stageAt: at(60 * 24 * 20) }), wrote("bo", 2, { stage: "Quoted", stageAt: at(1) })]);
    await find(".jgc-hi");
    await go("Leads");
    await find(".jgc-wall");
    const tag = (id: string) => document.querySelector(`[data-card="${id}"] .jgc-tag`)!.textContent;
    expect(tag("ana")).toBe("Inquiry, late");
    expect(tag("bo")).toBe("Quoted");
  });

  it("draws each open lead as a card, narrows by stage, and says when a stage is empty", async () => {
    desk([wrote("ana", 1), wrote("bo", 2, { stage: "Quoted" }), wrote("cy", 3, { stage: "Selecting" }), wrote("dee", 4, { outcome: "lost" } as Partial<LeadSummary>)]);
    await find(".jgc-hi");
    await go("Leads");
    await find(".jgc-wall");
    expect(all("[data-card]").map((e) => e.dataset.card).sort()).toEqual(["ana", "bo", "cy"]);
    const pick = (s: string) => fireEvent.click(all(".jgc-stages [role=radio]").find((e) => e.textContent === s)!);
    pick("Shot");
    await wait();
    expect(all("[data-card]").map((e) => e.dataset.card)).toEqual(["cy"]);
    pick("Delivered");
    await waitFor(() => expect(screen.getByText("Nobody is at Delivered.")).toBeTruthy());
  });

  it("leans a card to a mouse, not to touch or with reduced motion", async () => {
    desk([wrote("ana", 1)]);
    await find(".jgc-hi");
    await go("Leads");
    const face = await find("[data-tilt]");
    // jsdom has no PointerEvent fields of its own.
    const move = async (pointerType: string) => {
      const e = new MouseEvent("pointermove", { bubbles: true, clientX: 5, clientY: 5 });
      Object.defineProperty(e, "pointerType", { value: pointerType });
      face.dispatchEvent(e);
      await wait();
    };
    await move("touch");
    expect(face.hasAttribute("data-lean")).toBe(false);
    await move("mouse");
    expect(face.hasAttribute("data-lean")).toBe(true);
    mouse = false;
    await move("mouse");
    expect(face.hasAttribute("data-lean")).toBe(false);
  });

  it("keeps Calendar in the phone's bar while Mail is off, with the other views behind Filter", async () => {
    narrow = true;
    desk([wrote("ana", 1)]);
    await find(".jgc-hi");
    expect(text("Calendar", "nav button, nav a")).toBeTruthy();
    await go("Leads");
    fireEvent.click(text("Filter"));
    await wait();
    expect(all("[role=radio]").some((e) => e.textContent === "Board")).toBe(true);
  });

  it("gives the phone's bar Mail once it is on, and More then lists Calendar", async () => {
    narrow = true;
    desk([wrote("ana", 1)], { mail: [] });
    await find(".jgc-hi");
    await waitFor(() => expect(text("Mail", "nav button, nav a")).toBeTruthy());
    expect(text("Calendar", "nav button, nav a")).toBeUndefined();
    // Remembered for the next visit, before the mail has answered.
    expect(localStorage.getItem("jg-leads-mail")).toBe("1");
    await go("More");
    expect(screen.getByText("Calendar")).toBeTruthy();
  });

  it("fades the color to clear, so the LEADS app's Glass shows no hard edge under it", () => {
    const rule = COLOR_CSS.split("\n").find((l) => l.includes("::before,"))!;
    expect(rule).toContain("mask-image:linear-gradient(");
    expect(rule).not.toContain("var(--ground)");
  });
});
