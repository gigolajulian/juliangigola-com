import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY } from "../fakes";
import { sealer } from "@/lib/seal";
import { openLead, writeLead } from "@/lib/leads/lead-store";
import type { Lead } from "@/lib/leads/leads";

/* The connector's endpoint end to end on a fake KV: refused without its sign-in, the reads, one deposit link. The JWT itself is tested in tests/lib/admin/mcp.test.ts. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
vi.mock("@/lib/admin/access", async (real) => {
  const m = await real<typeof import("@/lib/admin/access")>();
  return { ...m, verifyAccess: async (token?: string, env?: { ACCESS_AUD?: string }) => (token === "julian" && env?.ACCESS_AUD === "aud-mcp" ? m.ADMIN_EMAIL : null) };
});
const { POST, GET } = await import("@/app/api/admin/mcp/route");

let kv: FakeKV;
beforeEach(() => {
  kv = new FakeKV();
  // The site's photo for a new page, as the ASSETS binding serves it.
  ctx.env = { INBOX: kv, LEADS_KEY, MCP_ACCESS_AUD: "aud-mcp", ACCESS_AUD: "aud-site", ASSETS: { fetch: async () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])) } };
});

const at = "2026-12-26T00:00:00Z";
const david = { email: "d@example.com", name: "David Huffaker", stage: "Quoted", stageAt: at, firstAt: at, lastAt: at, unread: true, events: [], quotes: [{ no: "Q1", at, date: "2026-12-26", lines: [{ desc: "Two looks", qty: 1, rate: 875 }], paid: 0 }] } as unknown as Lead;
let n = 0;
const rpc = async (method: string, params?: object, o: { token?: string; host?: string; origin?: string } = {}) => {
  const headers: Record<string, string> = { "content-type": "application/json", "cf-access-jwt-assertion": o.token ?? "julian" };
  if (o.origin) headers.origin = o.origin;
  return POST(new Request(`https://${o.host ?? "mcp.juliangigola.com"}/api/admin/mcp`, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params }) }));
};
const call = async (name: string, args: object) => (await (await rpc("tools/call", { name, arguments: args })).json()).result;
const tool = async (name: string, args: object) => JSON.parse((await call(name, args)).content[0].text);
/** A refusal's words; fails the test when the tool did not refuse. */
const refused = async (name: string, args: object) => {
  const r = await call(name, args);
  expect(r.isError).toBe(true);
  return r.content[0].text as string;
};

describe("POST /api/admin/mcp", () => {
  it("refuses without the connector's sign-in, on the main host, and from a web page", async () => {
    expect((await rpc("tools/list", {}, { token: "someone" })).status).toBe(401);
    expect((await rpc("tools/list", {}, { host: "juliangigola.com" })).status).toBe(401);
    expect((await rpc("tools/list", {}, { origin: "https://evil.example" })).status).toBe(403);
    expect((await rpc("tools/list", {}, { origin: "https://claude.ai" })).status).toBe(200);
    const get = (token: string) => GET(new Request("https://mcp.juliangigola.com/api/admin/mcp", { headers: { "cf-access-jwt-assertion": token } }));
    expect((await get("someone")).status).toBe(401);
    expect((await get("julian")).status).toBe(405);
  });

  it("finds a lead, reads it, makes one deposit link and hands it back on a retry", async () => {
    const s = (await sealer(LEADS_KEY))!;
    const id = await s.id(david.email);
    await writeLead(kv as never, s, id, david);
    expect((await tool("find_leads", { words: "huff" })).map((l: { id: string }) => l.id)).toEqual([id]);
    expect((await tool("get_lead", { lead: id })).quote).toMatchObject({ no: "Q1", total: 875 });
    const made = await tool("make_deposit_link", { lead: id });
    expect([made.ask.amount, made.again, made.url]).toEqual([437.5, false, `https://juliangigola.com/pay/${id}.${made.ask.id}`]);
    expect((await tool("make_deposit_link", { lead: id })).again).toBe(true);
    expect((await openLead(kv as never, s, id))!.asks).toHaveLength(1);
  });

  it("adds a note through the connector, logged as Claude's, and undo takes it off; bad input is a tool error", async () => {
    const s = (await sealer(LEADS_KEY))!;
    const id = await s.id(david.email);
    await writeLead(kv as never, s, id, david);
    expect((await tool("add_note", { lead: id, text: "wants film look" })).done).toMatch(/^Note added to David Huffaker\. Nothing was sent\.$/);
    const l = (await openLead(kv as never, s, id))!;
    expect([l.notes, l.events.at(-1)?.by]).toEqual(["wants film look", "claude"]);
    await tool("undo_last", { lead: id });
    expect((await openLead(kv as never, s, id))!.notes).toBeUndefined();
    const bad = await (await rpc("tools/call", { name: "set_stage", arguments: { lead: id, stage: "Booked" } })).json();
    expect(bad.result).toMatchObject({ isError: true });
    const none = await (await rpc("tools/call", { name: "add_task", arguments: { lead: "nope", text: "x" } })).json();
    expect(none.result).toMatchObject({ isError: true, content: [{ text: "No such lead." }] });
  });

  describe("quotes and invoices", () => {
    // An invented client: the repo is public.
    const rowan = { email: "rowan@example.com", name: "Rowan Vale", kind: "Portraits", stage: "Replied", stageAt: at, firstAt: at, lastAt: at, unread: false, events: [] } as unknown as Lead;
    const seed = async (l: Lead = rowan) => {
      const s = (await sealer(LEADS_KEY))!;
      const id = await s.id(l.email);
      await writeLead(kv as never, s, id, l);
      return { id, read: async () => (await openLead(kv as never, s, id))! };
    };

    it("files a draft quote priced by the server, hands it back on a retry, and logs it as made by Claude", async () => {
      const { id, read } = await seed();
      const made = await tool("make_quote", { lead: id, session: "portraits", photos: 20 });
      expect(made).toMatchObject({ again: false, quote: { total: 725 }, desk: `https://juliangigola.com/admin/leads?lead=${encodeURIComponent(id)}` });
      expect(made.quote.no).toMatch(/^Q\d{4}$/);
      expect(made.quote.lines).toHaveLength(2);
      const again = await tool("make_quote", { lead: id, session: "portraits", photos: 20 });
      expect([again.again, again.quote.no]).toEqual([true, made.quote.no]);
      const l = await read();
      expect(l.quotes).toHaveLength(1);
      expect(l.quotes![0].b?.photo).toMatch(/^invoice-photo:[0-9a-f]{32}$/);
      // A draft: not sent, the stage and the yes untouched.
      expect([l.quotes![0].sentAt, l.stage, l.quote]).toEqual([undefined, "Replied", 725]);
      expect(l.events.at(-1)).toMatchObject({ kind: "invoice", by: "claude", note: `Quote ${made.quote.no}, $725.00` });
      // A different one replaces it and says so.
      const next = await tool("make_quote", { lead: id, session: "portraits" });
      expect(next).toMatchObject({ again: false, quote: { total: 600 }, replaced: [made.quote.no] });
    });

    it("refuses an unknown or trashed lead, empty, negative and absurd lines", async () => {
      const { id } = await seed();
      expect(await refused("make_quote", { lead: "nobody" })).toMatch(/No such lead/);
      const gone = await seed({ ...rowan, email: "gone@example.com", trashedAt: at } as Lead);
      expect(await refused("make_quote", { lead: gone.id, session: "portraits" })).toMatch(/No such lead/);
      expect(await refused("make_quote", { lead: id, fromJulian: true, lines: [] })).toMatch(/at least one/);
      expect(await refused("make_quote", { lead: id, fromJulian: true, lines: [{ desc: "Discount", rate: -100 }] })).toMatch(/over \$0/);
      expect(await refused("make_quote", { lead: id, fromJulian: true, lines: [{ desc: "Wedding", rate: 72500 }] })).toMatch(/Make it on the desk/);
      expect(await refused("make_quote", { lead: id, session: "weddings" })).toMatch(/priced by Julian/);
      expect(await refused("make_invoice", { lead: id })).toMatch(/No quote on this lead/);
    });

    it("invoices the live quote less the paid deposit link, once, and never bills the quote twice", async () => {
      const paid = { id: "a".repeat(16), at, until: "2027-01-30", amount: 300, for: "Deposit to hold your date", covers: [], paidAt: at, got: 300 };
      const { id, read } = await seed({ ...rowan, asks: [paid] } as unknown as Lead);
      const q = await tool("make_quote", { lead: id, session: "portraits" });
      // The quote's own lines again would double the bill: refused.
      expect(await refused("make_invoice", { lead: id, fromJulian: true, lines: [{ desc: "Portraits", rate: 600 }] })).toMatch(/give extra/);
      const inv = await tool("make_invoice", { lead: id, fromJulian: true, extra: [{ desc: "Extra retouched photos", qty: 4, rate: 25 }] });
      expect(inv).toMatchObject({ again: false, invoice: { total: 700, depositOff: 300, left: 400 } });
      const l = await read();
      expect(l.quotes![0]).toMatchObject({ no: q.quote.no, invoicedAs: inv.invoice.no });
      expect([l.invoices![0].sentAt, l.stage]).toEqual([undefined, "Replied"]);
      expect(l.events.at(-1)).toMatchObject({ kind: "invoice", by: "claude" });
      // A retry hands the same draft back; extra lines on it are refused.
      expect((await tool("make_invoice", { lead: id })).again).toBe(true);
      expect(await refused("make_invoice", { lead: id, fromJulian: true, extra: [{ desc: "Rush", rate: 100 }] })).toMatch(/made and not sent/);
      expect((await read()).invoices).toHaveLength(1);
    });

    it("never takes the deposit off twice, nor makes an invoice with nothing left", async () => {
      // Paid in full, so only the deposit guard stands in the way.
      const { id } = await seed({ ...rowan, invoices: [{ no: "1226", at, date: "2026-12-26", lines: [{ desc: "Portraits", qty: 1, rate: 600 }], paid: 300, sentAt: at, paidAt: at }] } as unknown as Lead);
      await tool("make_quote", { lead: id, session: "headshots" });
      expect(await refused("make_invoice", { lead: id })).toMatch(/took the deposit off already/);
      const full = { id: "b".repeat(16), at, until: "2027-01-30", amount: 400, for: "Paid in full", covers: [], paidAt: at, got: 400 };
      const paidUp = await seed({ ...rowan, email: "full@example.com", asks: [full] } as unknown as Lead);
      await tool("make_quote", { lead: paidUp.id, session: "headshots" });
      expect(await refused("make_invoice", { lead: paidUp.id })).toMatch(/covers it already/);
    });

    it("lists the money on a lead with each paper's state", async () => {
      const { id } = await seed();
      const q = await tool("make_quote", { lead: id, session: "headshots" });
      await tool("make_invoice", { lead: id });
      const m = await tool("list_money", { lead: id });
      expect(m.quotes).toEqual([expect.objectContaining({ no: q.quote.no, total: 400, state: "Invoiced" })]);
      expect(m.invoices).toEqual([expect.objectContaining({ total: 400, depositOff: 0, left: 400, state: "Draft" })]);
    });

    it("never files a second invoice while one is open, even sent or from lines", async () => {
      const { id } = await seed({ ...rowan, invoices: [{ no: "0127", at, date: "2027-01-01", lines: [{ desc: "Wedding", qty: 1, rate: 2500 }], paid: 0, sentAt: at }] } as unknown as Lead);
      expect(await refused("make_invoice", { lead: id, fromJulian: true, lines: [{ desc: "Wedding", rate: 2500 }] })).toMatch(/Invoice 0127 is open/);
    });

    it("hands back a sent quote asked for again instead of replacing it, and puts the quoted session's deposit on it", async () => {
      const { id, read } = await seed();
      const made = await tool("make_quote", { lead: id, session: "digitals-and-portraits" });
      expect(made).toMatchObject({ quote: { total: 800 }, deposit: 400 });
      const l = await read();
      const s = (await sealer(LEADS_KEY))!;
      await writeLead(kv as never, s, id, { ...l, quotes: l.quotes!.map((q) => ({ ...q, sentAt: at })), quoteYes: at } as Lead, l);
      const again = await tool("make_quote", { lead: id, session: "digitals-and-portraits" });
      expect([again.again, again.quote.no]).toEqual([true, made.quote.no]);
      expect((await read()).quotes).toHaveLength(1);
      expect((await tool("make_quote", { lead: id, session: "headshots" })).deposit).toBe(200);
    });

    it("asks half of the session and its extras, as booking does, and makes an old unsent quote again at it", async () => {
      const { id, read } = await seed();
      const ask = { lead: id, session: "portraits", extras: ["backdrop"] };
      expect(await tool("make_quote", ask)).toMatchObject({ quote: { total: 750 }, deposit: 375 });
      expect((await tool("make_quote", ask)).again).toBe(true);
      const s = (await sealer(LEADS_KEY))!;
      const before = async (o: object, on: object = {}) => {
        const l = await read();
        await writeLead(kv as never, s, id, { ...l, ...on, quotes: [{ ...l.quotes!.at(-1)!, deposit: 300, ...o }] } as Lead, l);
      };
      // One from before extras counted, never sent: made again. Sent: it stands.
      await before({});
      expect(await tool("make_quote", ask)).toMatchObject({ again: false, deposit: 375 });
      await before({ sentAt: at });
      expect(await tool("make_quote", ask)).toMatchObject({ again: true, deposit: 300 });
      // Never sent from here, but they said yes: it stands, and so does the yes.
      await before({ sentAt: undefined }, { quoteYes: at });
      expect(await tool("make_quote", ask)).toMatchObject({ again: true, deposit: 300 });
      expect((await read()).quoteYes).toBe(at);
    });

    it("never prices a wedding or any line by itself: the amounts are Julian's", async () => {
      const { id, read } = await seed({ ...rowan, kind: "Weddings" } as Lead);
      expect(await refused("make_quote", { lead: id, session: "weddings" })).toBe("Weddings are priced by Julian. Tell me the amounts.");
      expect(await refused("make_quote", { lead: id, session: "weddings", lines: [{ desc: "Wedding day", rate: 4200 }] })).toMatch(/priced by Julian/);
      expect(await refused("make_quote", { lead: id, lines: [{ desc: "Wedding day", rate: 4200 }] })).toMatch(/priced by Julian/);
      expect(await refused("make_invoice", { lead: id, lines: [{ desc: "Wedding day", rate: 4200 }] })).toMatch(/priced by Julian/);
      expect((await read()).quotes).toBeUndefined();
      // With his amounts: filed, and no deposit figure until he says one.
      const made = await tool("make_quote", { lead: id, session: "weddings", fromJulian: true, lines: [{ desc: "Wedding day", sub: "8 hours", rate: 4200 }] });
      expect(made).toMatchObject({ again: false, quote: { total: 4200 } });
      expect(made.deposit).toBeUndefined();
      expect((await read()).quotes![0].deposit).toBe(0);
      // Extra lines on an invoice are his too.
      expect(await refused("make_invoice", { lead: id, extra: [{ desc: "Extra hour", rate: 300 }] })).toMatch(/priced by Julian/);
      expect(await tool("make_invoice", { lead: id })).toMatchObject({ invoice: { total: 4200 } });
    });

    it("refuses to guess a deposit paid by a pasted Stripe link on a quote that set none", async () => {
      const q = { no: "Q0127", at, date: "2027-01-01", lines: [{ desc: "Wedding day", qty: 1, rate: 4200 }], paid: 0, deposit: 0 };
      const { id } = await seed({ ...rowan, kind: "Weddings", quotes: [q], deposit: "https://dashboard.stripe.com/payments/pi_abcdefgh12", events: [{ at, kind: "edit", note: "deposit link", deposit: 0 }] } as unknown as Lead);
      expect(await refused("make_invoice", { lead: id })).toMatch(/what to take off is yours/);
    });

    it("undo_last stops at a quote or invoice Claude made and never skips past it to an older change", async () => {
      const { id, read } = await seed();
      await tool("add_note", { lead: id, text: "wants film look" });
      const q = await tool("make_quote", { lead: id, session: "headshots" });
      expect(await refused("undo_last", { lead: id })).toMatch(/this can't take back/);
      await tool("make_invoice", { lead: id });
      expect(await refused("undo_last", { lead: id })).toMatch(/this can't take back/);
      const l = await read();
      // The note before them stays, and so do the papers.
      expect([l.notes, l.quotes?.[0].no, l.invoices?.length]).toEqual(["wants film look", q.quote.no, 1]);
    });

    it("refuses a rate that rounds to nothing", async () => {
      const { id } = await seed();
      expect(await refused("make_quote", { lead: id, fromJulian: true, lines: [{ desc: "Print", rate: 0.004 }] })).toMatch(/over \$0/);
    });
  });
});
