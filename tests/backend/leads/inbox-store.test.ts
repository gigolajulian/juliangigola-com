import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bookingEnquiry, enquiry, enquiryKey, summary, MAX } from "@/lib/leads/enquiry";
import { inboxRows, putEnquiry, readEnquiry, sealedMeta, sealPage, SEAL_PAGE } from "@/lib/leads/inbox-store";
import { sealer } from "@/lib/seal";
import { resealPage } from "@/lib/leads/reseal";
import { FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";

/* The raw `msg:` rows, sealed (lib/leads/inbox-store.ts): no name, address or message in a value or in the
   metadata KV lists, rows from before still read, the one-off migration seals them in place, and a LEADS_KEY
   rotation carries them over like every other sealed row. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const { GET } = await import("@/app/api/inbox/route");
const { POST: SEAL } = await import("@/app/api/inbox/seal/route");

let kv: FakeKV;
const s = async () => (await sealer(LEADS_KEY))!;
const one = (at: number, id: string, extra: Partial<Parameters<typeof enquiry>[0]> = {}) =>
  enquiry({ type: "portrait", name: `Person ${id}`, email: `${id}@example.com`, detail: "Oct, SF", message: "Hello there", ...extra }, at, id);
const plain = async (at: number, id: string) => {
  const e = one(at, id);
  await kv.put(enquiryKey(at, id), JSON.stringify(e), { metadata: summary(e) });
  return enquiryKey(at, id);
};
const sealed = async (at: number, id: string) => {
  await putEnquiry(kv as never, await s(), enquiryKey(at, id), one(at, id));
  return enquiryKey(at, id);
};
const get = (query = "") =>
  GET(new Request(`https://juliangigola.com/api/inbox${query}`, { headers: { "cf-access-jwt-assertion": KEY } }));
const seal = (body: unknown) =>
  SEAL(new Request("https://juliangigola.com/api/inbox/seal", { method: "POST", headers: { "cf-access-jwt-assertion": KEY }, body: JSON.stringify(body) }));

beforeEach(() => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY };
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("a sealed row", () => {
  it("keeps only time, type and read in the clear", async () => {
    const k = await sealed(1_000, "aaaaaaaa");
    const raw = JSON.stringify(kv.data.get(k));
    for (const x of ["Person aaaaaaaa", "aaaaaaaa@example.com", "Oct, SF", "Hello there"]) expect(raw).not.toContain(x);
    expect(Object.keys(kv.data.get(k)!.metadata as object).sort()).toEqual(["at", "read", "s", "type"]);
    expect(await readEnquiry(kv as never, await s(), k)).toMatchObject({ name: "Person aaaaaaaa", message: "Hello there" });
  });

  it("fits KV's metadata at every field's limit, wide characters too, and the value keeps everything", async () => {
    const box = await s();
    for (const ch of ["x", "名", "🙂"]) {
      const e = {
        ...one(1_000, "aaaaaaaa", { name: ch.repeat(MAX.name), email: `${"e".repeat(MAX.email - 12)}@example.com`, detail: ch.repeat(MAX.detail) }),
        type: "booking",
        deposit: `https://dashboard.stripe.com/payments/pi_${"x".repeat(80)}`,
        depositUsd: 250,
      };
      const meta = await sealedMeta(box, e);
      expect(new TextEncoder().encode(JSON.stringify(meta)).length).toBeLessThanOrEqual(1024);
      const k = enquiryKey(1_000, ch === "x" ? "a" : ch === "名" ? "b" : "c");
      await putEnquiry(kv as never, box, k, e);
      expect((await readEnquiry(kv as never, box, k))!.name).toBe(e.name);
      // Listed, it still names the row, from the summary or the value.
      const row = (await inboxRows(kv as never, box)).find((r) => r.key === k)!;
      expect(row.name.length).toBeGreaterThan(0);
      expect(row.email).toBe(e.email);
      expect(row.sealed).toBeUndefined();
    }
  });

  it("seals a booking the same way", async () => {
    const e = bookingEnquiry({ eventTitle: "Portraits", attendees: [{ name: "Ana", email: "ana@example.com" }] }, 2_000, "bbbbbbbb");
    await putEnquiry(kv as never, await s(), enquiryKey(2_000, "bbbbbbbb"), e);
    const [row] = await inboxRows(kv as never, await s());
    expect(row).toMatchObject({ type: "booking", name: "Ana", email: "ana@example.com" });
  });
});

describe("the inbox list", () => {
  it("lists sealed and plain rows together, newest first, without reading a value", async () => {
    await plain(1_000, "aaaaaaaa");
    await sealed(2_000, "bbbbbbbb");
    const read = vi.spyOn(kv, "get");
    const { rows } = await (await get()).json();
    expect(rows.map((r: { name: string }) => r.name)).toEqual(["Person bbbbbbbb", "Person aaaaaaaa"]);
    expect(rows[0]).toMatchObject({ key: enquiryKey(2_000, "bbbbbbbb"), email: "bbbbbbbb@example.com", read: false });
    expect(read).not.toHaveBeenCalled();
  });

  it("opens one sealed message", async () => {
    const k = await sealed(1_000, "aaaaaaaa");
    expect((await (await get(`?key=${k}`)).json()).enquiry).toMatchObject({ message: "Hello there" });
  });

  it("lists a row no key opens by its time and type, and does not fail the rest", async () => {
    await sealed(1_000, "aaaaaaaa");
    await putEnquiry(kv as never, (await sealer(btoa("z".repeat(32))))!, enquiryKey(2_000, "zzzzzzzz"), one(2_000, "zzzzzzzz"));
    const res = await get();
    expect(res.status).toBe(200);
    const { rows } = await res.json();
    expect(rows[0]).toMatchObject({ key: enquiryKey(2_000, "zzzzzzzz"), type: "portrait", sealed: true, name: "" });
    expect(rows[1]).toMatchObject({ name: "Person aaaaaaaa" });
    expect((await get(`?key=${enquiryKey(2_000, "zzzzzzzz")}`)).status).toBe(500);
  });

  it("without LEADS_KEY still lists plain rows, and sealed ones by time and type only", async () => {
    await plain(1_000, "aaaaaaaa");
    await sealed(2_000, "bbbbbbbb");
    ctx.env = { INBOX: kv, TEST_ACCESS: KEY };
    const { rows } = await (await get()).json();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ sealed: true, name: "" });
    expect(rows[1]).toMatchObject({ name: "Person aaaaaaaa" });
  });
});

describe("the migration (POST /api/inbox/seal)", () => {
  it("is dry unless told otherwise, then seals every plain row in place, and a second run finds nothing", async () => {
    for (let i = 0; i < SEAL_PAGE + 3; i++) await plain(1_000 + i, `p${String(i).padStart(7, "0")}`);
    await sealed(9_000, "ssssssss");
    await kv.put("cool:x", "1");
    const walk = async (body: Record<string, unknown>) => {
      const pages = [];
      let cursor: string | undefined;
      for (;;) {
        const r = await seal({ ...body, cursor });
        expect(r.status).toBe(200);
        const p = await r.json();
        pages.push(p);
        if (p.done) return pages;
        cursor = p.cursor;
      }
    };
    const before = JSON.stringify([...kv.data]);
    const dry = await walk({});
    expect(dry.reduce((n, p) => n + p.sealed, 0)).toBe(SEAL_PAGE + 3);
    expect(JSON.stringify([...kv.data])).toBe(before);

    const names = [...kv.data.keys()].sort();
    const wet = await walk({ dry: false });
    expect(wet.length).toBeGreaterThan(1);
    expect(wet.reduce((n, p) => n + p.sealed, 0)).toBe(SEAL_PAGE + 3);
    expect([...kv.data.keys()].sort()).toEqual(names);
    for (const k of names.filter((n) => n.startsWith("msg:"))) expect(JSON.stringify(kv.data.get(k))).not.toContain("@example.com");
    expect(kv.data.get("cool:x")!.value).toBe("1");
    const rows = await inboxRows(kv as never, await s());
    expect(rows[0]).toMatchObject({ name: "Person p0000000", email: "p0000000@example.com", read: false });
    expect(await readEnquiry(kv as never, await s(), rows[0].key)).toMatchObject({ message: "Hello there" });

    expect((await walk({ dry: false })).reduce((n, p) => n + p.sealed, 0)).toBe(0);
  });

  it("rebuilds the summary from the value when the plain metadata is missing or stale", async () => {
    const e = { ...one(1_000, "aaaaaaaa"), read: true };
    await kv.put(enquiryKey(1_000, "aaaaaaaa"), JSON.stringify(e));
    await sealPage(kv as never, await s(), undefined, false);
    expect(await kv.summaryOf(enquiryKey(1_000, "aaaaaaaa"))).toMatchObject({ name: "Person aaaaaaaa", read: true });
  });

  it("counts a row that is not an enquiry and leaves it", async () => {
    await kv.put("msg:junk", "{not json");
    const page = await sealPage(kv as never, await s(), undefined, false);
    expect(page).toMatchObject({ sealed: 0, unreadable: 1 });
    expect(kv.data.get("msg:junk")!.value).toBe("{not json");
  });

  it("is behind the gate and refused without LEADS_KEY", async () => {
    await plain(1_000, "aaaaaaaa");
    const r = await SEAL(new Request("https://juliangigola.com/api/inbox/seal", { method: "POST", body: "{}" }));
    expect(r.status).toBe(401);
    ctx.env = { INBOX: kv, TEST_ACCESS: KEY };
    expect((await seal({ dry: false })).status).toBe(503);
    expect(kv.json(enquiryKey(1_000, "aaaaaaaa"))).toMatchObject({ name: "Person aaaaaaaa" });
  });
});

describe("a row with no metadata", () => {
  it("lists from its value, time, type and read included", async () => {
    const e = { ...one(1_000, "aaaaaaaa"), read: true };
    await kv.put(enquiryKey(1_000, "aaaaaaaa"), await (await s()).seal(e));
    expect((await inboxRows(kv as never, await s()))[0]).toMatchObject({ at: e.at, type: "portrait", read: true, name: "Person aaaaaaaa" });
  });
});

describe("the privacy export", () => {
  it("finds a sealed row whose summary had to be trimmed, by its full address", async () => {
    const { subjectExport } = await import("@/lib/admin/subject-export");
    const email = `${"e".repeat(MAX.email - 12)}@example.com`;
    await putEnquiry(kv as never, await s(), enquiryKey(1_000, "aaaaaaaa"), one(1_000, "aaaaaaaa", { email, name: "名".repeat(MAX.name), detail: "名".repeat(MAX.detail) }));
    const out = await subjectExport(kv as never, await s(), email);
    expect(out.enquiries).toHaveLength(1);
    expect(out.enquiries[0]).toMatchObject({ email, message: "Hello there" });
  });
});

describe("rotating LEADS_KEY", () => {
  it("re-seals a msg row's value and summary under the new key", async () => {
    const OLD = btoa("o".repeat(32));
    const NEW = btoa("n".repeat(32));
    const k = enquiryKey(1_000, "aaaaaaaa");
    await putEnquiry(kv as never, (await sealer(OLD))!, k, one(1_000, "aaaaaaaa"));
    const rotating = (await sealer(NEW, { previous: OLD }))!;
    expect((await resealPage(kv as never, rotating, undefined, false)).resealed).toBe(1);
    const after = (await sealer(NEW))!;
    expect(await readEnquiry(kv as never, after, k)).toMatchObject({ name: "Person aaaaaaaa" });
    expect((await inboxRows(kv as never, after))[0]).toMatchObject({ email: "aaaaaaaa@example.com" });
  });
});
