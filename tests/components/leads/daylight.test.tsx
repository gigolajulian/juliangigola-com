import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, configure, fireEvent, render, waitFor } from "@testing-library/react";
import { HoursBoard } from "@/components/leads/desk-calendar/hours";
import { LeadsDesk } from "@/components/leads/desk";
import type { LeadSummary } from "@/lib/leads/leads";
import { refreshMail } from "@/components/leads/mail-state";
import { inv, json, lead } from "./leads-fixtures";

/* Today in Daylight (components/leads/daylight.tsx): the line, the person beside it, and a Send that only reaches the one shown. Fake people only. */

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const at = (min: number) => new Date(Date.now() - min * 60e3).toISOString();
const DAY = 1440;
const wrote = (id: string, min: number, o: Partial<LeadSummary> = {}) =>
  lead(id, { name: `${id[0].toUpperCase()}${id.slice(1)} Vale`, kind: "Portraits", stageAt: at(min), lastAt: at(min), mail: { at: at(min), in: true } as never, unread: true, rev: 1, snippet: `${id} asks`, ...o });
const mailOf = (id: string, min: number, o: object = {}) => ({
  id: `m-${id}`,
  thread: `t-${id}`,
  category: "portrait",
  state: "new",
  received: Date.parse(at(min)),
  body: { from: `${id}@x.com`, name: id, subject: "Portraits", text: `The whole message from ${id}` },
  ...o,
});
type Sent = { path: string; body: Record<string, unknown> };

let suggestions: unknown[] = [];
/** The desk over made-up leads. `answer` stands in for one write. */
function desk(rows: LeadSummary[], { mail = [], invoices = [], answer }: { mail?: unknown[]; invoices?: unknown[]; answer?: (s: Sent) => Promise<Response> | undefined } = {}) {
  const store = new Map<string, Record<string, unknown>>(rows.map((l) => [l.id!, { ...l }]));
  const sent: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace("/api/leads", "");
      if (init?.method && init.method !== "GET") {
        const s = { path, body: JSON.parse(String(init.body)) };
        sent.push(s);
        const own = await answer?.(s);
        if (own) return own;
        if (path === "/desk") return json({ draft: { text: `Hi, a draft for [[${s.body.id}]].`, template: false }, learned: [] });
        if (path === "/draft") return json({ draft: { id: "g1", messageId: "gm1" } }, 201);
        if (path === "/send") return json({ status: "sent" });
        const l = store.get(s.body.id as string)!;
        Object.assign(l, { rev: (l.rev as number) + 1 });
        if (s.body.snoozeUntil !== undefined) l.snoozeUntil = s.body.snoozeUntil || undefined;
        return json({ lead: { ...l, events: [] } });
      }
      const id = /\?id=(\w+)/.exec(path)?.[1];
      if (id) return json({ lead: { ...store.get(id), events: [{ at: at(9), kind: "wrote", ref: `ref-${id}` }] } });
      if (path === "") return json({ leads: [...store.values()] });
      if (path === "/desk") return json({ mail });
      if (path === "/import/suggest") return json({ suggestions });
      if (path === "/invoices") return json({ invoices });
      if (path === "/track") return json({ leads: tracks });
      if (path === "/tasks") return json({ tasks: [] });
      if (path === "/templates") return json({ templates: [] });
      if (url.includes("traffic")) return json({ visits: 0, days: [] });
      return json({ error: "Off." }, 404);
    }),
  );
  render(<LeadsDesk />);
  return { sent, to: (p: string) => sent.filter((s) => s.path === p), change: (id: string, o: object) => void Object.assign(store.get(id)!, o) };
}
const wait = (ms = 40) => act(() => vi.advanceTimersByTimeAsync(ms));
const all = (css: string) => [...document.querySelectorAll<HTMLElement>(css)];
const one = (css: string) => document.querySelector<HTMLElement>(css);
const button = (name: string, within = "body") => all(`${within} button`).find((b) => (b.getAttribute("aria-label") ?? b.textContent)?.trim() === name)!;
const onScreen = () => all("[data-key-row]").map((r) => r.dataset.keyRow);
const pane = () => one(".jgd-rec h2")?.textContent;
const box = () => one("[data-reply]") as HTMLTextAreaElement;
const key = (k: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k });
const send = (n: string) => fireEvent.click(button(`Send to ${n}`, ".jgd-rec"));
const ready = async (n: number) => {
  await waitFor(() => expect(onScreen()).toHaveLength(n));
  await wait(600);
};
// 8:40 PM in San Jose, so "today" never turns while a test runs.
const NOW = Date.parse("2027-01-01T20:40:00-08:00");
let narrow = false;
const tracks = {};

beforeEach(() => {
  narrow = false;
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  localStorage.clear();
  localStorage.setItem("jg-deskcolor", "1");
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: /max-width/.test(q) ? narrow : false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
});
afterEach(() => {
  act(() => refreshMail());
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const three = () => [wrote("ana", 5), wrote("bo", 60), wrote("cy", 120)];
const mails = () => [mailOf("ana", 5), mailOf("bo", 60), mailOf("cy", 120)];

describe("Today in Daylight", () => {
  it("is the look unless this device turned it off", async () => {
    localStorage.setItem("jg-daylight", "0");
    desk(three());
    await ready(3);
    expect(one("[data-daylight]")).toBeNull();
    expect(one(".jgd")).toBeNull();
  });

  it("draws them by time, opens on the newest, and folds the cold ones", async () => {
    desk([...three(), wrote("old", 34 * DAY)]);
    await ready(3);
    expect(onScreen()).toEqual(["cy", "bo", "ana"]);
    expect(pane()).toBe("Ana Vale");
    fireEvent.click(all(".jgd-folds button").find((b) => b.textContent?.startsWith("Going cold"))!);
    expect(onScreen()).toEqual(["cy", "bo", "ana", "old"]);
  });

  it("moves, writes and puts off by key, and no key acts while he writes", async () => {
    desk(three(), { mail: mails() });
    await ready(3);
    key("k");
    expect(pane()).toBe("Bo Vale");
    await wait(600);
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(document.activeElement).toBe(box());
    key("e");
    expect(onScreen()).toHaveLength(3);
    key("Escape");
    expect(document.activeElement).not.toBe(box());
    key("e");
    await wait(600);
    expect(onScreen()).toEqual(["cy", "ana"]);
  });

  it("sends only to the one shown: a second press that lands on the next person does nothing", async () => {
    const d = desk(three(), { mail: mails() });
    await ready(3);
    await waitFor(() => expect(box().value).toBe("Hi, a draft for m-ana."));
    send("Ana");
    await wait(100);
    const next = pane()!;
    expect(next).not.toBe("Ana Vale");
    send(next.split(" ")[0]);
    fireEvent.click(button("Done", ".jgd-rec"));
    fireEvent.click(button("Tomorrow", ".jgd-rec"));
    await wait(25_000);
    expect(d.to("/draft").map((s) => s.body.to)).toEqual(["ana@x.com"]);
    expect(d.to("/send")).toHaveLength(1);
    expect(onScreen()).toHaveLength(2);
  });

  it("leaves the caret in the reply when someone above comes back", async () => {
    let fail = () => {};
    desk(three(), { mail: mails(), answer: (s) => (s.body.snoozeUntil ? new Promise((r) => (fail = () => void json({ error: "No" }, 500).then(r))) : undefined) });
    await ready(3);
    key("k");
    key("k");
    await wait(600);
    key("e");
    await wait(600);
    expect(pane()).toBe("Bo Vale");
    act(() => box().focus());
    fail();
    await waitFor(() => expect(onScreen()).toEqual(["cy", "bo", "ana"]));
    await wait(100);
    expect(document.activeElement).toBe(box());
  });

  it("keeps his words for each person when he looks at another", async () => {
    desk(three(), { mail: mails() });
    await ready(3);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "My own words" } });
    fireEvent.click(one('[data-key-row="bo"] button')!, { detail: 1 });
    await wait(600);
    expect(pane()).toBe("Bo Vale");
    expect(box().value).not.toBe("My own words");
    fireEvent.click(one('[data-key-row="ana"] button')!, { detail: 1 });
    expect(box().value).toBe("My own words");
  });

  it("puts a late bill by its own day, in red, and still says when the calendar did not load", async () => {
    desk([wrote("ana", 5), wrote("bo", 60, { stage: "Invoiced" })], { invoices: [inv("7", { lead: "bo", date: "2026-12-01", b: { due: "2026-12-26" } as never, sentAt: at(9) })] });
    await ready(2);
    await waitFor(() => expect(document.body.textContent).toContain("The calendar did not load"));
    const row = one('[data-key-row="bo"]')!;
    expect(row.querySelector(".jgd-band")!.textContent).toBe("6 dayslate");
    expect(row.querySelector("[data-late]")).toBeTruthy();
  });

  it("opens their card on a phone, with no one beside the line", async () => {
    narrow = true;
    desk(three(), { mail: mails() });
    await ready(3);
    expect(pane()).toBeUndefined();
    fireEvent.click(one('[data-key-row="bo"] button')!);
    await wait(300);
    expect(one(".jgt-stage>article h2")?.textContent).toBe("Bo Vale");
  });

  it("clears them in his order, not the order on the line", async () => {
    desk(three());
    await ready(3);
    fireEvent.click(button("Clear them one by one"));
    await wait(300);
    expect(one(".jgt-stage>article h2")?.textContent).toBe("Ana Vale");
    fireEvent.click(button("Done", "dialog"));
    await wait(700);
    expect(one(".jgt-stage>article h2")?.textContent).toBe("Bo Vale");
  });

  it("keeps every page of the desk in the menu or under More", async () => {
    desk(three());
    await ready(3);
    const nav = () => all("nav button").map((b) => b.textContent);
    expect(nav()).toEqual(["Today", "Leads3", "Calendar", "Money", "More"]);
    fireEvent.click(all("nav button").at(-1)!);
    await wait(300);
    const page = one("[role=main]")!.textContent!;
    for (const p of ["To do", "Rates and contracts", "Numbers", "Settings", "Proofs", "New lead", "Export CSV"]) expect(page).toContain(p);
  });
});

describe("Leads in Daylight", () => {
  const names = () => all(".jgd-mid [data-lead-id]").map((r) => r.dataset.leadId);
  const row = (id: string) => one(`.jgd-row[data-lead-id="${id}"]`)!;
  const title = () => one(".jgd-mid h1")?.textContent;
  const leadsPage = async (rows: LeadSummary[], o: Parameters<typeof desk>[1] = {}, waits = rows.filter((l) => l.mail).length) => {
    const d = desk(rows, o);
    await ready(waits);
    fireEvent.click(all("button, a, [role=tab]").find((b) => /^\d*\s*Leads\s*\d*$/.test(b.textContent?.trim() ?? ""))!);
    await waitFor(() => expect(title()).toMatch(/\d+ leads?$/));
    await wait(600);
    return d;
  };
  const quiet = (id: string, o: Partial<LeadSummary> = {}) => wrote(id, 2 * DAY, { mail: undefined, unread: false, stage: "Delivered", when: "2026-12-20T21:00:00Z", ...o });

  it("sends only to the one shown, and then offers no second send", async () => {
    const d = await leadsPage(three(), { mail: mails() });
    expect(names()).toEqual(["ana", "bo", "cy"]);
    expect(pane()).toBe("Ana Vale");
    fireEvent.click(row("bo"));
    expect(pane()).toBe("Bo Vale");
    await wait(600);
    fireEvent.change(box(), { target: { value: "Yes, the 16th works." } });
    send("Bo");
    expect(pane()).toBe("Bo Vale");
    expect(box()).toBeNull();
    expect(one(".jgd-rec")?.textContent).toContain("You answered Bo");
    await wait(21_000);
    await waitFor(() => expect(d.to("/send")).toHaveLength(1));
    expect(JSON.stringify(d.to("/draft"))).toContain("bo@x.com");
    expect(names()).toContain("bo");
  });

  it("takes no press in the moment Send comes back", async () => {
    const d = await leadsPage(three(), { mail: mails() });
    fireEvent.change(box(), { target: { value: "Yes." } });
    send("Ana");
    expect(box()).toBeNull();
    await wait(600);
    fireEvent.click(all("button").find((b) => b.textContent?.trim() === "Undo")!);
    await waitFor(() => expect(box()).not.toBeNull());
    expect(box().value).toBe("Yes.");
    send("Ana");
    expect(box()).not.toBeNull();
    await wait(21_000);
    expect(d.to("/send")).toHaveLength(0);
  });

  it("keeps a late bill's reminder after Done, with the focus on their row", async () => {
    await leadsPage([quiet("ana")], { invoices: [inv("1042", { lead: "ana", sentAt: at(60 * DAY) } as never)] }, 1);
    const before = one(".jgd-rec h3")?.textContent;
    fireEvent.click(button("Done", ".jgd-rec"));
    await wait(100);
    expect(one(".jgd-rec h3")?.textContent).toBe(before);
    expect(document.activeElement).toBe(row("ana"));
  });

  it("keeps a lead with nothing to do on the line, with no Done or Tomorrow", async () => {
    await leadsPage([wrote("ana", 5), quiet("dee")], { mail: [mailOf("ana", 5)] });
    expect(names()).toEqual(["ana", "dee"]);
    expect(row("dee").textContent).toContain("Dec 20");
    fireEvent.click(row("dee"));
    await wait(600);
    expect(pane()).toBe("Dee Vale");
    expect(button("Done", ".jgd-rec")).toBeUndefined();
    expect(button("Tomorrow", ".jgd-rec")).toBeUndefined();
  });

  it("opens the card instead on a narrow screen", async () => {
    narrow = true;
    await leadsPage(three(), { mail: mails() });
    expect(one(".jgd-rec")).toBeNull();
    expect(row("bo").getAttribute("aria-pressed")).toBeNull();
  });

  describe("the lead's own page", () => {
    const LEAD = ".jgdl";
    const openPage = async (id: string) => {
      const d = await leadsPage(three(), { mail: mails() });
      if (row(id).getAttribute("aria-pressed") !== "true") fireEvent.click(row(id));
      await wait(600);
      fireEvent.click(button("Open", ".jgd-rec"));
      await waitFor(() => expect(one(LEAD)).not.toBeNull());
      await wait(600);
      return d;
    };
    const who = () => one(`${LEAD} h1`)?.textContent;
    const press = (n: string) => fireEvent.click(button(n, LEAD));

    it("sends only to the one whose page it is, once, with Undo", async () => {
      const d = await openPage("bo");
      expect(who()).toBe("Bo Vale");
      fireEvent.change(box(), { target: { value: "Yes, the 16th works." } });
      button("Send to Bo", LEAD).focus();
      press("Send to Bo");
      await wait(50);
      expect(box()).toBeNull();
      expect(button("Send to Bo", LEAD)).toBeUndefined();
      for (const n of ["Write reply", "Send to Bo"]) expect(button(n, LEAD), n).toBeUndefined();
      expect(document.activeElement?.className).toBe("jgd-now");
      expect(all("button").some((b) => /^Undo/.test(b.textContent ?? ""))).toBe(true);
      expect(d.to("/send")).toHaveLength(0);
      await wait(21_000);
      await waitFor(() => expect(d.to("/send")).toHaveLength(1));
      expect(JSON.stringify(d.to("/draft"))).toContain("bo@x.com");
      // Sent: he may write again, in the sheet.
      await waitFor(() => expect(button("Write reply", LEAD)).toBeTruthy());
    });

    it("has the box for a first answer: nobody has written in either direction", async () => {
      await leadsPage(three().map((l) => (l.id === "bo" ? { ...l, mail: undefined } : l)) as never, { mail: [] }, 3);
      fireEvent.click(row("bo"));
      await wait(600);
      fireEvent.click(button("Open", ".jgd-rec"));
      await waitFor(() => expect(box()).not.toBeNull());
      expect(button("Send to Bo", LEAD).hasAttribute("disabled") || button("Send to Bo", LEAD).getAttribute("aria-disabled") === "true").toBe(true);
      expect(button("Write reply", LEAD)).toBeUndefined();
    });

    it("keeps the Instagram suggestions to one line until opened", async () => {
      suggestions = [{ id: "s1", item: { name: "Kit Lane", kind: "portrait", lastAt: at(9) } }];
      try {
        await leadsPage(three(), { mail: mails() });
        const head = await waitFor(() => all("button").find((b) => /^Suggested from Instagram/.test(b.textContent ?? ""))!);
        await waitFor(() => expect(head.getAttribute("aria-expanded")).toBe("false"));
        fireEvent.click(head);
        expect(head.getAttribute("aria-expanded")).toBe("true");
        expect(button("Dismiss all")).toBeTruthy();
      } finally {
        suggestions = [];
      }
    });

    it("says the subject, and keeps the sheet beside a late bill's reminder", async () => {
      const bill = inv("1042", { lead: "bo", sentAt: at(60 * DAY) } as never);
      await leadsPage(three().map((l) => (l.id === "bo" ? { ...l, invoices: [bill] } : l)) as never, { mail: mails(), invoices: [bill] });
      fireEvent.click(row("bo"));
      await wait(600);
      fireEvent.click(button("Open", ".jgd-rec"));
      await waitFor(() => expect(one(LEAD)?.textContent).toContain("Subject: Invoice 1042"));
      expect(button("Write reply", LEAD)).toBeTruthy();
    });

    it("walks the list it came from, and a press that lands on the next lead sends nothing", async () => {
      const d = await openPage("ana");
      press("Next lead");
      await waitFor(() => expect(who()).toBe("Bo Vale"));
      await waitFor(() => expect(button("Send to Bo", LEAD)).toBeTruthy());
      fireEvent.change(box(), { target: { value: "Yes." } });
      fireEvent.click(button("Send to Bo", LEAD));
      await wait(21_000);
      expect(d.to("/send")).toHaveLength(0);
      press("Next lead");
      await waitFor(() => expect(who()).toBe("Cy Vale"));
      press("Previous lead");
      await waitFor(() => expect(who()).toBe("Bo Vale"));
      await waitFor(() => expect(box().value).toBe("Yes."));
    });

    it("keeps every part of the job on the page", async () => {
      await openPage("ana");
      for (const p of ["Session", "Money", "Contact", "Notes", "Stage and deal", "Tasks"]) expect(one(`${LEAD} .jgd-rec [aria-label="${p}"]`), p).not.toBeNull();
      expect(all(`${LEAD} .jgdl-road li`).length).toBeGreaterThan(4);
    });
  });
});

describe("Calendar in Daylight", () => {
  it("titles the page with the week, turns it, and keeps the details behind one button", async () => {
    desk(three(), { mail: mails() });
    await ready(3);
    fireEvent.click(all("button, a").find((b) => b.textContent?.trim() === "Calendar")!);
    await waitFor(() => expect(one(".jgp h1")?.textContent).toBe("Dec 28 to Jan 3"));
    expect(one(".dkc-hrs > i")).not.toBeNull();
    expect(one(".dkc-side")).toBeNull();
    fireEvent.click(button("Details"));
    expect(one(".dkc-side")?.textContent).toContain("Next");
    fireEvent.click(button("Later"));
    expect(one(".jgp h1")?.textContent).toMatch(/^Jan 4 to/);
    expect(one(".dkc-side")).not.toBeNull();
    fireEvent.click(button("Close", ".dkc-side"));
    expect(one(".dkc-side")).toBeNull();
  });
});

describe("Availability in Daylight on a phone", () => {
  const board = (rows: boolean) => {
    const save = vi.fn();
    render(<HoursBoard rows={rows} hours={{ week: [null, null, null, [780, 1140], null, null, null], days: {} } as never} today="2027-01-01" booked={() => 0} save={save} reads={null} />);
    return save;
  };
  it("is a row a day with its open hours lit, and the switch still saves", () => {
    const save = board(true);
    expect(one(".dkc-gridw")?.hidden).toBe(true);
    expect(all(".dkc-bar")).toHaveLength(7);
    expect(all(".dkc-bar i")).toHaveLength(1);
    fireEvent.click(all("[role=switch], input[type=checkbox]")[0]);
    expect(save.mock.calls[0][0].week[1]).toEqual([600, 1140]);
  });
  it("keeps the grid everywhere else", () => {
    board(false);
    expect(one(".dkc-gridw")?.hidden).toBe(false);
    expect(one(".dkc-bar")).toBeNull();
  });
});
