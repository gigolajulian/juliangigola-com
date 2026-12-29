import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, configure, fireEvent, render, waitFor } from "@testing-library/react";
import { LeadsDesk } from "@/components/leads/desk";
import type { LeadSummary } from "@/lib/leads/leads";
import { inv, json, lead } from "./leads-fixtures";

/* Today: who is waiting, and clearing them one by one (components/leads/color-today.tsx, clear.tsx, waiting.ts). Fake people only. */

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
      if (path === "/invoices") return json({ invoices });
      if (path === "/tasks") return json({ tasks: [] });
      if (path === "/templates") return json({ templates: [] });
      if (url.includes("traffic")) return json({ visits: 0, days: [] });
      return json({ error: "Off." }, 404);
    }),
  );
  render(<LeadsDesk />);
  return { sent, to: (p: string) => sent.filter((s) => s.path === p) };
}
const wait = (ms = 40) => act(() => vi.advanceTimersByTimeAsync(ms));
const all = (css: string) => [...document.querySelectorAll<HTMLElement>(css)];
const one = (css: string) => document.querySelector<HTMLElement>(css);
const button = (name: string, within = "body") => all(`${within} button`).find((b) => (b.getAttribute("aria-label") ?? b.textContent)?.trim() === name)!;
const h1 = () => one("h1")?.textContent;
const onScreen = () => all("[data-key-row]").map((r) => r.dataset.keyRow);
const shown = () => one(".jgt-pane h2")?.textContent;
const card = () => one(".jgt-stage>article h2")?.textContent;
const said = () => all("[role=status]").map((e) => e.textContent).join(" ");
const key = (k: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k });
const ready = async (n: string) => {
  await waitFor(() => expect(h1()).toBe(n));
  await wait(300);
};
const three = () => [wrote("ana", 5), wrote("bo", 60), wrote("cy", 120)];
let narrow = false;

beforeEach(() => {
  narrow = false;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  localStorage.setItem("jg-deskcolor", "1");
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: /max-width/.test(q) ? narrow : false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Today, who is waiting", () => {
  it("lists who can still book first and folds the ones going cold", async () => {
    desk([wrote("old", 34 * DAY), wrote("bo", DAY + 90), wrote("ana", 5)]);
    await ready("Three people are waiting on you");
    expect(onScreen()).toEqual(["ana", "bo"]);
    expect(shown()).toBe("Ana Vale");
    fireEvent.click(one("button.jgt-gh")!);
    expect(onScreen()).toEqual(["ana", "bo", "old"]);
  });

  it("shows the whole message, the session with its price, and the draft, opening mail for the one shown only", async () => {
    const { to } = desk(three(), { mail: [mailOf("ana", 5), mailOf("bo", 60)] });
    await ready("Three people are waiting on you");
    const pane = one(".jgt-pane")!.textContent;
    expect(pane).toContain("The whole message from ana");
    expect(pane).toMatch(/Portraits, \$\d+/);
    await waitFor(() => expect(one(".jgt-pane .jgt-dr")!.textContent).toContain("a draft for m-ana"));
    expect(one(".jgt-pane mark")!.textContent).toBe("m-ana");
    expect(to("/desk").map((s) => s.body)).toEqual([{ id: "m-ana", do: "open" }]);
  });

  it("has words for no draft, no message, a draft that failed, and an address that is not mail", async () => {
    desk(
      [wrote("ana", 5), wrote("bo", 60), wrote("cy", 120, { mail: undefined, abandoned: { at: at(120) } as never, snippet: undefined }), wrote("di", 180, { email: "ig:@di" })],
      { mail: [mailOf("ana", 5)], answer: (s) => (s.path === "/desk" ? json({ error: "Off." }, 500) : undefined) },
    );
    await ready("Four people are waiting on you");
    const draft = () => one(".jgt-pane .jgt-dr")!.textContent;
    await waitFor(() => expect(draft()).toContain("The draft did not load."));
    expect(button("Try again")).toBeTruthy();
    key("j");
    expect([shown(), draft(), one(".jgt-pane blockquote")!.textContent]).toEqual(["Bo Vale", "No draft yet.", "bo asks"]);
    expect(button("Write a reply", ".jgt-pane")).toBeTruthy();
    key("j");
    expect(one(".jgt-pane blockquote")!.textContent).toBe("Left the booking page. Wrote nothing.");
    key("j");
    expect(draft()).toBe("No email address. Text or call from the lead.");
    expect(button("Open lead", ".jgt-pane")).toBeTruthy();
  });

  it("acts by key only on the one shown, and Z brings them back and shows them", async () => {
    const { sent } = desk(three());
    await ready("Three people are waiting on you");
    key("j");
    expect(shown()).toBe("Bo Vale");
    key("e");
    await wait();
    expect(sent.filter((s) => s.path === "").map((s) => s.body.id)).toEqual(["bo"]);
    expect([h1(), shown()]).toEqual(["Two people are waiting on you", "Cy Vale"]);
    key("z");
    await wait();
    expect([h1(), shown()]).toEqual(["Three people are waiting on you", "Bo Vale"]);
  });

  it("puts the row back and says so when the save fails", async () => {
    desk(three(), { answer: (s) => (s.path === "" ? json({ error: "No room." }, 500) : undefined) });
    await ready("Three people are waiting on you");
    fireEvent.click(button("Done", ".jgt-pane"));
    await waitFor(() => expect(said()).toContain("Ana Vale is back."));
    await wait(500);
    expect(onScreen()).toEqual(["ana", "bo", "cy"]);
  });

  it("draws the row closing, then takes it out", async () => {
    desk(three());
    await ready("Three people are waiting on you");
    fireEvent.click(button("Done", ".jgt-pane"));
    expect(all(".jgt-row[data-gone]")).toHaveLength(1);
    await wait(500);
    expect(all(".jgt-row[data-gone]")).toHaveLength(0);
    expect(all(".jgt-row")).toHaveLength(2);
  });

  it("puts a late bill in red with a reminder from its own numbers, and says Done leaves it unpaid", async () => {
    desk([wrote("a", 5, { stage: "Delivered", unread: false, mail: undefined })], { invoices: [inv("1042", { sentAt: at(60 * DAY) } as never)] });
    await ready("One person is waiting on you");
    expect(one(".jgt-row small")!.dataset.late).toBe("");
    expect(one(".jgt-pane blockquote")!.textContent).toMatch(/^Invoice 1042: \$800 was due on /);
    expect(one(".jgt-pane .jgt-dr")!.textContent).toContain("invoice 1042 for $800");
    fireEvent.click(button("Done", ".jgt-pane"));
    expect(said()).toContain("hidden for 30 days, still unpaid");
  });

  it("says so when everyone is answered", async () => {
    desk([wrote("ana", 5)]);
    await ready("One person is waiting on you");
    fireEvent.click(button("Done", ".jgt-pane"));
    await wait(500);
    expect(one(".jgt-zero h2")!.textContent).toBe("You have answered everyone");
    expect(button("Clear them one by one")).toBeUndefined();
  });
});

describe("clear them one by one", () => {
  const start = async (rows = three(), o: Parameters<typeof desk>[1] = {}) => {
    const d = desk(rows, o);
    await waitFor(() => expect(button("Clear them one by one")).toBeTruthy());
    await wait(300);
    fireEvent.click(button("Clear them one by one"));
    await wait(300);
    return d;
  };
  const D = ".jgt-one";
  const left = () => one(`${D} header p`)!.textContent;

  it("goes person by person with the next behind, counts down, and undoes in turn", async () => {
    await start();
    expect([card(), left(), one("[data-back]>p")!.textContent]).toEqual(["Ana Vale", "3 left", "Next: Bo Vale"]);
    fireEvent.click(button("Done", D));
    expect([card(), left()]).toEqual(["Bo Vale", "2 left"]);
    fireEvent.click(button("Tomorrow", D));
    expect([card(), left()]).toEqual(["Cy Vale", "1 left"]);
    await wait();
    fireEvent.click(button("Undo", D));
    expect(card()).toBe("Bo Vale");
    fireEvent.click(button("Undo", D));
    expect([card(), left()]).toEqual(["Ana Vale", "3 left"]);
  });

  it("takes E, J, K and Z, and none of them while he writes", async () => {
    const { sent } = await start();
    key("j");
    expect(card()).toBe("Bo Vale");
    key("k");
    key("e");
    expect(card()).toBe("Bo Vale");
    key("z");
    expect(card()).toBe("Ana Vale");
    const before = sent.length;
    fireEvent.click(button("Write a reply", D));
    const box = one(`${D} textarea`)!;
    expect(document.activeElement).toBe(box);
    for (const k of ["e", "j", "h", "Enter"]) fireEvent.keyDown(box, { key: k });
    expect([card(), sent.length]).toEqual(["Ana Vale", before]);
  });

  it("sends only by the Send button, 20 s later, once, in their thread, with the marks out", async () => {
    const { sent, to } = await start(three(), { mail: [mailOf("ana", 5)] });
    fireEvent.click(button("Reply", D));
    expect((one(`${D} textarea`) as HTMLTextAreaElement).value).toBe("Hi, a draft for m-ana.");
    fireEvent.change(one(`${D} textarea`)!, { target: { value: "My own words" } });
    fireEvent.click(button("Send to Ana", D));
    expect([card(), left()]).toEqual(["Bo Vale", "2 left"]);
    await wait(19_000);
    expect(sent.some((s) => s.path === "/draft" || s.path === "/send")).toBe(false);
    await wait(2_000);
    expect(to("/draft").map((s) => s.body)).toEqual([{ to: "ana@x.com", subject: "Re: Portraits", text: "My own words", track: true, replyTo: "m-ana" }]);
    expect(to("/send").map((s) => s.body)).toEqual([{ id: "g1", messageId: "gm1" }]);
    expect(said()).toContain("Sent to Ana Vale");
    expect(left()).toBe("2 left");
  });

  it("sends nothing when he undoes in time, and keeps his words", async () => {
    const { to } = await start();
    fireEvent.click(button("Write a reply", D));
    fireEvent.change(one(`${D} textarea`)!, { target: { value: "Wait" } });
    fireEvent.click(button("Send to Ana", D));
    await wait(5_000);
    fireEvent.click(button("Undo", D));
    await wait(30_000);
    expect(to("/draft").concat(to("/send"))).toEqual([]);
    expect([card(), left()]).toEqual(["Ana Vale", "3 left"]);
    expect(one(".jgt-stage>article .jgt-dr")!.textContent).toBe("Wait");
  });

  it("brings them back with his words when it does not go out, and tries the same Gmail draft again", async () => {
    let ok = false;
    const { to } = await start(three(), { answer: (s) => (s.path === "/send" && !ok ? json({ status: "unknown" }, 202) : undefined) });
    const write = () => fireEvent.click(button("Send to Ana", D));
    fireEvent.click(button("Write a reply", D));
    fireEvent.change(one(`${D} textarea`)!, { target: { value: "Hello" } });
    write();
    await wait(21_000);
    expect(said()).toContain("Ana Vale is back. No answer yet.");
    expect(left()).toBe("3 left");
    ok = true;
    key("k");
    key("k");
    fireEvent.click(button("Write a reply", D));
    write();
    await wait(21_000);
    expect(to("/draft")).toHaveLength(1);
    expect(to("/draft")[0].body.replyTo).toBe("ref-ana");
    expect(to("/send").map((s) => s.body.id)).toEqual(["g1", "g1"]);
    expect(left()).toBe("2 left");
  });

  it("ends on everyone answered, with Undo still there", async () => {
    await start([wrote("ana", 5)]);
    fireEvent.click(button("Done", D));
    expect(one(`${D} h2`)!.textContent).toBe("You have answered everyone");
    await wait();
    fireEvent.click(button("Undo", D));
    expect(card()).toBe("Ana Vale");
  });

  it("swipes right for Tomorrow and left for Done, goes back from a short one, and never sends", async () => {
    narrow = true;
    const { sent } = await start();
    const swipe = async (dx: number) => {
      const el = one(".jgt-stage>article")!;
      const p = (type: string, x: number) => {
        const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 300 });
        Object.assign(e, { pointerId: 1, pointerType: "touch" });
        Object.defineProperty(e, "isPrimary", { value: true });
        act(() => void el.dispatchEvent(e));
      };
      Object.defineProperty(el, "clientWidth", { value: 360, configurable: true });
      p("pointerdown", 180);
      for (let i = 1; i <= 5; i++) {
        await wait(40);
        p("pointermove", 180 + (dx * i) / 5);
      }
      p("pointerup", 180 + dx);
      await wait(100);
    };
    await swipe(30);
    expect(card()).toBe("Ana Vale");
    await swipe(150);
    expect([card(), said()]).toEqual(["Bo Vale", expect.stringContaining("Ana Vale: back")]);
    await swipe(-150);
    expect([card(), said()]).toEqual(["Cy Vale", expect.stringContaining("Bo Vale is done")]);
    expect(sent.some((s) => s.path === "/draft" || s.path === "/send")).toBe(false);
  });
});
