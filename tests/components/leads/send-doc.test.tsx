import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LeadDesk } from "@/components/leads/lead";
import type { Lead, LeadSummary } from "@/lib/leads/leads";
import { json } from "./leads-fixtures";

/* The quote and the invoice sent from the lead page (components/leads/send-doc.tsx). Nothing leaves: the server is faked. */

vi.mock("@/lib/leads/invoice-photo", async (real) => ({
  ...(await real<object>()),
  loadImage: async () => new Image(),
  shrink: async () => "data:image/jpeg;base64,AAAA",
  toneFor: () => "dark",
}));
const pdf = vi.hoisted(() => ({ fail: false, made: 0 }));
vi.mock("@/components/leads/invoice", async (real) => ({
  ...(await real<object>()),
  makePdf: async (inv: { no: string }) => {
    if (pdf.fail) throw new Error("No PDF.");
    pdf.made++;
    return new File(["%PDF-1.4 x"], `PAPER ${inv.no} - ANA.pdf`);
  },
}));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

let n = 0;
const ago = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
const base = (o: Partial<Lead> = {}): Lead =>
  ({ id: `a${++n}`, email: "ana@x.com", name: "Ana Ruiz", kind: "Portraits", stage: "Call booked", when: ago(1), stageAt: ago(3), firstAt: ago(9), lastAt: ago(1), unread: false, rev: 1, quote: 600, events: [], ...o }) as unknown as Lead;
type Sent = { path: string; body: Record<string, unknown> };
let sent: Sent[];
let answer: (s: Sent) => Response | Promise<Response> | undefined;

function page(start: Lead) {
  let lead = start as Lead & Record<string, unknown>;
  sent = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = String(url).replace("/api/leads", "");
    if (init?.method && init.method !== "GET") {
      const s = { path, body: JSON.parse(String(init.body)) };
      sent.push(s);
      const own = await answer(s);
      if (own) return own;
      if (path === "/invoice-photo") return json({ key: "invoice-photo:1" });
      if (path === "/draft") return json({ draft: { id: "d1", messageId: `m${sent.length}` } }, 201);
      if (path === "/send") {
        const at = ago(0);
        const stage = lead.stage === "Shot" ? "Invoiced" : "Quoted";
        lead = { ...lead, stage, rev: 9, quotes: lead.quotes?.map((q) => ({ ...q, sentAt: at })), invoices: lead.invoices?.map((q) => ({ ...q, sentAt: at })) } as typeof lead;
        return json({ status: "sent", lead });
      }
      const { quoteDoc, invoice, quoteToInvoice, quote } = s.body as Record<string, never>;
      const doc = (no: string, d: object) => ({ paid: 0, ...d, no, at: ago(0) });
      if (quoteDoc) lead = { ...lead, quote, quotes: [...(lead.quotes ?? []), doc("Q1226", quoteDoc)] } as unknown as typeof lead;
      if (invoice) lead = { ...lead, invoices: [doc("1226", invoice)] } as unknown as typeof lead;
      if (quoteToInvoice) lead = { ...lead, invoices: [doc("1226", { ...lead.quotes![0], sentAt: undefined })] } as typeof lead;
      return json({ lead: (lead = { ...lead, rev: (lead.rev ?? 0) + 1 }) });
    }
    if (path.startsWith("?id=")) return json({ lead });
    if (path.startsWith("/log")) return json({ log: [] });
    if (path.startsWith("/invoice-from")) return json({ from: { name: "J", bank: "B" }, no: "1226", quoteNo: "Q1226" });
    if (path.startsWith("/invoice-photo")) return json({ photo: "data:image/jpeg;base64,AAAA" });
    if (path.includes("/work/")) return new Response("x");
    if (path.includes("proof")) return json({ proofs: [] });
    return json({});
  });
  return render(
    <LeadDesk color summary={start as unknown as LeadSummary} onChange={() => {}} onBack={() => {}} reload={() => {}} templates={[]} others={[]} size="wide" />,
  );
}
const button = (name: RegExp | string) => screen.findByRole("button", { name });
const message = () => screen.getByLabelText<HTMLTextAreaElement>("Message to Ana");
const to = (path: string) => sent.filter((s) => s.path === path);
const papers = () => sent.filter((s) => s.body.quoteDoc || s.body.invoice || s.body.quoteToInvoice);
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Loaded, then Send pressed. */
const press = async (name: string) => {
  const b = await button(name);
  await wait(50);
  fireEvent.click(b);
  await button(/^Goes out in/);
};

beforeEach(() => {
  pdf.fail = false;
  pdf.made = 0;
  answer = () => undefined;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("send the quote", () => {
  it("waits 20 s, then saves the quote, makes one draft with the PDF, sends it, and the page moves on", async () => {
    page(base());
    await press("Send quote");
    await wait(15_000);
    expect(sent).toEqual([]);
    await wait(6_000);
    await waitFor(() => expect(to("/send")).toHaveLength(1));
    expect(papers()).toHaveLength(1);
    expect(papers()[0].body).toMatchObject({ quote: 600, quoteDoc: { lines: [{ desc: "Portraits", sub: "15 retouched photos", rate: 600 }] } });
    expect(to("/draft")[0].body).toMatchObject({ to: "ana@x.com", subject: "Quote Q1226, portraits", file: { name: "PAPER Q1226 - ANA.pdf", data: btoa("%PDF-1.4 x") } });
    expect(await screen.findByText("Quote Q1226 sent to Ana.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send quote" })).toBeNull();
  });

  it("Undo writes and sends nothing", async () => {
    page(base());
    await press("Send quote");
    await wait(10_000);
    fireEvent.click(await button("Undo"));
    await wait(40_000);
    expect(sent).toEqual([]);
    expect(await button("Send quote")).toBeTruthy();
  });

  it("a failed PDF, then a retry: still one quote and one draft", async () => {
    page(base());
    pdf.fail = true;
    await press("Send quote");
    await wait(21_000);
    expect(await screen.findByText("No PDF.")).toBeTruthy();
    expect([papers().length, to("/draft").length, to("/send").length]).toEqual([1, 0, 0]);
    pdf.fail = false;
    await press("Send quote");
    await wait(21_000);
    await waitFor(() => expect(to("/send")).toHaveLength(1));
    expect([papers().length, to("/draft").length]).toEqual([1, 1]);
  });

  it("no answer from Gmail: the message locks, and only the same draft is tried again", async () => {
    page(base());
    answer = (s) => (s.path === "/send" && to("/send").length === 1 ? json({ status: "unknown" }, 202) as never : undefined);
    await press("Send quote");
    await wait(21_000);
    expect(await screen.findByText(/^No answer yet/)).toBeTruthy();
    expect(message().disabled).toBe(true);
    await press("Try again");
    await wait(21_000);
    await waitFor(() => expect(to("/send")).toHaveLength(2));
    expect(to("/send").map((s) => s.body.id)).toEqual(["d1", "d1"]);
    expect(to("/draft")).toHaveLength(1);
  });

  it("no answer, then the page closed and opened again: the first draft is asked about before anything, and no second one is made", async () => {
    const lead = base();
    answer = (s) => (s.path === "/send" && to("/send").length === 1 ? (json({ status: "unknown" }, 503) as never) : undefined);
    const { unmount } = page(lead);
    await press("Send quote");
    await wait(21_000);
    await button("Try again");
    unmount();
    const q = { no: "Q1226", at: ago(0), date: "2026-12-04", lines: [{ desc: "Portraits", qty: 1, rate: 600 }], paid: 0, b: { due: "2099-01-01" } };
    page({ ...lead, quotes: [q] } as never);
    await press("Try again");
    await wait(21_000);
    await waitFor(() => expect(to("/send")).toHaveLength(1));
    expect(to("/send")[0].body.id).toBe("d1");
    expect(to("/draft")).toEqual([]);
  });

  it("after a reload the draft logged on the lead is asked about first; gone from Gmail, it stops", async () => {
    const q = { no: "Q1226", at: ago(0), date: "2026-12-04", lines: [{ desc: "Portraits", qty: 1, rate: 600 }], paid: 0, b: { due: "2099-01-01" } };
    answer = (s) => (s.path === "/send" ? (json({ status: "gone" }, 409) as never) : undefined);
    page(base({ quotes: [q], events: [{ at: ago(0), kind: "drafted", ref: "d7", note: "Quote Q1226, portraits" }] } as never));
    await press("Send quote");
    await wait(21_000);
    expect(await screen.findByText(/Look in Sent first/)).toBeTruthy();
    expect(to("/send")[0].body.id).toBe("d7");
    expect(to("/draft")).toEqual([]);
  });

  it("a stage key pressed while it waits does not drop the send", async () => {
    page(base());
    await press("Send quote");
    fireEvent.keyDown(window, { key: "5" });
    await wait(21_000);
    await waitFor(() => expect(to("/send")).toHaveLength(1));
  });

  it("sent, but the lead was not written: it is never offered again", async () => {
    page(base());
    answer = (s) => (s.path === "/send" ? (json({ status: "sent" }) as never) : undefined);
    await press("Send quote");
    await wait(21_000);
    expect(await screen.findByRole("heading", { name: "Quote sent" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send quote" })).toBeNull();
  });

  it("the price reaches the message until he writes his own, which then warns", async () => {
    page(base());
    const price = await screen.findByLabelText("Price, $");
    fireEvent.change(price, { target: { value: "650" } });
    expect(message().value).toContain("$650");
    fireEvent.change(message(), { target: { value: "It is $650." } });
    fireEvent.change(price, { target: { value: "700" } });
    expect(screen.getByText(/does not say \$700/)).toBeTruthy();
    fireEvent.click(await button("Write it again"));
    expect(message().value).toContain("$700");
  });

  it("a quote made before goes as it is, never a second one", async () => {
    const q = { no: "Q1226", at: ago(1), date: "2026-12-04", lines: [{ desc: "Portraits", qty: 1, rate: 500 }], paid: 0, b: { due: "2099-01-01" } };
    page(base({ quotes: [q] } as never));
    await press("Send quote");
    await wait(21_000);
    await waitFor(() => expect(to("/send")).toHaveLength(1));
    expect(papers()).toEqual([]);
    expect(to("/draft")[0].body.text).toContain("$500");
  });
});

describe("send the invoice", () => {
  const quote = { no: "Q1226", at: ago(9), sentAt: ago(9), date: "2026-12-04", lines: [{ desc: "Portraits", qty: 1, rate: 600 }], paid: 0 };
  it("is there when they wrote last, and an unchanged quote becomes the invoice", async () => {
    page(base({ stage: "Shot", mail: { in: true, at: ago(0) }, quotes: [quote] } as never));
    await press("Send invoice");
    await wait(21_000);
    await waitFor(() => expect(to("/send")).toHaveLength(1));
    expect(papers().map((s) => s.body.quoteToInvoice)).toEqual(["Q1226"]);
    expect(to("/draft")[0].body.subject).toBe("Invoice 1226, portraits");
  });
  it("a changed total makes its own invoice at that total", async () => {
    page(base({ stage: "Shot", quotes: [quote] }));
    fireEvent.change(await screen.findByLabelText("Total, $"), { target: { value: "700" } });
    await press("Send invoice");
    await wait(21_000);
    await waitFor(() => expect(to("/send")).toHaveLength(1));
    expect(papers()).toHaveLength(1);
    expect(papers()[0].body.invoice).toMatchObject({ lines: [{ desc: "Portraits", rate: 700 }] });
  });
});

describe("the rest of the page", () => {
  it("a lead he answered can be sent a quote ahead of its step, and he can back out", async () => {
    page(base({ stage: "Replied" }));
    fireEvent.click(await button("Send a quote"));
    fireEvent.click(await button("Not now"));
    expect(await button("Send a quote")).toBeTruthy();
  });
  it("Edit opens the full section, and Close shuts it", async () => {
    page(base());
    fireEvent.click(await button("Edit money"));
    expect(await button("Log payment")).toBeTruthy();
    fireEvent.click(await button("Close"));
    expect(screen.queryByRole("button", { name: "Log payment" })).toBeNull();
  });
});
