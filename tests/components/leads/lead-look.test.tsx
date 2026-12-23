import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LeadsDesk } from "@/components/leads/desk";
import { LeadDesk } from "@/components/leads/lead";
import { WAIT_CSS } from "@/components/leads/skeletons";
import { LoadingRows } from "@/components/leads/states";
import { Standing } from "@/components/leads/standing";
import type { Lead, LeadSummary } from "@/lib/leads/leads";
import { iso, lead as row } from "./leads-fixtures";

/* The desk with lib/flags/leadlook.ts on. Off is every other test here. */

vi.mock("@/lib/flags/leadlook", () => ({ LEAD_LOOK: true }));
afterEach(() => vi.unstubAllGlobals());

const days = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
const ana = { ...row("a", { name: "Ana Ruiz", stage: "Quoted" }), source: "Instagram", quote: 900, events: [] } as unknown as Lead;

function page(lead: Lead, log: () => Response = () => Response.json({ log: [] })) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => (url.includes("/log?") ? log() : url.includes("/api/leads?id=") ? Response.json({ lead }) : Response.json({ proofs: [], leads: {} }))),
  );
  render(<LeadDesk summary={lead as unknown as LeadSummary} onChange={() => {}} onBack={() => {}} reload={() => {}} templates={[]} others={[]} size="wide" />);
}

describe("under the name", () => {
  it("has the source and when they last wrote, in place of the lines that said it", async () => {
    page({ ...ana, events: [{ at: days(3), kind: "wrote", ref: "m1" }, { at: iso, kind: "replied", ref: "m2" }] });
    const line = await screen.findByText("last wrote 3 days ago");
    expect(line.parentElement!.textContent).toBe("Instagramlast wrote 3 days ago");
    expect(screen.queryByText(/Came from Instagram|of 9 · waiting on them/)).toBeNull();
  });

  it("says they have not written once the log is in, and nothing when it failed", async () => {
    page(ana);
    expect(await screen.findByText("has not written")).toBeTruthy();
    cleanup();
    page(ana, () => Response.json({ error: "Down." }, { status: 500 }));
    expect(await screen.findByText(/Couldn't load the full timeline/)).toBeTruthy();
    expect(screen.queryByText("has not written")).toBeNull();
  });
});

describe("where this stands", () => {
  let full = 0;
  beforeEach(() => {
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(() => full);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(() => 60);
  });
  afterEach(() => vi.restoreAllMocks());

  it("is over the page once the lead is in", async () => {
    page(ana);
    expect(await screen.findByText(/^Ana has been at Quoted since .*The quoted price is \$900\.$/)).toBeTruthy();
  });

  it("offers Show more only when lines are cut off, and folds back", () => {
    full = 60;
    render(<Standing text="Short." />);
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    full = 100;
    render(<Standing text="Long." />);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    const less = screen.getByRole("button", { name: "Show less" });
    expect(less.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(less);
    expect(screen.getByRole("button", { name: "Show more" })).toBeTruthy();
  });
});

describe("skeletons", () => {
  it("wait and fade, with the loading status there at once", () => {
    const { container } = render(<LoadingRows />);
    expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
    expect(container.querySelector("[data-wait]")).toBeTruthy();
    expect(WAIT_CSS).toContain("150ms linear 150ms both");
  });

  it("never hold back a failed load", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url === "/api/leads" ? Response.json({ error: "Down." }, { status: 500 }) : Response.json({}))));
    render(<LeadsDesk />);
    const failed = await screen.findByText("Couldn't load leads.");
    expect(failed.closest("[data-wait]")).toBeNull();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});
