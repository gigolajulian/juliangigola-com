import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LeadDesk } from "@/components/leads/lead";
import { InvoicesDesk } from "@/components/leads/invoices";
import { cancelInvoice, editPaper, makePaper, markSent, papersOf } from "@/lib/leads/paper";
import type { Lead, LeadPatch, LeadSummary } from "@/lib/leads/leads";
import { json } from "./leads-fixtures";
import { EXTRAS, half } from "@/tests/prices";

/* The full form (paper-sheet.tsx) and the rows (paper-rows.tsx): made, changed, sent, canceled. The server is faked, with the
   real rules in it (lib/leads/paper.ts). Nothing leaves. */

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
URL.createObjectURL = () => "blob:x";
URL.revokeObjectURL = () => {};

let n = 0;
const ago = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
const page = (rate: number) => ({
  date: "2026-12-20",
  paid: 0,
  lines: [{ desc: "Portraits", qty: 1, rate }],
  b: { due: "2999-01-01", photo: "invoice-photo:0", crop: { x: 0.5, y: 0.5, z: 1 }, tone: "dark" as const, to: { name: "Ana Ruiz", company: "", email: "ana@x.com" }, project: "Ana", caption: "Portraits", note: ["a", "b", "c"] as [string, string, string], depositNote: "" },
});
const bill = (o: object = {}) => ({ ...page(600), no: "1226", at: ago(2), ...o });
const quote = (o: object = {}) => ({ ...page(600), no: "Q1226", at: ago(2), ...o });
const base = (o: object = {}): Lead =>
  ({ id: `p${++n}`, email: "ana@x.com", name: "Ana Ruiz", kind: "Portraits", stage: "Shot", stageAt: ago(3), firstAt: ago(9), lastAt: ago(1), unread: false, rev: 1, quote: 600, events: [], ...o }) as unknown as Lead;

type Sent = { path: string; body: LeadPatch & Record<string, unknown> };
let sent: Sent[];
let lead: Lead;
let answer: (s: Sent) => Promise<Response> | undefined;

function serve(start: Lead) {
  lead = start;
  sent = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = String(url).replace("/api/leads", "");
    if (init?.method && init.method !== "GET") {
      const s = { path, body: JSON.parse(String(init.body)) } as Sent;
      sent.push(s);
      const own = await answer(s);
      if (own) return own;
      if (path === "/invoice-from") return json({ from: s.body.from });
      if (path === "/invoice-photo") return json({ key: "invoice-photo:1" });
      if (path === "/draft") return json({ draft: { id: "d1", messageId: `m${sent.length}` } }, 201);
      const at = ago(0);
      if (path === "/send") {
        lead = { ...markSent(lead, { no: String(s.body.no) }, at), rev: (lead.rev ?? 0) + 1 };
        return json({ status: "sent", lead });
      }
      const { quoteDoc, invoice, paperEdit, invoiceCancel } = s.body;
      const next =
        quoteDoc ? makePaper(lead, { quote: quoteDoc as never, no: "Q1226-2", at })
        : invoice ? makePaper(lead, { invoice: invoice as never, no: "1226", at })
        : paperEdit ? editPaper(lead, paperEdit.no, paperEdit.page as never, at)
        : invoiceCancel ? cancelInvoice(lead, invoiceCancel.no, invoiceCancel.what, at)
        : lead;
      if ("error" in next) return json({ error: next.error }, next.status);
      return json({ lead: (lead = { ...next, rev: (lead.rev ?? 0) + 1 }) });
    }
    if (path.startsWith("?id=")) return json({ lead });
    if (path.startsWith("/log")) return json({ log: [] });
    if (path.startsWith("/invoices")) return json({ invoices: lead.invoices ?? [], quotes: lead.quotes ?? [] });
    if (path.startsWith("/invoice-from")) return json({ from: { name: "J", bank: "B" }, no: "1226", quoteNo: "Q1226-2" });
    if (path.startsWith("/invoice-photo")) return json({ photo: "data:image/jpeg;base64,AAAA" });
    if (path.includes("proof")) return json({ proofs: [] });
    return json({});
  });
}
const desk = (start: Lead) => {
  serve(start);
  return render(<LeadDesk summary={start as unknown as LeadSummary} onChange={() => {}} onBack={() => {}} reload={() => {}} templates={[]} others={[]} size="wide" />);
};
const rows = () => screen.findByRole("group", { name: "Quotes and invoices" });
const row = async (no: string) => (await within(await rows()).findByText(no)).closest("li")!;
const on = async (no: string, name: string) => fireEvent.click(within(await row(no)).getByRole("button", { name }));
const can = async (no: string) => within(await row(no)).getAllByRole("button").map((b) => b.textContent);
/** Once it can be pressed: the page's buttons wait for the lead. */
const press = async (name: string | RegExp) => {
  const b = await screen.findByRole<HTMLButtonElement>("button", { name });
  await waitFor(() => expect(b.disabled || b.getAttribute("aria-disabled") === "true").toBe(false));
  fireEvent.click(b);
};
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const to = (path: string) => sent.filter((s) => s.path === path);
const patches = () => sent.filter((s) => s.body.quoteDoc || s.body.invoice || s.body.paperEdit);
/** The new form with a photo in it, as one has from the last paper or from his files. */
const addPhoto = async () => {
  fireEvent.change(await screen.findByLabelText("Add a photo"), { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
  await screen.findByText("Replace photo");
};

beforeEach(() => {
  pdf.fail = false;
  answer = () => undefined;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the full form", () => {
  it("an unsent quote with an extra added on the form asks half of the new total", async () => {
    desk(base({ stage: "Quoted", quotes: [quote({ deposit: 300 })] }));
    await on("Quote Q1226", "Edit");
    await press("Add a line");
    fireEvent.change(screen.getByLabelText("Line 2 title"), { target: { value: "Tethering" } });
    fireEvent.change(screen.getByLabelText("Line 2 amount"), { target: { value: String(EXTRAS.tether) } });
    await wait(50);
    await press(/^Save/);
    await waitFor(() => expect(patches()).toHaveLength(1));
    await waitFor(() => expect(lead.quotes![0].deposit).toBe(half(600 + EXTRAS.tether)));
  });

  it("New invoice, sent from it: waits 20 s, saves once, mails its PDF, and then only shows it", async () => {
    desk(base());
    await press("New invoice");
    await addPhoto();
    fireEvent.change(screen.getByLabelText("Project"), { target: { value: "Ana" } });
    await wait(50);
    await press("Send invoice");
    await screen.findByRole("button", { name: /^Goes out in/ });
    expect(sent.filter((s) => s.path !== "")).toEqual([]);
    expect(patches()).toEqual([]);
    await wait(21_000);
    expect(await screen.findByText("Invoice 1226 sent to Ana.")).toBeTruthy();
    expect(patches()).toHaveLength(1);
    expect(to("/draft")[0].body).toMatchObject({ to: "ana@x.com", paper: "1226", file: { name: expect.stringMatching(/pdf$/) } });
    expect([to("/draft").length, to("/send").length]).toEqual([1, 1]);
    expect(to("/send")[0].body).toMatchObject({ no: "1226", edited: "" });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    await press("Done");
    expect(await can("Invoice 1226")).not.toContain("Edit");
  });

  it("Undo saves and sends nothing, and the form keeps what was typed", async () => {
    desk(base());
    await press("New invoice");
    await addPhoto();
    fireEvent.change(screen.getByLabelText("Project"), { target: { value: "Ana" } });
    await wait(50);
    await press("Send invoice");
    await press("Undo");
    await wait(25_000);
    expect(patches()).toEqual([]);
    expect(screen.getByLabelText<HTMLInputElement>("Project").value).toBe("Ana");
  });

  it("a key pressed while it waits does not drop the send", async () => {
    desk(base({ invoices: [bill()] }));
    await on("Invoice 1226", "Send…");
    await wait(50);
    await press("Send invoice");
    await screen.findByRole("button", { name: /^Goes out in/ });
    for (const key of ["Escape", "s"]) fireEvent.keyDown(document.body, { key });
    await wait(21_000);
    expect(await screen.findByText("Invoice 1226 sent to Ana.")).toBeTruthy();
    expect(to("/send").at(-1)!.body).toMatchObject({ no: "1226" });
  });

  it("no answer from Gmail: nothing on it changes, and he can still leave", async () => {
    answer = (s) => (s.path === "/send" ? json({ status: "unknown", error: "Not sure." }, 502) : undefined);
    desk(base({ invoices: [bill()] }));
    await on("Invoice 1226", "Send…");
    await wait(50);
    await press("Send invoice");
    await wait(21_000);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    await press("Done");
    expect(await rows()).toBeTruthy();
  });

  it("a save whose answer was lost is found again, never made twice", async () => {
    desk(base());
    await press("New invoice");
    await addPhoto();
    // The space at the end is no change either.
    fireEvent.change(screen.getByLabelText("Project"), { target: { value: "Ana " } });
    let lost = true;
    const landed = (s: Sent) => {
      if (!s.body.invoice || !lost) return undefined;
      lost = false;
      lead = { ...(makePaper(lead, { invoice: s.body.invoice as never, no: "1226", at: ago(0) }) as Lead), rev: 2 };
      return Promise.reject(new TypeError("network"));
    };
    answer = landed;
    await wait(50);
    await press("Send invoice");
    await wait(21_000);
    await press("Send invoice");
    await wait(21_000);
    await screen.findByText(/made on another screen/);
    await press("Send invoice");
    await wait(21_000);
    expect(await screen.findByText("Invoice 1226 sent to Ana.")).toBeTruthy();
    expect([patches().length, to("/draft").length, lead.invoices!.length]).toEqual([1, 1, 1]);
  });

  it("new details of his make the PDF again before it goes", async () => {
    desk(base({ invoices: [bill()] }));
    await on("Invoice 1226", "Send…");
    await screen.findByText("Download PDF");
    const before = pdf.made;
    await press("Edit");
    await press("Your details");
    await press("Save details");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save details" })).toBeNull());
    await press("Send invoice");
    await wait(21_000);
    expect(await screen.findByText("Invoice 1226 sent to Ana.")).toBeTruthy();
    expect(pdf.made).toBeGreaterThan(before);
  });

  it("changed after a mail that did not go: one wait, the same draft, the new page", async () => {
    let refuse = true;
    answer = (s) => (s.path === "/send" && refuse ? ((refuse = false), json({ status: "not-sent", error: "Not now." }, 409)) : undefined);
    desk(base({ invoices: [bill()] }));
    await on("Invoice 1226", "Send…");
    await wait(50);
    await press("Send invoice");
    await wait(21_000);
    // The server wrote the draft on the lead: it is one version ahead of this page.
    lead = { ...lead, rev: 5, events: [...lead.events, { at: ago(0), kind: "drafted", ref: "d1", note: "x", paper: "1226" }] };
    await press("Edit");
    fireEvent.change(await screen.findByLabelText("Line 1 amount"), { target: { value: "550" } });
    await press("Send invoice");
    await wait(21_000);
    expect(await screen.findByText("Invoice 1226 sent to Ana.")).toBeTruthy();
    expect(patches()).toMatchObject([{ body: { rev: 5 } }]);
    expect(to("/draft").at(-1)!.body).toMatchObject({ id: "d1", text: expect.stringContaining("$550") });
    expect(to("/send").at(-1)!.body.edited).toBe(lead.invoices![0].editedAt);
  });

  it("Enter in his own details saves those, never the invoice", async () => {
    desk(base({ invoices: [bill()] }));
    await on("Invoice 1226", "Edit");
    await press("Your details");
    fireEvent.keyDown(await screen.findByLabelText(/^Bank/), { key: "Enter" });
    await waitFor(() => expect(to("/invoice-from")).toHaveLength(1));
    expect(screen.queryByText("Invoice 1226, not sent")).toBeNull();
    expect(patches()).toEqual([]);
  });

  it("Save, send later keeps it unsent, with Send under its mail; a failed PDF makes no second one", async () => {
    desk(base());
    await press("New invoice");
    await addPhoto();
    fireEvent.change(screen.getByLabelText("Project"), { target: { value: "Ana" } });
    await wait(50);
    fireEvent.submit(screen.getByLabelText("Project").closest("form")!);
    expect(await screen.findByText("Invoice 1226, not sent")).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>("Message to Ana").value).toContain("$600");
    expect(to("/draft")).toEqual([]);
    pdf.fail = true;
    // Another try of the PDF, not the one made for Download.
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(await screen.findByLabelText("Line 1 amount"), { target: { value: "550" } });
    await press("Send invoice");
    await wait(21_000);
    expect(await screen.findByText("No PDF.")).toBeTruthy();
    pdf.fail = false;
    await press("Send invoice");
    await wait(21_000);
    expect(await screen.findByText("Invoice 1226 sent to Ana.")).toBeTruthy();
    expect(patches().map((s) => Object.keys(s.body).filter((k) => /invoice|paperEdit/.test(k)))).toEqual([["invoice"], ["paperEdit"]]);
    expect(papersOf(lead, "invoice")).toMatchObject([{ no: "1226", lines: [{ rate: 550 }] }]);
  });

  it("Edit changes an unsent one under its own number", async () => {
    desk(base({ invoices: [bill()] }));
    await on("Invoice 1226", "Edit");
    expect((await screen.findByLabelText<HTMLInputElement>("No., stays the same")).readOnly).toBe(true);
    fireEvent.change(screen.getByLabelText("Line 1 amount"), { target: { value: "550" } });
    await screen.findByText("Replace photo");
    fireEvent.submit(screen.getByLabelText("Project").closest("form")!);
    expect(await screen.findByText("Invoice 1226, not sent")).toBeTruthy();
    expect(patches()).toMatchObject([{ body: { paperEdit: { no: "1226", page: { lines: [{ rate: 550 }] } } } }]);
  });

  it("saved without a change writes nothing", async () => {
    desk(base({ invoices: [bill()] }));
    await on("Invoice 1226", "Edit");
    await screen.findByText("Replace photo");
    fireEvent.submit(screen.getByLabelText("Project").closest("form")!);
    expect(await screen.findByText("Invoice 1226, not sent")).toBeTruthy();
    expect(patches()).toEqual([]);
  });

  it("a day that has passed is not sent", async () => {
    desk(base({ invoices: [bill({ b: { ...page(1).b, due: "2026-01-01" } })] }));
    await on("Invoice 1226", "Send…");
    await wait(50);
    await press("Send invoice");
    expect((await screen.findByRole("alert")).textContent).toMatch(/has passed/);
    expect(screen.queryByRole("button", { name: /^Goes out in/ })).toBeNull();
  });

  it("a new quote says which one it replaces", async () => {
    desk(base({ stage: "Quoted", quotes: [quote({ sentAt: ago(1) })] }));
    await press("New quote");
    expect(await screen.findByText(/^Q1226 at \$600 will show as Replaced/)).toBeTruthy();
  });

  it("no email on the lead: it can be saved, not sent", async () => {
    desk(base({ email: "tel:4085550100", invoices: [bill()] }));
    expect(await can("Invoice 1226")).not.toContain("Send…");
    await press("New invoice");
    expect(await screen.findByRole("button", { name: "Save invoice" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send invoice" })).toBeNull();
  });
});

describe("the rows", () => {
  it("each shows only what still works on it", async () => {
    desk(
      base({
        invoices: [bill(), bill({ no: "1226-2", sentAt: ago(1) }), bill({ no: "1226-3", sentAt: ago(1), payments: [{ at: ago(1), amount: 100, how: "Zelle", ref: "p" }] })],
        quotes: [quote({ replacedBy: "Q1226-2" }), quote({ no: "Q1226-2", sentAt: ago(1) }), quote({ no: "Q1226-3" })],
      }),
    );
    expect(await can("Invoice 1226")).toEqual(["Send…", "Edit", "Add payment", "Mark paid", "Cancel", "PDF"]);
    expect(await can("Invoice 1226-2")).toEqual(["Add payment", "Mark paid", "Cancel", "PDF"]);
    expect(await can("Invoice 1226-3")).toEqual(["Add payment", "Mark paid", "PDF"]);
    expect(await can("Quote Q1226")).toEqual(["PDF"]);
    expect(await can("Quote Q1226-2")).toEqual(["Make invoice", "PDF"]);
    expect(await can("Quote Q1226-3")).toEqual(["Send…", "Edit", "Make invoice", "PDF"]);
  });

  it("Cancel mails nobody, asks to tell them, and Restore brings it back", async () => {
    desk(base({ invoices: [bill({ sentAt: ago(1) })] }));
    await on("Invoice 1226", "Cancel");
    expect(await within(await rows()).findByText(/still has this invoice/)).toBeTruthy();
    expect(await can("Invoice 1226")).toEqual(["Restore", "PDF", "Write to Ana", "I told them"]);
    expect([to("/draft"), to("/send")]).toEqual([[], []]);
    await on("Invoice 1226", "I told them");
    await waitFor(async () => expect(await can("Invoice 1226")).toEqual(["Restore", "PDF"]));
    await on("Invoice 1226", "Restore");
    await waitFor(async () => expect(await can("Invoice 1226")).toEqual(["Add payment", "Mark paid", "Cancel", "PDF"]));
    expect(lead.invoices![0].canceledAt).toBeUndefined();
  });

  it("Write to them opens the mail, not sent", async () => {
    desk(base({ invoices: [bill({ sentAt: ago(1), canceledAt: ago(0) })] }));
    await on("Invoice 1226", "Write to Ana");
    expect(await screen.findByDisplayValue(/Please ignore invoice 1226/)).toBeTruthy();
    expect(to("/send")).toEqual([]);
  });
});

describe("the Money page", () => {
  it("a canceled one stays in All and leaves the totals and Unpaid", async () => {
    const l = base() as unknown as LeadSummary;
    serve({ ...l, invoices: [bill({ lead: l.id, name: "Ana Ruiz" }), bill({ no: "1226-2", canceledAt: ago(1), lead: l.id, name: "Ana Ruiz" })] } as unknown as Lead);
    render(<InvoicesDesk leads={[l]} open={() => {}} changed={() => {}} />);
    expect(await screen.findByText("1226-2")).toBeTruthy();
    expect(screen.getByText(/^Canceled/)).toBeTruthy();
    expect(screen.getByText("LEFT TO PAY").parentElement!.textContent).toContain("$600.00");
    fireEvent.click(screen.getByRole("radio", { name: "Unpaid" }));
    expect(screen.queryByText("1226-2")).toBeNull();
    expect(screen.getByText("1226")).toBeTruthy();
  });
});
