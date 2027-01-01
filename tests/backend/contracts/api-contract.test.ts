import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PATCH, POST, PUT } from "@/app/api/contract/route";
import { POST as SIGN } from "@/app/api/contract/[id]/route";
import { sealer } from "@/lib/seal";
import { readLead, writeLead } from "@/lib/leads/lead-store";
import { fillContract, readContract, signedCopy, type Contract } from "@/lib/contracts/contract";
import { sha256Hex } from "@/lib/token";
import type { Lead } from "@/lib/leads/leads";
import { FakeEmail, FakeKV, LEADS_KEY, TEST_ACCESS as KEY, refusesTargets } from "../fakes";
import { DEPOSITS } from "@/tests/prices";

/* /api/contract (the desk) and /api/contract/[id] (the client): a contract
   made from a lead's template, sent, signed once with a hash of the exact
   text, then locked. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const LEAD = "a".repeat(32);
let kv: FakeKV, client: FakeEmail, hello: FakeEmail;
const seal = async () => (await sealer(LEADS_KEY))!;
const lead: Lead = {
  email: "sam@example.com",
  name: "Sam Rivera",
  stage: "Confirmed",
  stageAt: "2026-11-01T00:00:00Z",
  firstAt: "2026-11-01T00:00:00Z",
  lastAt: "2026-11-01T00:00:00Z",
  unread: false,
  when: "2026-12-05T18:00:00Z",
  quote: 1200,
  // Paid before amounts were logged: $100.
  deposit: "https://dashboard.stripe.com/payments/pi_OLD",
  licence: { use: "Web and social", end: "2027-12-31" },
  events: [],
};

beforeEach(async () => {
  kv = new FakeKV();
  client = new FakeEmail();
  hello = new FakeEmail();
  ctx.env = {
    INBOX: kv,
    TEST_ACCESS: KEY,
    LEADS_KEY,
    CLIENT_EMAIL: client,
    EMAIL: hello,
    PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: true }) },
  };
  await writeLead(kv as never, await seal(), LEAD, lead, null);
});

const admin = (method: string, body?: unknown, query = "") =>
  new Request(`https://juliangigola.com/api/contract${query}`, {
    method,
    headers: { "cf-access-jwt-assertion": KEY },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const made = async () => (await (await POST(admin("POST", { lead: LEAD }))).json()) as { contract: Contract; url: string };
// The desk fills the "to be set" lines before sending; the tests do the same.
const make = async () => {
  const o = await made();
  return { ...o, contract: { ...o.contract, text: o.contract.text.replace(/to be set/gi, "agreed") } };
};
const send = async (c: Contract, extra: Record<string, unknown> = {}) =>
  PATCH(admin("PATCH", { id: c.id, to: c.to, text: c.text, send: "mail", ...extra }));
const MARK = "M40 120 Q80 60 120 110 Q160 150 200 90 L240 100";
// A drawn mark unless the test says otherwise.
const signReq = (id: string, body: Record<string, unknown>) =>
  SIGN(
    new Request(`https://juliangigola.com/api/contract/${id}`, {
      method: "POST",
      headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "Test UA" },
      body: JSON.stringify({ mark: MARK, ...body }),
    }),
    { params: Promise.resolve({ id }) },
  );

describe("/api/contract", () => {
  it("lists every contract for the desk, without the signature's IP or browser, and leaves out one that will not open", async () => {
    const { contract } = await make();
    await send(contract);
    await signReq(contract.id, { name: "Sam Rivera", email: "sam@example.com", agree: true, hash: await sha256Hex(contract.text) });
    await kv.put(`contract:${"Z".repeat(16)}`, "not a sealed box");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await GET(admin("GET", undefined, "?all"));
    const { contracts } = (await r.json()) as { contracts: Record<string, unknown>[] };
    expect(contracts).toEqual([
      expect.objectContaining({
        id: contract.id,
        lead: LEAD,
        name: "Sam Rivera",
        text: contract.text,
        sentAt: expect.any(String),
        signedAt: expect.any(String),
      }),
    ]);
    expect(JSON.stringify(contracts)).not.toMatch(/203\.0\.113\.9|Test UA/);
    expect((await GET(new Request("https://juliangigola.com/api/contract?all"))).status).toBeGreaterThanOrEqual(401);
  });

  it("leaves the contract of a lead in the trash, or erased, off the list", async () => {
    await make();
    const all = async () => ((await (await GET(admin("GET", undefined, "?all"))).json()) as { contracts: unknown[] }).contracts;
    expect(await all()).toHaveLength(1);
    await writeLead(kv as never, await seal(), LEAD, { ...lead, trashedAt: "2026-12-01T00:00:00Z" }, null);
    expect(await all()).toEqual([]);
    kv.data.delete(`lead:${LEAD}`);
    expect(await all()).toEqual([]);
  });

  it("limits signing per target: many addresses aimed at one contract meet one limit", async () => {
    const { contract: c } = await make();
    await send(c);
    const lim = refusesTargets();
    ctx.env.PUBLIC_WRITE_LIMIT = lim;
    const res = await signReq(c.id, { name: "Sam Rivera", email: "sam@example.com", agree: true, hash: await sha256Hex(c.text) });
    expect(res.status).toBe(429);
    expect(lim.keys).toContain(`sign:t:${c.id}`);
    expect((await readContract(kv as never, await seal(), c.id))!.signed).toBeUndefined();
  });

  it("refuses without the admin key", async () => {
    const res = await GET(new Request("https://juliangigola.com/api/contract?templates"));
    expect(res.status).toBe(401);
  });

  it("asks who it is before saying what the build lacks, with its own messages", async () => {
    ctx.env = { TEST_ACCESS: KEY };
    expect((await GET(new Request("https://juliangigola.com/api/contract?templates"))).status).toBe(401);
    const noInbox = await GET(admin("GET", undefined, "?templates"));
    expect(noInbox.status).toBe(503);
    expect(await noInbox.json()).toEqual({ error: "This build has no inbox attached." });
    ctx.env = { INBOX: kv, TEST_ACCESS: KEY };
    const noKey = await GET(admin("GET", undefined, "?templates"));
    expect(noKey.status).toBe(503);
    expect(await noKey.json()).toEqual({ error: "Contracts need LEADS_KEY on the Worker." });
  });

  it("fills a template from the lead and stores a sealed draft with a strong id", async () => {
    const { contract: c, url } = await make();
    expect(c.id).toMatch(/^[0-9A-Za-z]{16}$/);
    expect(url).toBe(`https://juliangigola.com/contract/${c.id}`);
    expect(c.text).toContain("Sam Rivera");
    expect(c.text).toContain("$1,200");
    expect(c.text).toContain("$100");
    expect(c.text).toContain("Web and social, until December 31, 2027");
    expect(c.to).toEqual({ name: "Sam Rivera", email: "sam@example.com" });
    // Sealed: the name and email never sit in KV in the clear. Both hold characters
    // base64 never makes (a space, "@"), so random ciphertext cannot match them.
    const raw = String(kv.data.get(`contract:${c.id}`)!.value);
    expect(raw).not.toContain("Sam Rivera");
    expect(raw).not.toContain("sam@example.com");
    expect((await (await GET(admin("GET", undefined, `?lead=${LEAD}`))).json()).contract.id).toBe(c.id);
  });

  it("says a lead it cannot open is broken, not gone", async () => {
    kv.data.get(`lead:${LEAD}`)!.value = "not-sealed";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(admin("POST", { lead: LEAD }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toContain("cannot be opened");
    expect((await POST(admin("POST", { lead: "nobody" }))).status).toBe(404);
  });

  it("says a contract it cannot open is broken, not gone, everywhere it is read", async () => {
    const { contract: c } = await make();
    expect(await readContract(kv as never, await seal(), "B".repeat(16))).toBeNull();
    kv.data.get(`contract:${c.id}`)!.value = "not-sealed";
    await expect(readContract(kv as never, await seal(), c.id)).rejects.toThrow();
    // vitest 4 reuses an earlier test's console spy, so count from here
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    log.mockClear();
    for (const res of [
      await GET(admin("GET", undefined, `?lead=${LEAD}`)),
      await GET(admin("GET", undefined, `?copy=${c.id}`)),
      await POST(admin("POST", { lead: LEAD })),
      await send(c),
    ]) {
      expect(res.status).toBe(500);
      expect((await res.json()).error).toContain("cannot be opened");
    }
    const signed = await signReq(c.id, { name: "Sam Rivera", email: "sam@example.com", agree: true, hash: "x" });
    expect(signed.status).toBe(500);
    expect((await signed.json()).error).toBe("This contract is not available.");
    expect(log).toHaveBeenCalledTimes(5);
  });

  it("uses his saved templates", async () => {
    await PUT(admin("PUT", { templates: [{ id: "x", name: "Short", body: "{client} pays {fee}." }] }));
    const { contract: c } = await make();
    expect(c.text).toBe("Sam Rivera pays $1,200.");
  });

  it("refuses to send while a line is still to be set", async () => {
    const { contract: c } = await made();
    const res = await PATCH(admin("PATCH", { id: c.id, to: c.to, text: c.text, send: "mail" }));
    expect(res.status).toBe(400);
    expect(client.sent.length).toBe(0);
  });

  it("holds a brand contract whose deposit and usage nobody set, then sends once he fills them", async () => {
    await writeLead(kv as never, await seal(), LEAD, { ...lead, kind: "campaign", licence: undefined, deposit: undefined }, null);
    await PUT(admin("PUT", { templates: [{ id: "x", name: "Short", body: "Deposit: {deposit}\nUsage: {usage}" }] }));
    const { contract: c } = await made();
    expect(c.text).toBe("Deposit: to be set\nUsage: to be set");
    expect((await send(c)).status).toBe(400);
    expect((await send({ ...c, text: "Deposit: $2,500\nUsage: to be set" })).status).toBe(400);
    expect(client.sent).toHaveLength(0);
    expect((await readLead(kv as never, await seal(), LEAD))!.contract).toBeUndefined();
    expect((await send({ ...c, text: "Deposit: $2,500\nUsage: Web and social, 1 year" })).status).toBe(200);
    expect(client.sent).toHaveLength(1);
  });

  it("holds an edit or a refill of a sent contract that would leave a term to be set", async () => {
    await writeLead(kv as never, await seal(), LEAD, { ...lead, kind: "portraits", licence: undefined, deposit: undefined }, null);
    await PUT(admin("PUT", { templates: [{ id: "x", name: "Short", body: "Deposit: {deposit}\nUsage: {usage}" }] }));
    const { contract: c } = await made();
    expect(c.text).toBe(`Deposit: $${DEPOSITS.portraits}\nUsage: Personal use`);
    expect((await send(c)).status).toBe(200);
    expect((await PATCH(admin("PATCH", { ...c, text: "Deposit: to be set" }))).status).toBe(400);
    await writeLead(kv as never, await seal(), LEAD, { ...lead, kind: "campaign", licence: undefined }, null);
    expect((await POST(admin("POST", { lead: LEAD }))).status).toBe(409);
    expect((await readContract(kv as never, await seal(), c.id))!.text).toBe(c.text);
  });

  it("sends: mails the link, marks the lead's contract Sent, and opens the page", async () => {
    const { contract: c } = await make();
    const res = await send({ ...c, text: `${c.text}\n\nEdited.` });
    expect(res.status).toBe(200);
    expect(client.sent).toHaveLength(1);
    expect(String(client.sent[0].text)).toContain(`/contract/${c.id}`);
    expect((await readLead(kv as never, await seal(), LEAD))!.contract).toBe("Sent");
    const stored = (await readContract(kv as never, await seal(), c.id))!;
    expect(stored.sentAt).toBeTruthy();
    expect(stored.text.endsWith("Edited.")).toBe(true);
  });

  it("wants a first and last name and a drawn mark, or the typed name by choice", async () => {
    const { contract: c } = await make();
    await send(c);
    const hash = await sha256Hex(c.text);
    const base = { email: "sam@example.com", agree: true, hash };
    expect((await signReq(c.id, { ...base, name: "hi" })).status).toBe(400);
    expect((await signReq(c.id, { ...base, name: "Sam Rivera", mark: undefined })).status).toBe(400);
    expect((await signReq(c.id, { ...base, name: "Sam Rivera", mark: '"/><script>alert(1)</script>' })).status).toBe(400);
    expect((await signReq(c.id, { ...base, name: "Sam Rivera", mark: undefined, typed: true })).status).toBe(200);
    const stored = (await readContract(kv as never, await seal(), c.id))!;
    expect(stored.signed).toMatchObject({ name: "Sam Rivera", typed: true });
    expect(stored.signed!.mark).toBeUndefined();
  });

  it("will not sign a draft that was never sent", async () => {
    const { contract: c } = await make();
    const res = await signReq(c.id, { name: "Sam Rivera", email: "sam@example.com", agree: true, hash: await sha256Hex(c.text) });
    expect(res.status).toBe(404);
  });

  it("signs once: stores who, when and the text hash, locks the text, updates the lead and mails both", async () => {
    const { contract: c } = await make();
    await send(c);
    const hash = await sha256Hex(c.text);
    expect((await signReq(c.id, { name: "Sam Rivera", email: "sam@example.com", agree: false, hash })).status).toBe(400);
    const res = await signReq(c.id, { name: "Sam Rivera", email: "sam@example.com", agree: true, hash });
    expect(res.status).toBe(200);
    const stored = (await readContract(kv as never, await seal(), c.id))!;
    expect(stored.signed).toMatchObject({
      name: "Sam Rivera",
      email: "sam@example.com",
      ip: "203.0.113.9",
      ua: "Test UA",
      hash,
      mark: "M40 120 Q80 60 120 110 Q160 150 200 90 L240 100",
    });
    expect(stored.signed!.hash).toBe(await sha256Hex(stored.text));
    const l = (await readLead(kv as never, await seal(), LEAD))!;
    expect(l.contract).toBe("Signed");
    expect(l.events.at(-1)).toMatchObject({ kind: "contract", ref: `signed:${c.id}` });
    expect(client.sent.at(-1)!.subject).toBe("Contract signed");
    const files = (client.sent.at(-1)!.attachments as { filename: string; disposition: string; content: Uint8Array }[]).filter(
      (a) => a.disposition === "attachment",
    );
    expect(files.map((f) => f.filename)).toEqual(["Contract - Sam Rivera.html"]);
    expect(new TextDecoder().decode(files[0].content)).toContain("<svg");
    expect(hello.sent.at(-1)!.subject).toBe("Signed: Sam Rivera");

    // A second signature, and any edit, are refused.
    expect((await signReq(c.id, { name: "Someone Else", email: "x@example.com", agree: true, hash })).status).toBe(409);
    expect((await send({ ...stored, text: "New terms." })).status).toBe(409);
    expect((await readContract(kv as never, await seal(), c.id))!.signed!.name).toBe("Sam Rivera");
  });

  it("refuses a signature on text that changed since the page loaded", async () => {
    const { contract: c } = await make();
    await send(c);
    const old = await sha256Hex(c.text);
    await send({ ...c, text: `${c.text} Changed.` });
    const res = await signReq(c.id, { name: "Sam Rivera", email: "sam@example.com", agree: true, hash: old });
    expect(res.status).toBe(409);
    expect((await readContract(kv as never, await seal(), c.id))!.signed).toBeUndefined();
  });

  it("serves the signed copy as an escaped attachment", async () => {
    const { contract: c } = await make();
    await send(c);
    await signReq(c.id, { name: "<img src=x onerror=alert(1)>", email: "sam@example.com", agree: true, hash: await sha256Hex(c.text) });
    const res = await GET(admin("GET", undefined, `?copy=${c.id}`));
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const html = await res.text();
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&#60;img");
  });
});

describe("fillContract / signedCopy", () => {
  it("leaves readable blanks when the lead has no date or quote", () => {
    expect(fillContract("{date} {fee}", { name: "A" })).toBe("to be set to be set");
  });
  it("never guesses a deposit or a usage for work with no listed terms", () => {
    const terms = (l: object) => fillContract("{deposit} | {usage}", { name: "A", ...l });
    for (const kind of [undefined, "", "campaign", "editorial", "music", "Brand lookbook", "Portrait of the CEO"])
      expect(terms({ kind, quote: 5000 })).toBe("to be set | to be set");
    expect(terms({ kind: "portrait" })).toBe("to be set | Personal use");
    expect(terms({ kind: "portraits" })).toBe(`$${DEPOSITS.portraits} | Personal use`);
    expect(terms({ kind: "model-test" })).toBe(`$${DEPOSITS["model-test"]} | Personal use`);
    // As the service pages and the home card store them.
    expect(terms({ kind: "Portraits" })).toBe(`$${DEPOSITS.portraits} | Personal use`);
    expect(terms({ kind: "Weddings: Engagement · When: June 2027" })).toBe("to be set | Personal use");
  });
  it("states the licence on the lead, and the deposit they paid, but not on a later job of another kind", () => {
    const paid = { name: "A", licence: { use: "Web and social", end: "2027-12-31" } };
    const events = [{ at: "2026-11-01T00:00:00Z", kind: "payment" as const, note: "Deposit", amount: 900 }];
    expect(fillContract("{deposit} | {usage}", { ...paid, events })).toBe("$900 | Web and social, until December 31, 2027");
    expect(fillContract("{deposit}", { ...paid, kind: "portraits", events })).toBe("$900");
    expect(fillContract("{deposit}", { ...paid, kind: "campaign", events })).toBe("to be set");
    expect(fillContract("{deposit}", { ...paid, kind: "campaign", deposit: "https://dashboard.stripe.com/payments/pi_OLD" })).toBe(
      "to be set",
    );
    // An old booking: a Stripe link, no amount on the log. Every deposit was $100 then.
    expect(fillContract("{deposit}", { ...paid, deposit: "https://dashboard.stripe.com/payments/pi_OLD" })).toBe("$100");
  });
  it("shows the record on the copy", () => {
    const c = {
      id: "AbCdEfGh12345678",
      lead: LEAD,
      to: { name: "A", email: "a@example.com" },
      text: "T",
      createdAt: "",
      updatedAt: "",
      signed: { name: "A", email: "a@example.com", ip: "1.2.3.4", ua: "UA", at: "2026-11-15T20:00:00Z", hash: "f".repeat(64) },
    } as Contract;
    expect(signedCopy(c)).toContain("f".repeat(64));
  });
});

describe("DELETE /api/contract", () => {
  const del = (id: string) => DELETE(admin("DELETE", { id }));
  const ofLead = async () => ((await (await GET(admin("GET", undefined, `?lead=${LEAD}`))).json()) as { contract: Contract | null }).contract;

  it("deletes a draft the client never saw, off the lead and the list", async () => {
    const { contract: c } = await made();
    const r = await del(c.id);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ deleted: c.id, contract: null, url: null });
    expect(await ofLead()).toBeNull();
    expect(((await (await GET(admin("GET", undefined, "?all"))).json()) as { contracts: unknown[] }).contracts).toEqual([]);
    expect(await readContract(kv as never, await seal(), c.id)).toBeNull();
  });

  it("puts the lead back on its signed contract when the draft came after one", async () => {
    const { contract: old } = await make();
    await send(old);
    await signReq(old.id, { name: "Sam Rivera", email: "sam@example.com", agree: true, hash: await sha256Hex(old.text) });
    const { contract: next } = await made();
    expect(next.id).not.toBe(old.id);
    const r = await del(next.id);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { contract: Contract }).contract.id).toBe(old.id);
    expect((await ofLead())?.id).toBe(old.id);
    expect(await readContract(kv as never, await seal(), next.id)).toBeNull();
  });

  it("takes ?id= as well", async () => {
    const { contract: c } = await made();
    expect((await DELETE(admin("DELETE", undefined, `?id=${c.id}`))).status).toBe(200);
    expect(await ofLead()).toBeNull();
  });

  it("refuses a sent one", async () => {
    const { contract: c } = await make();
    await send(c);
    expect((await del(c.id)).status).toBe(409);
    expect((await ofLead())?.id).toBe(c.id);
  });

  it("refuses a signed one", async () => {
    const { contract: c } = await make();
    await send(c);
    await signReq(c.id, { name: "Sam Rivera", email: "sam@example.com", agree: true, hash: await sha256Hex(c.text) });
    expect((await readContract(kv as never, await seal(), c.id))!.signed).toBeDefined();
    expect((await del(c.id)).status).toBe(409);
    expect((await ofLead())?.id).toBe(c.id);
  });

  it("refuses one that is not the lead's contract now", async () => {
    const { contract: c } = await made();
    await kv.put(`leadcontract:${LEAD}`, "Y".repeat(16));
    expect((await del(c.id)).status).toBe(409);
    expect(await readContract(kv as never, await seal(), c.id)).not.toBeNull();
  });

  it("says Gone for an unknown id, and refuses without the admin key", async () => {
    expect((await del("Q".repeat(16))).status).toBe(404);
    expect((await DELETE(new Request("https://juliangigola.com/api/contract?id=x", { method: "DELETE" }))).status).toBe(401);
  });
});
