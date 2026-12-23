import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LeadDesk } from "@/components/leads/lead";
import { LeadSheets } from "@/components/leads/sheets";
import { StatsDesk } from "@/components/leads/numbers";
import { deskCall } from "@/lib/leads/lead-desk";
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

/** The page on `lead`; a PATCH answers with `next(body)`. */
function setup(lead: Lead, next: (b: Record<string, unknown>) => Partial<Lead> = () => ({})) {
  const sent: Record<string, unknown>[] = [];
  let now = lead;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_: string, init?: RequestInit) => {
      if (init?.method !== "PATCH") return Response.json({ proofs: [], templates: [], contract: null, url: null });
      const { id, ...b } = JSON.parse(String(init.body));
      expect(id).toBe("a");
      sent.push(b);
      now = { ...now, ...next(b) };
      return Response.json({ lead: now });
    }),
  );
  call.mockReset();
  call.mockImplementation(async (init?: { path?: string }) => (init?.path?.startsWith("/log") ? { log: [] } : { lead: now }));
  render(
    <LeadDesk summary={lead as unknown as LeadSummary} onChange={() => {}} onBack={() => {}} reload={() => {}} templates={[]} others={[]} size="wide" />,
  );
  return sent;
}

describe("They said yes", () => {
  it("marks the yes with its day, opens the paperwork, and takes it back", async () => {
    const sent = setup(quoted, (b) => ({ quoteYes: b.quoteYes ? "2026-12-22T20:00:00Z" : undefined }));
    const yes = await screen.findByRole("button", { name: "They said yes" });
    expect(screen.queryByRole("heading", { name: "Paperwork" })).toBeNull();
    fireEvent.click(yes);
    fireEvent.click(await screen.findByRole("button", { name: "Said yes Dec 22" }));
    await screen.findByRole("button", { name: "They said yes" });
    expect(sent).toEqual([{ quoteYes: true }, { quoteYes: false }]);
  });

  it("shows Paperwork on a quote with a yes", async () => {
    setup({ ...quoted, quoteYes: iso });
    expect(await screen.findByRole("heading", { name: "Paperwork" })).toBeTruthy();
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
    await waitFor(() => expect(sent).toEqual([{ snoozeUntil }]));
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
    setup({ ...quoted, outcome: "lost" });
    await page();
    expect(screen.getAllByText(/Lost at Quoted/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Mark as lost" })).toBeNull();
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
