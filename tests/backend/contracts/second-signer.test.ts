import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PATCH, POST } from "@/app/api/contract/route";
import { POST as SIGN } from "@/app/api/contract/[id]/route";
import { sealer } from "@/lib/seal";
import { readLead, writeLead } from "@/lib/leads/lead-store";
import { openSigning, publicContract, readContract, signedCopy, signerKey, type Contract } from "@/lib/contracts/contract";
import { sha256Hex } from "@/lib/token";
import type { Lead } from "@/lib/leads/leads";
import { FakeEmail, FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";

/* A contract with a second signer (a model who is not the client): each has their own link, either order,
   Signed only once both have, and neither signature can overwrite the other. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const LEAD = "b".repeat(32);
let kv: FakeKV, client: FakeEmail, hello: FakeEmail;
const seal = async () => (await sealer(LEADS_KEY))!;
const lead: Lead = {
  email: "ana@example.com",
  name: "Ana Reyes",
  stage: "Confirmed",
  stageAt: "2026-11-01T00:00:00Z",
  firstAt: "2026-11-01T00:00:00Z",
  lastAt: "2026-11-01T00:00:00Z",
  unread: false,
  when: "2026-12-05T18:00:00Z",
  quote: 900,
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
const JO = { name: "Jo Park", email: "jo@example.com", role: "Model" };
const CLAUSE = "\n\n{second}, as {role}, also signs below.";
/** A contract made, filled, a second signer added with the clause, and sent by mail. */
async function sent(second: Record<string, unknown> | null = JO) {
  const o = (await (await POST(admin("POST", { lead: LEAD }))).json()) as { contract: Contract };
  const text = o.contract.text.replace(/to be set/gi, "agreed") + (second ? CLAUSE : "");
  const res = await PATCH(admin("PATCH", { id: o.contract.id, to: o.contract.to, text, second, send: "mail" }));
  return { res, c: ((await res.json()) as { contract: Contract }).contract };
}
const signReq = (id: string, body: Record<string, unknown>) =>
  SIGN(
    new Request(`https://juliangigola.com/api/contract/${id}`, {
      method: "POST",
      headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "Test UA" },
      body: JSON.stringify({ mark: "M40 120 Q80 60 120 110 Q160 150 200 90 L240 100", agree: true, ...body }),
    }),
    { params: Promise.resolve({ id }) },
  );
const stored = async (id: string) => (await readContract(kv as never, await seal(), id))!;
const paper = async () => (await readLead(kv as never, await seal(), LEAD))!.contract;

describe("a second signer", () => {
  it("fills {second} and {role}, mails each person their own link, and the model's link never opens the client's", async () => {
    const { res, c } = await sent();
    expect(res.status).toBe(200);
    expect(c.text).toContain("Jo Park, as Model, also signs below.");
    expect(c.second!.token).toMatch(/^[0-9A-Za-z]{16}$/);
    expect(c.second!.token).not.toBe(c.id);
    expect(client.sent.map((m) => m.to)).toEqual(["ana@example.com", "jo@example.com"]);
    expect(String(client.sent[1].text)).toContain(`/contract/${c.second!.token}`);
    expect(String(client.sent[1].text)).not.toContain(c.id);
    expect(String(client.sent[1].text)).toContain("You sign it as Model");
    const theirs = await openSigning(kv as never, await seal(), c.second!.token);
    expect(theirs!.as).toBe("second");
    const page = JSON.stringify(await publicContract(theirs!.c, "second"));
    expect(page).not.toContain("ana@example.com");
    expect(page).not.toContain(c.id);
  });

  it("holds the send while the text does not name them, or names {second} with nobody", async () => {
    const o = (await (await POST(admin("POST", { lead: LEAD }))).json()) as { contract: Contract };
    const text = o.contract.text.replace(/to be set/gi, "agreed");
    const unnamed = await PATCH(admin("PATCH", { id: o.contract.id, to: o.contract.to, text, second: JO, send: "mail" }));
    expect(unnamed.status).toBe(400);
    const nobody = await PATCH(admin("PATCH", { id: o.contract.id, to: o.contract.to, text: text + CLAUSE, second: null, send: "mail" }));
    expect(nobody.status).toBe(400);
    expect(client.sent).toHaveLength(0);
  });

  for (const first of ["client", "second"] as const)
    it(`signs in either order (${first} first): Sent and 1 of 2 until both, then Signed with every signature on the copy`, async () => {
      const { c } = await sent();
      const hash = await sha256Hex(c.text);
      const link = { client: c.id, second: c.second!.token };
      const who = { client: { name: "Ana Reyes", email: "ana@example.com" }, second: { name: "Jo Park", email: "jo@example.com" } };
      const other = first === "client" ? "second" : "client";
      client.sent.length = 0;
      expect((await signReq(link[first], { ...who[first], hash })).status).toBe(200);
      expect(await paper()).toBe("Sent");
      expect(client.sent.map((m) => m.to)).toEqual([who[first].email]);
      expect(String(client.sent[0].text)).toContain("final copy once");
      const rows = (await (await GET(admin("GET", undefined, "?all"))).json()) as { contracts: { signedAt?: string; signs?: string }[] };
      expect(rows.contracts[0]).toMatchObject({ signs: "1 of 2" });
      expect(rows.contracts[0].signedAt).toBeUndefined();
      // The text is locked once anyone has signed.
      expect((await PATCH(admin("PATCH", { id: c.id, to: c.to, text: "New.", second: JO }))).status).toBe(409);
      // The same slot twice is refused.
      expect((await signReq(link[first], { ...who[first], hash })).status).toBe(409);

      client.sent.length = 0;
      const res = await signReq(link[other], { ...who[other], hash });
      expect(res.status).toBe(200);
      expect(await paper()).toBe("Signed");
      expect(client.sent.map((m) => m.to).sort()).toEqual(["ana@example.com", "jo@example.com"]);
      const done = await stored(c.id);
      expect(done.signed!.name).toBe("Ana Reyes");
      expect(done.second!.signed!.name).toBe("Jo Park");
      const copy = signedCopy(done);
      expect(copy.match(/<svg/g)).toHaveLength(2);
      expect(copy).toContain("Signed by (Client)");
      expect(copy).toContain("Signed by (Model)");
      expect(copy).toContain("Sent by");
      // The model's mailed copy keeps the client's IP and device off it.
      const modelCopy = signedCopy(done, "second");
      expect(modelCopy.match(/203\.0\.113\.9/g)).toHaveLength(1);
      expect(modelCopy).not.toContain("ana@example.com");
    });

  it("keeps the client's signature when the model signs on a page opened before it", async () => {
    const { c } = await sent();
    const hash = await sha256Hex(c.text);
    await signReq(c.id, { name: "Ana Reyes", email: "ana@example.com", hash });
    await signReq(c.second!.token, { name: "Jo Park", email: "jo@example.com", hash });
    const raw = JSON.stringify(await (await seal()).open((await kv.get(`contract:${c.id}`)) as string));
    // The model's signature is only in its own record, never written into the client's.
    expect(raw).not.toContain('Jo Park","email":"jo@example.com","ip"');
    expect(await kv.get(signerKey(c.second!.token))).toBeTruthy();
    expect((await stored(c.id)).signed!.name).toBe("Ana Reyes");
  });

  it("retires the model's old link when their email changes before sending again", async () => {
    const { c } = await sent();
    const old = c.second!.token;
    const res = await PATCH(admin("PATCH", { id: c.id, to: c.to, text: c.text, second: { ...JO, email: "jo2@example.com" } }));
    const next = ((await res.json()) as { contract: Contract }).contract;
    expect(next.second!.token).not.toBe(old);
    expect(await openSigning(kv as never, await seal(), old)).toBeNull();
    expect((await signReq(old, { name: "Jo Park", email: "jo@example.com", hash: await sha256Hex(c.text) })).status).toBe(404);
  });

  it("leaves a contract with no second signer exactly as before: one signature is Signed", async () => {
    const { c } = await sent(null);
    expect(c.second).toBeUndefined();
    await signReq(c.id, { name: "Ana Reyes", email: "ana@example.com", hash: await sha256Hex(c.text) });
    expect(await paper()).toBe("Signed");
    expect(hello.sent.at(-1)!.subject).toBe("Signed: Ana Reyes");
  });

  it("never loses the final copy when neither sign saw the other: the desk's next read marks Signed and mails both once", async () => {
    const { c } = await sent();
    const hash = await sha256Hex(c.text);
    await signReq(c.id, { name: "Ana Reyes", email: "ana@example.com", hash });
    // The model's record written as if their sign had read the contract before the client's signature landed.
    await kv.put(
      `contractsigner:${c.second!.token}`,
      await (
        await seal()
      ).seal({
        contract: c.id,
        token: c.second!.token,
        signed: {
          name: "Jo Park",
          email: "jo@example.com",
          ip: "",
          ua: "",
          at: "2026-11-21T00:00:00Z",
          hash,
          mark: "M40 120 Q80 60 120 110 Q160 150 200 90",
        },
      }),
    );
    expect(await paper()).toBe("Sent");
    client.sent.length = 0;
    await GET(admin("GET", undefined, `?lead=${LEAD}`));
    expect(await paper()).toBe("Signed");
    expect(client.sent.map((m) => m.to).sort()).toEqual(["ana@example.com", "jo@example.com"]);
    await GET(admin("GET", undefined, `?lead=${LEAD}`));
    expect(client.sent).toHaveLength(2);
  });

  it("will not retire a link that has already signed, or start over a half-signed contract", async () => {
    const { c } = await sent();
    await signReq(c.second!.token, { name: "Jo Park", email: "jo@example.com", hash: await sha256Hex(c.text) });
    const stale = { ...c, second: { name: JO.name, email: "jo2@example.com", role: "Model" } };
    expect((await PATCH(admin("PATCH", { id: c.id, to: c.to, text: c.text, second: stale.second }))).status).toBe(409);
    expect((await POST(admin("POST", { lead: LEAD }))).status).toBe(409);
    expect((await stored(c.id)).second!.signed!.name).toBe("Jo Park");
  });

  it("drops the model's signature when a desk edit that missed it changed the text: they sign the new text again", async () => {
    const { c } = await sent();
    await signReq(c.second!.token, { name: "Jo Park", email: "jo@example.com", hash: await sha256Hex(c.text) });
    // A save from a read that had not seen their signature yet.
    const { writeContract } = await import("@/lib/contracts/contract");
    const edited = { ...c, text: c.text + "\n\nOne more line." };
    await writeContract(kv as never, await seal(), edited);
    expect((await stored(c.id)).second!.signed).toBeUndefined();
    expect((await stored(c.id)).second!.resign).toBeTruthy();
    const page = await publicContract((await openSigning(kv as never, await seal(), c.second!.token))!.c, "second");
    expect(page.signed).toBeNull();
    expect((await signReq(c.second!.token, { name: "Jo Park", email: "jo@example.com", hash: await sha256Hex(edited.text) })).status).toBe(
      200,
    );
    expect((await stored(c.id)).second!.signed!.hash).toBe(await sha256Hex(edited.text));
  });

  it("mails the final copies once, whatever the lead's status does after", async () => {
    const { c } = await sent();
    const hash = await sha256Hex(c.text);
    await signReq(c.id, { name: "Ana Reyes", email: "ana@example.com", hash });
    await signReq(c.second!.token, { name: "Jo Park", email: "jo@example.com", hash });
    const n = client.sent.length;
    const l = (await readLead(kv as never, await seal(), LEAD))!;
    await writeLead(kv as never, await seal(), LEAD, { ...l, contract: "Sent" }, l);
    await GET(admin("GET", undefined, `?lead=${LEAD}`));
    await GET(admin("GET", undefined, `?lead=${LEAD}`));
    expect(client.sent).toHaveLength(n);
  });

  it("will not refill a sent two-signer contract from a template that never names the model", async () => {
    const { c } = await sent();
    const res = await POST(admin("POST", { lead: LEAD }));
    // 409 while the template leaves lines to be set, 400 (the model unnamed) once it fills them all: either way nothing changes.
    expect([400, 409]).toContain(res.status);
    expect((await stored(c.id)).text).toBe(c.text);
    const { fillSecond, signersUnnamed } = await import("@/lib/contracts/contract");
    expect(fillSecond("{second} signs as {role}.", JO)).toBe("Jo Park signs as Model.");
    expect(signersUnnamed({ ...c, text: "No clause." })).toContain("Jo Park");
  });

  it("voids a half-signed contract: links stop, whoever signed is told, and a new one can start", async () => {
    const { c } = await sent();
    await signReq(c.second!.token, { name: "Jo Park", email: "jo@example.com", hash: await sha256Hex(c.text) });
    client.sent.length = 0;
    expect((await PATCH(admin("PATCH", { id: c.id, void: true }))).status).toBe(200);
    expect(client.sent.map((m) => [m.to, m.subject])).toEqual([["jo@example.com", "Contract cancelled"]]);
    expect(await openSigning(kv as never, await seal(), c.id)).toBeNull();
    expect(await openSigning(kv as never, await seal(), c.second!.token)).toBeNull();
    expect((await signReq(c.id, { name: "Ana Reyes", email: "ana@example.com", hash: await sha256Hex(c.text) })).status).toBe(404);
    expect(await paper()).toBe("Not sent");
    // On record still, with their signature.
    expect((await stored(c.id)).second!.signed!.name).toBe("Jo Park");
    const fresh = (await (await POST(admin("POST", { lead: LEAD }))).json()) as { contract: Contract };
    expect(fresh.contract.id).not.toBe(c.id);
    expect(fresh.contract.second).toBeUndefined();
  });

  it("stays voided when a sign that read it before the void writes after it", async () => {
    const { c } = await sent();
    await signReq(c.second!.token, { name: "Jo Park", email: "jo@example.com", hash: await sha256Hex(c.text) });
    await PATCH(admin("PATCH", { id: c.id, void: true }));
    const { writeContract, contractOf } = await import("@/lib/contracts/contract");
    await writeContract(kv as never, await seal(), c);
    expect(await openSigning(kv as never, await seal(), c.id)).toBeNull();
    expect(await contractOf(kv as never, await seal(), LEAD)).toBeNull();
  });

  it("puts the lead back on Signed when a late 1 of 2 step lands after both signed, without mailing again", async () => {
    const { c } = await sent();
    const hash = await sha256Hex(c.text);
    await signReq(c.id, { name: "Ana Reyes", email: "ana@example.com", hash });
    await signReq(c.second!.token, { name: "Jo Park", email: "jo@example.com", hash });
    const n = client.sent.length;
    const { contractStep } = await import("@/lib/contracts/contract-lead");
    await contractStep(kv as never, await seal(), LEAD, "Sent", {
      at: "2026-11-21T00:00:00Z",
      kind: "contract",
      ref: `signed:${c.id}:client`,
      note: "late",
    });
    await GET(admin("GET", undefined, `?lead=${LEAD}`));
    expect(await paper()).toBe("Signed");
    expect(client.sent).toHaveLength(n);
  });

  it("voids only a half-signed contract", async () => {
    const { c } = await sent();
    expect((await PATCH(admin("PATCH", { id: c.id, void: true }))).status).toBe(409);
  });

  it("gives the model their own data in an export: their line and signature, not the client's", async () => {
    const { c } = await sent();
    await signReq(c.second!.token, { name: "Jo Park", email: "jo@example.com", hash: await sha256Hex(c.text) });
    const { subjectExport } = await import("@/lib/admin/subject-export");
    const x = await subjectExport(kv as never, (await seal()) as never, "jo@example.com");
    expect(x.signedAsSecond).toEqual([expect.objectContaining({ contract: c.id, role: "Model", name: "Jo Park" })]);
    expect(x.signedAsSecond[0].signed!.ip).toBe("203.0.113.9");
    expect(JSON.stringify(x.signedAsSecond)).not.toContain("ana@example.com");
    expect((await subjectExport(kv as never, (await seal()) as never, "ana@example.com")).signedAsSecond).toEqual([]);
  });

  it("is not Signed when the two signed different texts", async () => {
    const { isComplete } = await import("@/lib/contracts/contract");
    const sig = (hash: string) => ({ name: "X Y", email: "x@example.com", ip: "", ua: "", at: "2026-11-21T00:00:00Z", hash });
    expect(isComplete({ signed: sig("a"), second: { token: "t", name: "Jo", email: "", role: "Model", signed: sig("b") } })).toBe(false);
    expect(isComplete({ signed: sig("a"), second: { token: "t", name: "Jo", email: "", role: "Model", signed: sig("a") } })).toBe(true);
  });
});

describe("deleting a draft with a second signer", () => {
  const del = (id: string) => DELETE(admin("DELETE", { id }));

  it("takes the second signer's link with it, so their token opens nothing", async () => {
    const o = (await (await POST(admin("POST", { lead: LEAD }))).json()) as { contract: Contract };
    const text = o.contract.text.replace(/to be set/gi, "agreed") + CLAUSE;
    const saved = await PATCH(admin("PATCH", { id: o.contract.id, to: o.contract.to, text, second: JO }));
    const c = ((await saved.json()) as { contract: Contract }).contract;
    expect(c.sentAt).toBeUndefined();
    const token = c.second!.token;
    expect(await kv.get(`contractlink:${token}`)).toBe(c.id);
    expect((await del(c.id)).status).toBe(200);
    expect(await kv.get(`contractlink:${token}`)).toBeNull();
    expect(await kv.get(signerKey(token))).toBeNull();
    expect(await openSigning(kv as never, await seal(), token)).toBeNull();
  });

  it("refuses one only the second signer signed, even with its sent mark and log gone", async () => {
    const { c } = await sent();
    await signReq(c.second!.token, { name: "Jo Park", email: "jo@example.com", hash: await sha256Hex(c.text) });
    const { writeContract } = await import("@/lib/contracts/contract");
    await writeContract(kv as never, await seal(), { ...(await stored(c.id)), sentAt: undefined });
    await kv.delete(`log:${LEAD}`);
    expect((await del(c.id)).status).toBe(409);
    expect((await stored(c.id)).second!.signed!.name).toBe("Jo Park");
    expect(await kv.get(signerKey(c.second!.token))).not.toBeNull();
  });

  it("refuses a voided one, even if the lead points at it again", async () => {
    const { c } = await sent();
    await signReq(c.second!.token, { name: "Jo Park", email: "jo@example.com", hash: await sha256Hex(c.text) });
    await PATCH(admin("PATCH", { id: c.id, void: true }));
    await kv.put(`leadcontract:${LEAD}`, c.id);
    expect((await del(c.id)).status).toBe(409);
    expect((await stored(c.id)).voidedAt).toBeDefined();
  });
});
