import { beforeEach, describe, expect, it, vi } from "vitest";
import { sealer } from "@/lib/seal";
import { personKey, writeLead } from "@/lib/leads/lead-store";
import { applyLeadEvent, type Lead } from "@/lib/leads/leads";
import { enquiryKey, summary, type Enquiry } from "@/lib/leads/enquiry";
import { writeContract, type Contract } from "@/lib/contracts/contract";
import { writeProof } from "@/lib/proofs/proof-store";
import { proofKey, type Proof } from "@/lib/proofs/proof-model";
import { FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";
import { desk } from "../desk-routes";

/* A privacy request (PRIV-3, the policy's "a copy in a portable form"): POST /api/leads/export { email } gathers one
   address's lead, log, enquiries, contract and galleries into one JSON download, and nobody else's. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const s = (await sealer(LEADS_KEY))!;
const at = (h: number) => new Date(Date.UTC(2026, 10, 20, h)).toISOString();
const MAYA = "maya@example.com";
const BRAND = "brand@example.com";
let kv: FakeKV;

async function enquiry(email: string, h: number, message: string) {
  const e: Enquiry = {
    id: `id${h}`,
    at: at(h),
    type: "Portraits",
    name: "Maya",
    email,
    detail: "",
    message,
    read: true,
    files: ["me.jpg"],
  };
  const key = enquiryKey(Date.parse(e.at), `n${h}`);
  await kv.put(key, JSON.stringify(e), { metadata: summary(e) });
  return key;
}

function gallery(token: string, extra: Partial<Proof>): Proof {
  return {
    token,
    name: "Nov 20 portraits",
    included: 2,
    price: 15,
    days: 14,
    createdAt: at(5),
    frames: ["a", "b"].map((id) => ({ id, file: `${id}.jpg`, w: 1, h: 1 })),
    selects: ["b"],
    notes: { b: "brighter please" },
    views: 1,
    pass: { salt: "pass-salt-xyz", hash: "pass-hash-xyz" },
    ...extra,
  };
}

async function seed() {
  const id = await s.id(MAYA);
  const msg = await enquiry(MAYA, 1, "Headshots in December?");
  await enquiry("someone@else.com", 2, "Not Maya");
  // Gmail-style variant of her address: the same person (`canonical`).
  await enquiry("Maya@Example.com", 3, "Following up");
  // Written as a record from before 2026-12-10, with the Notion page id it no longer reads.
  const lead = {
    ...applyLeadEvent(null, MAYA, { event: { at: at(1), kind: "inquiry", ref: msg }, name: "Maya" }),
    notion: "notion-page-id",
    notes: "Prefers mornings",
  } as Lead;
  await writeLead(kv as never, s, id, lead, null);
  const contract: Contract = {
    id: "C".repeat(16),
    lead: id,
    to: { name: "Maya", email: MAYA },
    text: "Agreement",
    createdAt: at(4),
    updatedAt: at(4),
    signed: { name: "Maya", email: MAYA, ip: "203.0.113.9", ua: "Safari", at: at(4), hash: "h" },
  };
  await writeContract(kv as never, s, contract);
  await writeProof(kv as never, s, gallery("tok-maya", { email: MAYA, submittedBy: MAYA, submittedAt: at(6) }));
  await writeProof(kv as never, s, gallery("tok-other", { email: "other@example.com" }));
  // Maya is also the art director on a brand's lead.
  const brandId = await s.id(BRAND);
  await writeLead(kv as never, s, brandId, {
    ...applyLeadEvent(null, BRAND, { event: { at: at(2), kind: "inquiry" }, name: "Brand Co" }),
    notes: "Brand's private notes",
    people: [{ name: "Maya", email: MAYA, role: "Art director" }],
  });
  await kv.put(personKey(id), brandId);
  return { id };
}

beforeEach(() => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY };
});

const get = (email: string, key?: string | null) =>
  desk("POST", "/export", key === undefined ? { body: { email } } : { body: { email }, key });

describe("POST /api/leads/export", () => {
  it("gathers one address's lead, log, enquiries, contract and galleries as a JSON download", async () => {
    await seed();
    const r = await get(MAYA);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("application/json");
    expect(r.headers.get("cache-control")).toContain("no-store");
    // No address in the file name.
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="my-data-juliangigola-\d{4}-\d{2}-\d{2}\.json"$/);
    const x = await r.json();

    expect(x.email).toBe(MAYA);
    expect(x.lead).toMatchObject({ email: MAYA, name: "Maya", notes: "Prefers mornings" });
    // The desk's bookkeeping stays out, and an old record's `notion` id is dropped on read.
    for (const k of ["v", "rev", "unread", "notion"]) expect(x.lead).not.toHaveProperty(k);
    expect(x.activity.map((e: { kind: string }) => e.kind)).toContain("inquiry");

    expect(x.enquiries.map((e: { message: string }) => e.message)).toEqual(["Headshots in December?", "Following up"]);
    expect(x.enquiries[0]).not.toHaveProperty("read");
    expect(x.enquiries[0].files).toEqual(["me.jpg"]);

    expect(x.contract).toMatchObject({ to: { email: MAYA }, signed: { ip: "203.0.113.9" } });

    expect(x.galleries).toHaveLength(1);
    expect(x.galleries[0]).toMatchObject({ sentTo: MAYA, selects: ["b.jpg"], notes: { "b.jpg": "brighter please" } });
    const text = JSON.stringify(x);
    for (const secret of ["tok-maya", "pass-hash-xyz", "pass-salt-xyz", "Nov 20 portraits"]) expect(text).not.toContain(secret);

    // Her own line on the brand's lead, never the brand's record.
    expect(x.onOtherLeads).toEqual([{ name: "Maya", email: MAYA, role: "Art director" }]);
    expect(text).not.toContain("Brand's private notes");
    expect(text).not.toContain("Not Maya");
    expect(x.unreadable).toEqual([]);
    expect(x.elsewhere.length).toBeGreaterThan(0);
  });

  it("writes nothing", async () => {
    await seed();
    const before = kv.puts.length;
    expect((await get(MAYA)).status).toBe(200);
    expect(kv.puts.length).toBe(before);
  });

  it("finds a person on someone else's lead even with no lead of their own", async () => {
    await seed();
    await kv.put(personKey(await s.id("ana@agency.com")), await s.id(BRAND));
    const brand = await s.id(BRAND);
    const raw = (await kv.get(`lead:${brand}`))!;
    const lead = await s.open<Lead>(raw);
    await writeLead(kv as never, s, brand, { ...lead, people: [...(lead.people ?? []), { name: "Ana", email: "ana@agency.com" }] });
    const x = await (await get("ana@agency.com")).json();
    expect(x.lead).toBeNull();
    expect(x.onOtherLeads).toEqual([{ name: "Ana", email: "ana@agency.com" }]);
  });

  it("names a record that will not open instead of failing the file", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await seed();
    kv.data.get(proofKey("tok-maya"))!.value = "not-sealed";
    const r = await get(MAYA);
    expect(r.status).toBe(200);
    const x = await r.json();
    expect(x.galleries).toEqual([]);
    expect(x.unreadable).toEqual(["a gallery"]);
    vi.restoreAllMocks();
  });

  it("answers 404 for an address with nothing on record, 400 for none, 401 without the key", async () => {
    await seed();
    expect((await get("nobody@example.com")).status).toBe(404);
    expect((await desk("POST", "/export")).status).toBe(400);
    expect((await get(MAYA, null)).status).toBe(401);
  });

  it("takes the address from the body only, so it never sits in a URL or a request log", async () => {
    await seed();
    const route = await import("@/app/api/leads/export/route");
    expect(route).not.toHaveProperty("GET");
    expect((await desk("POST", `/export?email=${encodeURIComponent(MAYA)}`)).status).toBe(400);
  });

  it("a visitor's copy carries no one else's address", async () => {
    await seed();
    const kim = "kim@example.com";
    await writeProof(
      kv as never,
      s,
      gallery("tok-kim", {
        email: "owner@example.com",
        submittedBy: "owner@example.com",
        viewers: {
          [kim]: {
            name: "Kim",
            first: at(7),
            last: at(7),
            visits: 1,
            seconds: 5,
            devices: [],
            places: [],
            picks: [],
            looks: {},
            events: [],
          },
        },
      }),
    );
    const x = await (await get(kim)).json();
    expect(x.galleries).toHaveLength(1);
    expect(x.galleries[0].visits).toMatchObject({ name: "Kim" });
    expect(JSON.stringify(x)).not.toContain("owner@example.com");
  });
});
