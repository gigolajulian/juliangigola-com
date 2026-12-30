import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LeadDesk } from "@/components/leads/lead";
import { deskCall } from "@/lib/leads/lead-desk";
import type { DeskMail } from "@/components/leads/reply";
import type { Lead, LeadSummary } from "@/lib/leads/leads";
import { DEPOSITS } from "@/tests/prices";

const DEP_PAID = new RegExp(`^\\$${DEPOSITS.portraits}\\.00 paid`);

vi.mock("@/lib/leads/lead-desk", async (actual) => ({ ...(await actual<typeof import("@/lib/leads/lead-desk")>()), deskCall: vi.fn() }));
// jsdom has no modal dialogs (the compose sheet is one).
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
// The desk fetch, faked per test.
const call = deskCall as unknown as Mock;

afterEach(() => vi.unstubAllGlobals());

const iso = new Date().toISOString();
const summary: LeadSummary = {
  id: "a",
  email: "ana@x.com",
  name: "Ana Ruiz",
  stage: "Inquiry",
  stageAt: iso,
  firstAt: iso,
  lastAt: iso,
} as LeadSummary;
const full: Lead = {
  ...summary,
  events: [{ at: iso, kind: "inquiry", text: "From the form" }],
  notes: "Bring a stylist",
  quote: 1800,
} as unknown as Lead;

function setup({
  proofs = true,
  log = true,
  lead = full,
  ...props
}: { proofs?: boolean; log?: boolean; lead?: Lead } & Partial<ComponentProps<typeof LeadDesk>> = {}) {
  // The proofs list and the PATCH go through fetch; the lead and its log through `deskCall`.
  const fetch = vi.fn(async (_: string, init?: RequestInit) => {
    if (init?.method === "PATCH") return Response.json({ lead: { ...lead, ...JSON.parse(String(init.body)) } });
    return proofs ? Response.json({ proofs: [] }) : Response.json({ error: "Down." }, { status: 500 });
  });
  vi.stubGlobal("fetch", fetch);
  call.mockReset();
  call.mockImplementation(async (init?: RequestInit & { path?: string }) => {
    if (init?.path?.startsWith("/log")) {
      if (!log) throw new Error("Down.");
      return { log: [] };
    }
    return { lead };
  });
  const onChange = vi.fn();
  render(
    <LeadDesk
      summary={summary}
      onChange={onChange}
      onBack={() => {}}
      reload={() => {}}
      templates={[]}
      others={[]}
      size="wide"
      {...props}
    />,
  );
  return { onChange, fetch };
}

describe("LeadDesk", () => {
  it("shows the lead, its reply link, quote and notes", async () => {
    setup();
    expect(screen.getByRole("heading", { level: 1, name: "Ana Ruiz" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /Reply in Gmail/ })[0].getAttribute("href")).toContain("ana%40x.com");
    expect((await screen.findAllByText("$1,800.00")).length).toBe(2); // quoted price and balance, no deposit
    // The price is "Quoted price", apart from "New quote", the document.
    expect(screen.getByRole("button", { name: "Quoted price" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "New quote" })).toBeTruthy();
    expect((screen.getByLabelText(/Notes/) as HTMLTextAreaElement).value).toBe("Bring a stylist");
  });

  it("reads the deposit row as paid in full when a gift code paid for the whole session", async () => {
    const stripe = "https://dashboard.stripe.com/test/payments/pi_GIFT";
    setup({ lead: { ...full, kind: "portraits", deposit: stripe, paidInFull: "gift" } as Lead });
    expect(await screen.findByText(/^Paid in full by gift/)).toBeTruthy();
    expect(screen.queryByText(DEP_PAID)).toBeNull();
  });

  it("keeps a deposit row at its amount when a gift paid only the deposit", async () => {
    const stripe = "https://dashboard.stripe.com/test/payments/pi_GIFT";
    const events = [...full.events, { at: "2026-12-30T20:00:00Z", kind: "booking" as const, ref: "b1", note: "Portraits", deposit: DEPOSITS.portraits }];
    setup({ lead: { ...full, events, kind: "portraits", deposit: stripe } as Lead });
    expect(await screen.findByText(DEP_PAID)).toBeTruthy();
    expect(screen.queryByText(/Paid in full by gift/)).toBeNull();
  });

  it("saves notes on blur with the same PATCH as the classic desk", async () => {
    const { onChange, fetch } = setup();
    const box = (await screen.findByDisplayValue("Bring a stylist")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "No stylist" } });
    fireEvent.blur(box);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const [path, init] = fetch.mock.calls.find(([, i]) => i?.method === "PATCH")!;
    expect(path).toBe("/api/leads");
    // The plain id on the wire, never the KV key.
    expect(JSON.parse(String(init!.body))).toEqual({ id: "a", notes: "No stylist" });
  });

  it("shows each invoice and quote with its state; a payment lands on its invoice, a quote becomes one", async () => {
    const lines = [{ desc: "Portraits", qty: 1, rate: 650 }];
    const lead = {
      ...full,
      invoices: [
        {
          no: "1226",
          date: "2026-12-01",
          at: "2026-12-01T20:00:00Z",
          lines,
          paid: 150,
          payments: [{ at: "2026-12-03T19:00:00Z", amount: 200, how: "Zelle", ref: "hand:1" }],
          b: { due: "2999-12-15" },
        },
      ],
      quotes: [{ no: "Q1226", date: "2026-12-01", at: "2026-12-02T20:00:00Z", lines, paid: 0 }],
    } as unknown as Lead;
    const { fetch } = setup({ lead });
    const sent = () => fetch.mock.calls.filter(([, i]) => i?.method === "PATCH").map(([, i]) => JSON.parse(String(i!.body)));
    expect(await screen.findByText("Partly paid")).toBeTruthy();
    expect(screen.getByText(/^Deposit \$150\.00 · Zelle \$200\.00 .+ · \$300\.00 left$/)).toBeTruthy();
    // Settled only by rows has no "Mark unpaid"; open, it has "Mark paid".
    expect(screen.getByRole("button", { name: "Mark paid" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add payment" }));
    // What is left starts in the amount.
    fireEvent.click(screen.getByRole("button", { name: "Log" }));
    await waitFor(() => expect(sent().at(-1)?.payment).toMatchObject({ amount: 300, method: "Zelle", invoice: "1226" }));
    fireEvent.click(await screen.findByRole("button", { name: "Make invoice" }));
    await waitFor(() => expect(sent().at(-1)).toEqual({ id: "a", quoteToInvoice: "Q1226" }));
  });

  it("names the parts that did not load instead of showing them empty", async () => {
    setup({ proofs: false, log: false });
    expect(await screen.findByText("Couldn't load the full timeline, galleries.")).toBeTruthy();
    const logs = () => call.mock.calls.filter(([i]) => i?.path?.startsWith("/log")).length;
    const before = logs();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(logs()).toBeGreaterThan(before));
  });

  it("Write reply opens the AI draft in the Mail composer when one exists", () => {
    const openDraft = vi.fn();
    const draft = { id: "g1", body: { from: "ana@x.com" } } as DeskMail;
    setup({ draft, openDraft });
    fireEvent.click(screen.getByRole("button", { name: "Write reply" }));
    expect(openDraft).toHaveBeenCalledWith("g1");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Write reply opens the template sheet when there is no draft", async () => {
    const openDraft = vi.fn();
    setup({ draft: null, openDraft });
    fireEvent.click(screen.getByRole("button", { name: "Write reply" }));
    expect(openDraft).not.toHaveBeenCalled();
    expect(await screen.findByLabelText("Subject")).toBeTruthy();
  });
});
