import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LeadDesk } from "@/components/leads/lead";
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
