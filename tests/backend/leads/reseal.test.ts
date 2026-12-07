import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readLead, recordLead } from "@/lib/leads/lead-store";
import { readLog } from "@/lib/leads/activity-log";
import { sealer, sealerFor } from "@/lib/seal";
import { resealPage, RESEAL_PAGE } from "@/lib/leads/reseal";
import { FakeKV } from "../fakes";
import { desk } from "../desk-routes";

/* Rotating LEADS_KEY (lib/seal.ts SealKeys, POST /api/leads/reseal): every row sealed under the old key opens
   under the new one once the walk is done, under the same KV name, and nothing else in INBOX changes. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const OLD = btoa("o".repeat(32));
const NEW = btoa("n".repeat(32));
let kv: FakeKV;

const lead = (env: Record<string, unknown>, email: string) =>
  recordLead({ ...env, INBOX: kv as never }, email, {
    event: { at: "2026-11-01T10:00:00Z", kind: "inquiry", ref: `msg:${email}` },
    name: email.split("@")[0],
  });

/** Every page of the walk through the route, as the runbook's loop does it. */
async function walk(dry = false) {
  let cursor: string | undefined;
  const pages = [];
  for (;;) {
    const r = await desk("POST", "/reseal", { body: { cursor, dry } });
    expect(r.status).toBe(200);
    const page = await r.json();
    pages.push(page);
    if (page.done) return pages;
    cursor = page.cursor;
  }
}

beforeEach(() => {
  kv = new FakeKV();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("rotating LEADS_KEY", () => {
  it("moves every lead, its summary and its log to the new key, keeps their names, and leaves plain rows alone", async () => {
    await lead({ LEADS_KEY: OLD }, "maya@example.com");
    await kv.put("msg:plain", JSON.stringify({ hello: 1 }), { metadata: { type: "portrait" } });
    const names = [...kv.data.keys()].sort();
    const id = await (await sealer(OLD))!.id("maya@example.com");

    ctx.env = { INBOX: kv, TEST_ACCESS: "inbox-key-for-tests", LEADS_KEY: NEW, LEADS_KEY_OLD: OLD, LEADS_ID_KEY: OLD };
    const dry = await walk(true);
    expect(dry.at(-1).rotating).toBe(true);
    expect(dry.reduce((n, p) => n + p.resealed, 0)).toBeGreaterThan(0);
    // A dry run writes nothing: the old key alone still opens the lead.
    expect(await readLead(kv as never, (await sealer(OLD))!, id)).not.toBeNull();

    const pages = await walk();
    expect(pages.flatMap((p) => p.unopenable)).toEqual([]);
    expect([...kv.data.keys()].sort()).toEqual(names);
    expect(kv.data.get("msg:plain")!.value).toBe(JSON.stringify({ hello: 1 }));

    // LEADS_KEY_OLD deleted: everything still opens, by the same id.
    const after = (await sealerFor({ LEADS_KEY: NEW, LEADS_ID_KEY: OLD }))!;
    expect(await after.id("maya@example.com")).toBe(id);
    expect((await readLead(kv as never, after, id))!.name).toBe("maya");
    const meta = kv.data.get(`lead:${id}`)!.metadata as { s: string };
    expect(await after.open(meta.s)).toMatchObject({ name: "maya" });
    expect(await readLog(kv as never, after, id)).not.toEqual([]);
    // A second walk finds nothing left to do.
    expect((await walk()).reduce((n, p) => n + p.resealed, 0)).toBe(0);
  });

  it("pages through INBOX, names rows no key opens, and keeps a row's expiry", async () => {
    const old = (await sealer(OLD))!;
    for (let i = 0; i < RESEAL_PAGE + 5; i++) await kv.put(`proof:${String(i).padStart(3, "0")}`, await old.seal({ i }));
    await kv.put("contract:lost", await (await sealer(btoa("s".repeat(32))))!.seal({}));
    ctx.env = { INBOX: kv, TEST_ACCESS: "inbox-key-for-tests", LEADS_KEY: NEW, LEADS_KEY_OLD: OLD };
    const pages = await walk();
    expect(pages).toHaveLength(2);
    expect(pages.reduce((n, p) => n + p.resealed, 0)).toBe(RESEAL_PAGE + 5);
    expect(pages.flatMap((p) => p.unopenable)).toEqual(["contract:lost"]);

    const put = vi.spyOn(kv, "put");
    const box = await old.seal("x");
    await kv.put("undo:a", box);
    put.mockClear();
    const inbox = {
      ...kv,
      get: kv.get.bind(kv),
      put: kv.put.bind(kv),
      delete: kv.delete.bind(kv),
      list: async () => ({
        keys: [{ name: "undo:a", expiration: Date.now() / 1000 + 3600 }],
        list_complete: true as const,
        cacheStatus: null,
      }),
    };
    await resealPage(inbox as never, (await sealerFor({ LEADS_KEY: NEW, LEADS_KEY_OLD: OLD }))!, undefined, false);
    expect(put.mock.calls[0][2]).toMatchObject({ expiration: expect.any(Number) });
  });

  it("never overwrites a desk write that lands between its read and its write", async () => {
    const box = await (await sealer(OLD))!.seal("old copy");
    await kv.put("log:x", box);
    const s = (await sealerFor({ LEADS_KEY: NEW, LEADS_KEY_OLD: OLD }))!;
    const fresh = await s.seal("desk wrote this");
    let reads = 0;
    const racing = {
      ...kv,
      put: kv.put.bind(kv),
      delete: kv.delete.bind(kv),
      list: kv.list.bind(kv),
      get: async (k: string) => (++reads === 2 ? (await kv.put(k, fresh), kv.get(k)) : kv.get(k)),
    };
    await resealPage(racing as never, s, undefined, false);
    expect(await s.open(kv.data.get("log:x")!.value as string)).toBe("desk wrote this");
  });

  it("sits behind the admin gate", async () => {
    ctx.env = { INBOX: kv, TEST_ACCESS: "inbox-key-for-tests", LEADS_KEY: NEW };
    expect((await desk("POST", "/reseal", { key: null })).status).toBe(401);
  });
});
