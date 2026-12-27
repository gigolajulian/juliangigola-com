import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH as lrPatch, POST as lrPost } from "@/app/api/proof/route";
import { PATCH as deskPatch, POST as deskPost } from "@/app/api/proof/gallery/route";
import { writeLead } from "@/lib/leads/lead-store";
import { readProof, writeProof } from "@/lib/proofs/proof-store";
import { sealer } from "@/lib/seal";
import { FakeKV, LEADS_KEY, TEST_ACCESS } from "../fakes";

/* What a new gallery includes: 20 for a Portraits client, as the session promises, 10 for everyone else (Julian, 2026-12-27).
   Every frame past it is charged, so the number has to match what the client was told. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

type Handler = (r: Request) => Promise<Response | undefined>;
let kv: FakeKV;
const seal = async () => (await sealer(LEADS_KEY))!;
const send = async (h: Handler, body: Record<string, unknown>) => {
  const res = (await h(
    new Request("https://juliangigola.com/api/proof", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "cf-access-jwt-assertion": TEST_ACCESS },
    }),
  ))!;
  expect(res.ok).toBe(true);
  return res.json();
};
const stored = async (token: string) => (await readProof(kv as never, await seal(), token))!;
const included = async (token: string) => (await stored(token)).included;
const lead = async (email: string, kind?: string) => {
  const s = await seal();
  const at = "2026-12-01T00:00:00Z";
  const l = { email, name: "Maya", kind, stage: "Confirmed", stageAt: at, firstAt: at, lastAt: at, events: [] };
  await writeLead(kv as never, s, await s.id(email), l as never);
};
/** Lightroom's create: its form sends 10 whether or not Julian touched it. */
const fromLightroom = async (email: string, n = 10): Promise<string> =>
  (await send(lrPost, { action: "create", name: "Shoot", email, included: n, price: 15, days: 14 })).token;

beforeEach(async () => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS, LEADS_KEY, PROOFS: { put: vi.fn(), get: vi.fn(async () => null), delete: vi.fn() } };
  await lead("maya@x.com", "portraits");
});

describe("frames a new gallery includes", () => {
  it("is 20 for a Portraits client, from Lightroom and from the desk", async () => {
    expect(await included(await fromLightroom("maya@x.com"))).toBe(20);
    expect(await included((await send(deskPost, { name: "Shoot", email: "maya@x.com" })).token)).toBe(20);
  });

  it("reads the session however a lead spells it", async () => {
    for (const kind of ["Portraits", "portrait", "portrait session", "Portrait shoot"]) {
      await lead("other@x.com", kind);
      expect(await included(await fromLightroom("other@x.com")), kind).toBe(20);
    }
  });

  it("stays 10 for any other session, an address with no lead, and no address", async () => {
    for (const kind of ["headshots", "graduation", "graduation portraits", "wedding portraits", "weddings", undefined]) {
      await lead("other@x.com", kind);
      expect(await included(await fromLightroom("other@x.com")), String(kind)).toBe(10);
    }
    expect(await included(await fromLightroom("new@x.com"))).toBe(10);
    expect(await included(await fromLightroom(""))).toBe(10);
  });

  it("keeps a number Julian typed", async () => {
    expect(await included(await fromLightroom("maya@x.com", 15))).toBe(15);
    expect(await included((await send(deskPost, { name: "Shoot", email: "maya@x.com", included: 10 })).token)).toBe(10);
  });

  it("survives the next publish from Lightroom, and the desk can still lower it", async () => {
    const token = await fromLightroom("maya@x.com");
    await send(lrPatch, { token, email: "maya@x.com", included: 10, price: 15, days: 14 });
    expect(await included(token)).toBe(20);
    await send(deskPatch, { token, included: 25 });
    await send(lrPatch, { token, email: "maya@x.com", included: 10 });
    expect(await included(token)).toBe(25);
    await send(lrPatch, { token, included: 12 });
    expect(await included(token)).toBe(12);
    await send(deskPatch, { token, included: 10 });
    expect(await included(token)).toBe(10);
  });

  it("follows the client's address when it is added after the gallery is made", async () => {
    const token = await fromLightroom("");
    await send(lrPatch, { token, email: "maya@x.com", included: 10 });
    expect(await included(token)).toBe(20);
  });

  it("never changes a gallery that is already with its client", async () => {
    const token = await fromLightroom("");
    const s = await seal();
    await writeProof(kv as never, s, { ...(await stored(token)), sentAt: "2026-12-02T00:00:00Z" });
    await send(lrPatch, { token, email: "maya@x.com", included: 10 });
    expect(await included(token)).toBe(10);
    // Made before this rule, address and all: a republish leaves its 10.
    const old = await fromLightroom("maya@x.com");
    await send(deskPatch, { token: old, included: 10 });
    await send(lrPatch, { token: old, email: "maya@x.com", included: 10 });
    expect(await included(old)).toBe(10);
  });
});
