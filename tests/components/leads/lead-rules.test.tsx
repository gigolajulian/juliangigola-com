import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LeadDesk } from "@/components/leads/lead";
import { OpenLeadPanel, Stage as StageBar } from "@/components/leads/lead-panel";
import { NewLeadDesk } from "@/components/leads/new-lead";
import { LeadSheets } from "@/components/leads/sheets";
import { daysOf } from "@/components/leads/today";
import { StatsDesk } from "@/components/leads/numbers";
import { dateTimeLabel, deskCall } from "@/lib/leads/lead-desk";
import type { Lead, LeadSummary } from "@/lib/leads/leads";
import { iso, lead as row } from "./leads-fixtures";

/* The lead page's own controls under lib/flags/leadrules.ts. */

const flag = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/flags/leadrules", () => ({
  get LEAD_RULES() {
    return flag.on;
  },
}));
vi.mock("@/lib/leads/lead-desk", async (actual) => ({ ...(await actual<typeof import("@/lib/leads/lead-desk")>()), deskCall: vi.fn() }));
const call = deskCall as unknown as Mock;
// jsdom has no modal dialogs (a bottom sheet is one).
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

beforeEach(() => void (flag.on = true));
afterEach(() => vi.unstubAllGlobals());

const quoted = { ...row("a", { name: "Ana Ruiz", stage: "Quoted" }), events: [], quote: 900 } as unknown as Lead;

type More = { contract?: object | null; link?: () => Response; log?: Lead["events"] };
/** The page on `lead`; a PATCH answers with `next(body)`. */
function setup(lead: Lead, next: (b: Record<string, unknown>) => Partial<Lead> = () => ({}), more: More = {}) {
  const sent: Record<string, unknown>[] = [];
  let now = lead;
  const { contract = null, link, log = [] } = more;
  const got = { proofs: [], templates: [], contract, url: contract && "https://juliangigola.com/contract/c1" };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (link && path.includes("?link=")) return link();
      if (init?.method !== "PATCH") return Response.json(got);
      const { id, ...b } = JSON.parse(String(init.body));
      expect(id).toBe("a");
      sent.push(b);
      now = { ...now, ...next(b) };
      return Response.json({ lead: now });
    }),
  );
  call.mockReset();
  call.mockImplementation(async (init?: { path?: string }) => (init?.path?.startsWith("/log") ? { log } : { lead: now }));
  render(
    <LeadDesk summary={lead as unknown as LeadSummary} onChange={() => {}} onBack={() => {}} reload={() => {}} templates={[]} others={[]} size="wide" />,
  );
  return sent;
}

describe("They said yes", () => {
  it("marks the yes with its day, and takes it back", async () => {
    const sent = setup(quoted, (b) => ({ quoteYes: b.quoteYes ? "2026-12-22T20:00:00Z" : undefined }));
    fireEvent.click(await screen.findByRole("button", { name: "They said yes" }));
    fireEvent.click(await screen.findByRole("button", { name: "Said yes Dec 22" }));
    await screen.findByRole("button", { name: "They said yes" });
    expect(sent).toEqual([{ quoteYes: true }, { quoteYes: false }]);
  });

  const draft = { id: "c1", to: { name: "Ana Ruiz", email: "ana@example.test" }, text: "Words" };
  const WAIT = "Sending waits for their yes";
  const button = (name: string) => screen.queryByRole("button", { name });

  it("lets him prepare the contract before it, and holds the send", async () => {
    setup(quoted, undefined, { contract: draft });
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(button("Save")).toBeTruthy();
    expect((button(WAIT) as HTMLButtonElement).getAttribute("aria-disabled") ?? String((button(WAIT) as HTMLButtonElement).disabled)).toBe("true");
    expect([button("Send"), button("Copy link")]).toEqual([null, null]);
    cleanup();
    setup({ ...quoted, quoteYes: iso }, undefined, { contract: draft });
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(button(WAIT)).toBeNull();
    expect(button("Send") && button("Copy link")).toBeTruthy();
  });

  it("asks the server before a sent contract's link is copied again", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const sent = { ...draft, sentAt: iso };
    setup({ ...quoted, quoteYes: iso }, undefined, { contract: sent, link: () => Response.json({ error: "They haven't said yes to the quote yet." }, { status: 409 }) });
    fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    expect(await screen.findByText("They haven't said yes to the quote yet.")).toBeTruthy();
    expect(writeText).not.toHaveBeenCalled();
    cleanup();
    setup({ ...quoted, quoteYes: iso }, undefined, { contract: sent, link: () => Response.json({ url: "https://x.test/c1" }) });
    fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://x.test/c1"));
    cleanup();
    setup(quoted, undefined, { contract: sent });
    expect(await screen.findByRole("button", { name: "Copying the link waits for their yes" })).toBeTruthy();
    expect(button("Copy link")).toBeNull();
  });

  it("is only on a Quoted lead, and not with the flag off", async () => {
    flag.on = false;
    setup(quoted);
    await waitFor(() => expect(screen.getAllByText("$900.00").length).toBeGreaterThan(0));
    expect(screen.queryByRole("button", { name: "They said yes" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Paperwork" })).toBeNull();
  });
});

describe("If they don't reply, back on", () => {
  it.each([
    ["2027-01-15", "2027-01-15T17:00:00.000Z"],
    // Summer time.
    ["2027-07-15", "2027-07-15T16:00:00.000Z"],
  ])("puts the quote off until 9:00 Pacific on %s", async (day, snoozeUntil) => {
    const sent = setup(quoted, (b) => ({ snoozeUntil: b.snoozeUntil as string }));
    const box = await screen.findByLabelText("If they don't reply, back on");
    fireEvent.change(box, { target: { value: day } });
    fireEvent.blur(box);
    await waitFor(() => expect(sent).toEqual([{ snoozeUntil, ifNoReply: true }]));
    expect(await screen.findByText(/^Back on (Jan|Jul) 15 if they don't reply\.$/)).toBeTruthy();
  });

  it("is brought into view by a move to Quoted, and only then", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    setup({ ...quoted, stage: "Replied" }, (b) => b as Partial<Lead>);
    await screen.findByRole("heading", { name: "Conversation" });
    expect(screen.queryByLabelText("If they don't reply, back on")).toBeNull();
    fireEvent.keyDown(window, { key: "4" });
    await screen.findByLabelText("If they don't reply, back on");
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
  });

  it("is not there with the flag off", async () => {
    flag.on = false;
    setup(quoted);
    await screen.findByRole("heading", { name: "Conversation" });
    expect(screen.queryByLabelText("If they don't reply, back on")).toBeNull();
  });
});

describe("How it ended", () => {
  const page = () => screen.findByRole("heading", { name: "Conversation" });

  it("closes the lead where it stalled, says who said no, and reopens it", async () => {
    const sent = setup(quoted, (b) => ({ outcome: (b.outcome as Lead["outcome"]) ?? undefined }));
    await page();
    expect(screen.queryByRole("button", { name: "Mark as lost" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "I said no" }));
    expect((await screen.findAllByText(/Declined at Quoted/)).length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("Why I said no").length).toBeGreaterThan(0);
    for (const name of ["They said yes", "They said no"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByLabelText("If they don't reply, back on")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    fireEvent.click(await screen.findByRole("button", { name: "They said no" }));
    await waitFor(() => expect(sent).toEqual([{ outcome: "declined" }, { outcome: null }, { outcome: "lost" }]));
  });

  it("keeps an old Lost lead's stage and reason", async () => {
    setup({ ...quoted, stage: "Lost", lostReason: "Price" });
    await page();
    expect(screen.getAllByLabelText("Why it was lost").length).toBeGreaterThan(0);
    for (const name of ["They said no", "I said no", "Reopen"]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("is Mark as lost with the flag off, and a stored outcome still reads closed", async () => {
    flag.on = false;
    setup(quoted);
    await page();
    expect(screen.getByRole("button", { name: "Mark as lost" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "They said no" })).toBeNull();
    cleanup();
    const sent = setup({ ...quoted, outcome: "lost" }, () => ({ outcome: undefined }));
    await page();
    expect(screen.getAllByText(/Lost at Quoted/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Mark as lost" })).toBeNull();
    expect(screen.queryByRole("progressbar", { name: "Stage" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    await waitFor(() => expect(sent).toEqual([{ outcome: null }]));
  });
});

describe("the Stage box", () => {
  const pay = { at: iso, kind: "payment" as const, amount: 200, ref: "pi_1", note: "Deposit" };
  const next = async (name: string) => screen.findByRole("button", { name });

  it("keeps the date of a booked session on show once its day has passed", async () => {
    setup({ ...quoted, stage: "Confirmed", when: "2026-12-05T18:00:00Z" });
    await next("Move to Shot");
    const row = screen.getByText("Shoot date").parentElement!.parentElement!;
    expect(row.textContent).toContain("Sat, Dec 5, 10:00 AM");
  });

  it("names what Confirmed is missing, and moves there once nothing is", async () => {
    setup(quoted);
    expect(await next("Needs a shoot date and a paid deposit")).toBeTruthy();
    expect(screen.getByText("4 of 9")).toBeTruthy();
    cleanup();
    setup({ ...quoted, when: "2099-01-10T18:00:00Z" });
    expect(await next("Needs a paid deposit")).toBeTruthy();
    cleanup();
    // The payment is on the whole log only: it has rolled off the lead's last 50.
    const sent = setup({ ...quoted, when: "2099-01-10T18:00:00Z" }, (b) => b as Partial<Lead>, { log: [pay] });
    fireEvent.click(await next("Move to Confirmed"));
    fireEvent.click(await next("Move to Shot"));
    await waitFor(() => expect(sent).toEqual([{ stage: "Confirmed" }, { stage: "Shot" }]));
  });

  it("sets, changes and clears the shoot date, with the time left out or given", async () => {
    const sent = setup(quoted, (b) => ({ shootOn: (b.shootOn as string) ?? undefined }), { log: [pay] });
    const day = async (v: string) => {
      const box = await screen.findByLabelText(/Shoot day/);
      fireEvent.change(box, { target: { value: v } });
      fireEvent.blur(box);
    };
    fireEvent.click(await next("Set shoot date"));
    await day("2027-01-10");
    fireEvent.click(await next("Save date"));
    expect((await screen.findAllByText("Sun, Jan 10")).length).toBeGreaterThan(0);
    expect(await next("Move to Confirmed")).toBeTruthy();
    fireEvent.click(await next("Change"));
    const time = await screen.findByLabelText(/Time, Pacific/);
    fireEvent.change(time, { target: { value: "2:30 PM" } });
    fireEvent.blur(time);
    fireEvent.click(await next("Save date"));
    expect((await screen.findAllByText("Sun, Jan 10, 2:30 PM")).length).toBeGreaterThan(0);
    fireEvent.click(await next("Change"));
    fireEvent.click(await next("Clear date"));
    expect(await next("Needs a shoot date")).toBeTruthy();
    expect(sent).toEqual([{ shootOn: "2027-01-10" }, { shootOn: "2027-01-10T14:30" }, { shootOn: null }]);
  });

  it("shows a site booking's own date with nothing to change", async () => {
    setup({ ...quoted, when: "2099-01-10T18:00:00Z", events: [{ at: iso, kind: "booking", ref: "b1" }] });
    expect(await screen.findByText(/booked on the site$/)).toBeTruthy();
    for (const name of ["Set shoot date", "Change"]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("holds the lead a contract send left, so the next change carries its version", async () => {
    const draft = { id: "c1", to: { name: "Ana Ruiz", email: "ana@example.test" }, text: "Words" };
    const revs: unknown[] = [];
    setup({ ...quoted, quoteYes: iso, rev: 4 }, undefined, { contract: draft });
    const was = fetch;
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
      if (init?.method === "PATCH" && path.includes("/api/contract"))
        return Response.json({ contract: { ...draft, sentAt: iso }, url: null, lead: { ...quoted, quoteYes: iso, contract: "Sent", rev: 5 } });
      if (init?.method === "PATCH") revs.push(JSON.parse(String(init.body)).rev);
      return was(path, init);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText(/not signed yet/);
    fireEvent.click(screen.getByRole("button", { name: "They said no" }));
    await waitFor(() => expect(revs).toEqual([5]));
  });

  it.each([
    ["Send", "the moment the sent line is on the page"],
    ["Copy link", "while the browser still asks about the clipboard"],
  ])("carries the version %s left, clicked %s", async (press) => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => new Promise(() => {}) }, configurable: true });
    const draft = { id: "c1", to: { name: "Ana Ruiz", email: "ana@example.test" }, text: "Words" };
    const revs: unknown[] = [];
    setup({ ...quoted, quoteYes: iso, rev: 4 }, undefined, { contract: draft });
    const was = fetch;
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
      if (init?.method === "PATCH" && path.includes("/api/contract"))
        return Response.json({ contract: { ...draft, sentAt: iso }, url: "https://x.test/c1", lead: { ...quoted, quoteYes: iso, contract: "Sent", rev: 5 } });
      if (init?.method === "PATCH") revs.push(JSON.parse(String(init.body)).rev);
      return was(path, init);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    // In the same turn as the change to the page, before anything React has left for later.
    const seen = new MutationObserver(() => {
      if (!screen.queryByText(/not signed yet/)) return;
      seen.disconnect();
      fireEvent.click(screen.getByRole("button", { name: "They said no" }));
    });
    seen.observe(document.body, { childList: true, subtree: true, characterData: true });
    fireEvent.click(screen.getByRole("button", { name: press }));
    await waitFor(() => expect(revs).toEqual([5]));
  });

  it("has every stage behind its name, and says when there is no next one", async () => {
    const sent = setup(quoted, (b) => b as Partial<Lead>);
    const box = await screen.findByRole("combobox", { name: /Stage/ });
    fireEvent.click(box);
    const names = screen.getAllByRole("option").map((o) => o.textContent);
    expect(names).toHaveLength(9);
    expect(names[4]).toBe("ConfirmedNeeds a shoot date and a paid deposit");
    fireEvent.click(screen.getByRole("option", { name: /Replied/ }));
    await waitFor(() => expect(sent).toEqual([{ stage: "Replied" }]));
    cleanup();
    setup({ ...quoted, stage: "Delivered" });
    expect(await screen.findByText("Finished.")).toBeTruthy();
  });

  it("is not there with the flag off", async () => {
    flag.on = false;
    setup(quoted);
    await screen.findByRole("heading", { name: "Conversation" });
    expect(screen.queryByRole("button", { name: /^(Needs|Move to) / })).toBeNull();
    expect(screen.getByRole("progressbar", { name: "Stage" })).toBeTruthy();
  });
});

describe("a new lead", () => {
  it.each([[true, false], [false, true]])("flag %s: Lost offered %s, Confirmed always", async (on, lost) => {
    flag.on = on;
    render(<NewLeadDesk leads={[]} size="wide" done={() => {}} open={() => {}} cancel={() => {}} />);
    fireEvent.click(screen.getByRole("combobox", { name: /Stage/ }));
    expect(!!screen.queryByRole("option", { name: "Lost" })).toBe(lost);
    expect(screen.getByRole("option", { name: "Confirmed" })).toBeTruthy();
  });
});

describe("the wide list's panel", () => {
  it.each<[string, Partial<Lead>, string]>([
    ["a booking", { when: "2027-01-10T18:00:00Z" }, dateTimeLabel("2027-01-10T18:00:00Z")],
    ["none", {}, "Not booked"],
  ])("with the flag off, its Date line is as it was: %s", async (_, o, line) => {
    flag.on = false;
    const l = { ...quoted, ...o };
    call.mockReset();
    call.mockImplementation(async () => ({ lead: l }));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ proofs: [] })));
    render(<OpenLeadPanel sel={l as unknown as LeadSummary} waiting={false} open={() => {}} snooze={() => {}} />);
    const label = await screen.findByText("Date");
    expect(label.closest("div,dl")!.parentElement!.textContent).toContain(`Date${line}`);
  });

  it("has a stage bar on an open lead only", () => {
    const bar = () => screen.queryByRole("progressbar", { name: "Stage" });
    const { rerender } = render(<StageBar l={row("a", { stage: "Quoted" })} />);
    expect(bar()).toBeTruthy();
    rerender(<StageBar l={{ ...row("a", { stage: "Quoted" }), outcome: "lost" }} />);
    expect(bar()).toBeNull();
  });
});

describe("a shoot date set by hand on Today", () => {
  it("is on its day as a shoot, beside the call that is on the site", () => {
    const on = daysOf([{ ...row("a", { name: "Ana Ruiz", stage: "Call booked", kind: "editorial", when: "2027-01-05T18:00:00Z" }), shootOn: "2027-01-06" }], "2027-01-05", 2);
    expect(on.map((d) => d.evs.map((e) => [e.small, e.call]))).toEqual([[["10:00 AM Call", true]], [["Editorial", false]]]);
  });
});

describe("the Move sheet", () => {
  const sheet = (lead: LeadSummary) => {
    const move = vi.fn();
    const end = vi.fn();
    render(
      <LeadSheets req={{ kind: "move", lead }} close={() => {}} leads={[]} templates={[]} draftOf={() => null} openDraft={() => {}} move={move} end={end} added={() => {}} openLead={() => {}} />,
    );
    return { move, end };
  };
  const ana = row("a", { stage: "Quoted" });

  it("has who said no in place of Lost", () => {
    const { move, end } = sheet(ana);
    expect(screen.queryByText("Lost")).toBeNull();
    fireEvent.click(screen.getByText("They said no"));
    fireEvent.click(screen.getByText("I said no"));
    expect(end.mock.calls).toEqual([[ana, "lost"], [ana, "declined"]]);
    expect(move).not.toHaveBeenCalled();
  });

  it("opens a closed lead again at the stage picked, its own included", () => {
    const shut = { ...ana, outcome: "lost" as const };
    const { move } = sheet(shut);
    fireEvent.click(screen.getByText("Quoted"));
    expect(move).toHaveBeenCalledWith(shut, "Quoted");
  });

  it("lists Lost with the flag off", () => {
    flag.on = false;
    sheet(ana);
    expect(screen.getByText("Lost")).toBeTruthy();
    expect(screen.queryByText("They said no")).toBeNull();
  });
});

describe("Where they dropped off", () => {
  it("is a row per stage under the numbers", async () => {
    const stats = { weeks: [], sources: [], paidByMonth: [], lost: [], stages: {}, top: [], total: 3, bookedRate: null, replyHours: null, lifetime: null, pipeline: 0, won: 0, repeat: 0, forecast: 0, dropped: [{ stage: "Quoted", lost: 2, declined: 1 }] };
    call.mockReset();
    call.mockImplementation(async () => ({ stats }));
    render(<StatsDesk />);
    expect(await screen.findByRole("heading", { name: "Where they dropped off" })).toBeTruthy();
    expect(screen.getByText("2 lost · 1 declined")).toBeTruthy();
  });
});
