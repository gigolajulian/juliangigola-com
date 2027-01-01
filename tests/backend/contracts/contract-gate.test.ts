import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PATCH, POST } from "@/app/api/contract/route";
import { POST as SIGN } from "@/app/api/contract/[id]/route";
import { publicContract } from "@/lib/contracts/contract";
import { sealer } from "@/lib/seal";
import { writeLead } from "@/lib/leads/lead-store";
import { readContract, type Contract } from "@/lib/contracts/contract";
import type { Lead } from "@/lib/leads/leads";
import { FakeEmail, FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";

/* Sending a contract waits for a yes to the quote (lib/flags/leadrules.ts). Fake people only. */

const flag = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/flags/leadrules", () => ({
  get LEAD_RULES() {
    return flag.on;
  },
}));
const look = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/flags/leadlook", () => ({
  get LEAD_LOOK() {
    return look.on;
  },
}));
const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const LEAD = "a".repeat(32);
const AT = "2026-12-01T10:00:00Z";
const NO = "They haven't said yes to the quote yet.";
let kv: FakeKV, client: FakeEmail;
const seal = async () => (await sealer(LEADS_KEY))!;
const put = async (o: Partial<Lead>) =>
  writeLead(kv as never, await seal(), LEAD, {
    email: "sam@example.test",
    name: "Sam Rivera",
    stage: "Quoted",
    stageAt: AT,
    firstAt: AT,
    lastAt: AT,
    unread: false,
    quote: 1200,
    events: [],
    ...o,
  });
const admin = (method: string, body?: unknown, query = "") =>
  new Request(`https://juliangigola.com/api/contract${query}`, {
    method,
    headers: { "cf-access-jwt-assertion": KEY },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const make = () => POST(admin("POST", { lead: LEAD }));
const save = (c: Contract, send?: "mail" | "link") =>
  PATCH(admin("PATCH", { id: c.id, to: c.to, text: c.text.replace(/to be set/gi, "agreed"), send }));

beforeEach(() => {
  flag.on = true;
  look.on = false;
  kv = new FakeKV();
  client = new FakeEmail();
  ctx.env = {
    INBOX: kv,
    TEST_ACCESS: KEY,
    LEADS_KEY,
    CLIENT_EMAIL: client,
    EMAIL: new FakeEmail(),
    PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: true }) },
  };
});

describe("/api/contract before a yes", () => {
  it("makes, edits and saves one, with nothing for the client to open", async () => {
    await put({});
    const { contract } = (await (await make()).json()) as { contract: Contract };
    const res = await PATCH(admin("PATCH", { id: contract.id, to: contract.to, text: "New words, agreed." }));
    expect(res.status).toBe(200);
    const saved = (await readContract(kv as never, await seal(), contract.id))!;
    expect(saved.text).toBe("New words, agreed.");
    expect(saved.sentAt).toBeUndefined();
    expect(client.sent).toHaveLength(0);
  });

  describe("a link already sent", () => {
    const read = async (id: string) => (await readContract(kv as never, await seal(), id))!;
    /** The client signs what the link holds now, as the page would send it. */
    const signs = async (id: string) =>
      (
        await SIGN(
          new Request(`https://juliangigola.com/api/contract/${id}`, {
            method: "POST",
            body: JSON.stringify({
              name: "Sam Rivera",
              email: "sam@example.test",
              agree: true,
              typed: true,
              hash: (await publicContract(await read(id))).hash,
            }),
          }),
          { params: Promise.resolve({ id }) },
        )
      ).status;
    const sent = async () => {
      await put({ quoteYes: AT });
      const { contract } = (await (await make()).json()) as { contract: Contract };
      expect((await save(contract, "link")).status).toBe(200);
      return contract;
    };

    it.each<[string, (c: Contract) => Promise<Response>]>([
      ["saved again", (c) => save({ ...c, text: "A higher price, agreed." })],
      ["made again", () => make()],
    ])("closes when the contract is %s after the yes is gone, until he sends it again", async (_, change) => {
      const c = await sent();
      await put({ quote: 1500 });
      expect((await change(c)).status).toBe(200);
      const now = await read(c.id);
      expect(now.sentAt).toBeUndefined();
      expect(await signs(c.id)).toBe(404);
      expect((await read(c.id)).signed).toBeUndefined();
      await put({ quote: 1500, quoteYes: AT });
      expect((await save(now, "link")).status).toBe(200);
      expect(await signs(c.id)).toBe(200);
    });

    it("never deletes one that went out, after its link was closed", async () => {
      const c = await sent();
      await put({ quote: 1500 });
      await save({ ...c, text: "A higher price, agreed." });
      expect((await read(c.id)).sentAt).toBeUndefined();
      expect((await DELETE(admin("DELETE", { id: c.id }))).status).toBe(409);
      expect(await read(c.id)).toBeTruthy();
    });

    it("stays open through an edit while the yes stands, and with the flag off", async () => {
      const c = await sent();
      await save({ ...c, text: "Agreed, a comma moved." });
      expect((await read(c.id)).sentAt).toBeTruthy();
      flag.on = false;
      await put({});
      await save({ ...c, text: "Agreed again." });
      expect(await signs(c.id)).toBe(200);
    });

    it("stays open, on the words it was sent with, when only the price changes", async () => {
      const c = await sent();
      const text = (await read(c.id)).text;
      await put({ quote: 1500 });
      expect(await signs(c.id)).toBe(200);
      expect(await read(c.id)).toMatchObject({ text, signed: { name: "Sam Rivera" } });
    });

    it("never changes once signed", async () => {
      const c = await sent();
      await signs(c.id);
      const was = await read(c.id);
      await put({});
      expect((await save({ ...c, text: "Other words." })).status).toBe(409);
      expect(((await (await make()).json()) as { contract: Contract }).contract.id).not.toBe(c.id);
      expect(await read(c.id)).toEqual(was);
    });
  });

  it("keeps the day of a shoot already done on a booked lead's contract", async () => {
    await put({ stage: "Shot", when: "2026-12-05T18:00:00Z", events: [{ at: AT, kind: "booking", ref: "b1" }] });
    expect(((await (await make()).json()) as { contract: Contract }).contract.text).toContain("Saturday, December 5, 2026");
  });

  it("leaves the date to be set after a call, and takes one set by hand", async () => {
    const call = { when: "2027-01-05T18:00:00Z", events: [{ at: AT, kind: "call" as const, ref: "c1" }] };
    const line = async () => ((await (await make()).json()) as { contract: Contract }).contract.text;
    await put(call);
    expect(await line()).not.toContain("January 5, 2027");
    await put({ ...call, shootOn: "2027-02-14" });
    expect(await line()).toContain("Sunday, February 14, 2027");
  });

  it("gives the link of a sent one only while the yes stands, and writes nothing", async () => {
    await put({ quoteYes: AT });
    const { contract } = (await (await make()).json()) as { contract: Contract };
    const link = () => GET(admin("GET", undefined, `?link=${contract.id}`));
    expect((await link()).status).toBe(409);
    await save(contract, "link");
    kv.puts = [];
    expect(await (await link()).json()).toEqual({ url: `https://juliangigola.com/contract/${contract.id}` });
    await put({});
    kv.puts = [];
    const no = await link();
    expect([no.status, await no.json()]).toEqual([409, { error: NO }]);
    expect(kv.puts).toEqual([]);
  });

  it.each<[string, Partial<Lead>]>([
    ["a yes", { quoteYes: AT }],
    ["a booked lead", { stage: "Confirmed" }],
    ["a collab", { deal: "collab" }],
  ])("makes and sends one with %s", async (_, o) => {
    await put(o);
    const { contract } = (await (await make()).json()) as { contract: Contract };
    expect((await save(contract, "mail")).status).toBe(200);
    expect(client.sent).toHaveLength(1);
  });

  it("refuses to mail or link a draft once the yes is gone, but saves and reads it", async () => {
    await put({ quoteYes: AT });
    const { contract } = (await (await make()).json()) as { contract: Contract };
    await put({});
    for (const send of ["mail", "link"] as const) {
      const res = await save(contract, send);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: NO });
    }
    expect(client.sent).toHaveLength(0);
    expect((await readContract(kv as never, await seal(), contract.id))!.sentAt).toBeUndefined();
    expect((await save(contract)).status).toBe(200);
    expect((await GET(admin("GET", undefined, `?lead=${LEAD}`))).status).toBe(200);
    expect((await GET(admin("GET", undefined, `?copy=${contract.id}`))).status).toBe(200);
  });

  it("refuses with the new look alone too, and sends after the yes", async () => {
    Object.assign(flag, { on: false });
    look.on = true;
    await put({});
    const { contract } = (await (await make()).json()) as { contract: Contract };
    for (const send of ["mail", "link"] as const) {
      const no = await save(contract, send);
      expect([no.status, await no.json()]).toEqual([409, { error: NO }]);
    }
    expect(client.sent).toHaveLength(0);
    await put({ quoteYes: AT });
    expect((await save(contract, "mail")).status).toBe(200);
    expect(client.sent).toHaveLength(1);
  });

  it("leaves a call's date out of one made before the yes, with the new look alone too", async () => {
    const when = "2026-11-20T20:00:00Z";
    const text = async () => ((await (await make()).json()) as { contract: Contract }).contract.text;
    Object.assign(flag, { on: false });
    await put({ when });
    const asWas = await text();
    expect(asWas).toMatch(/November 20|Nov 20/);
    look.on = true;
    expect(await text()).not.toMatch(/November 20|Nov 20/);
  });

  it("asks nothing with the flag off", async () => {
    flag.on = false;
    await put({});
    const { contract } = (await (await make()).json()) as { contract: Contract };
    expect((await save(contract, "link")).status).toBe(200);
  });
});
