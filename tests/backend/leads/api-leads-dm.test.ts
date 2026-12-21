import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseDmItems } from "@/lib/leads/dm-import";
import { recordLead } from "@/lib/leads/lead-store";
import { FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";
import { sealer } from "@/lib/seal";
import { desk } from "../desk-routes";
import fixture from "./fixtures/muse-leads-sync.json";

/* Instagram and Threads DMs from Muse (`lib/leads/dm-import.ts`) folded into leads by /api/leads/import/dm. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

let kv: FakeKV;
beforeEach(() => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY };
});
afterEach(() => vi.unstubAllGlobals());

const idOf = async (email: string) => (await sealer(LEADS_KEY)!).id(email);
const post = async (items: unknown, dry = false) => (await desk("POST", "/import/dm", { body: { dry, items } })).json();
const open = async (id: string) => (await (await desk("GET", `?id=${id}`)).json()).lead;
const list = async () => (await (await desk("GET")).json()).leads as { id: string; email: string; dm?: string; stage: string }[];
const patch = async (id: string, body: object) => (await desk("PATCH", "", { body: { id, ...body } })).json();

describe("parseDmItems", () => {
  it("keeps the usable items and counts the rest", () => {
    expect(parseDmItems("nope")).toEqual({ items: [], skipped: 0 });
    const { items, skipped } = parseDmItems(fixture);
    expect(items.map((i) => i.email)).toEqual(["ig:@mara.vellum", "ig:@oddly.north", "same@example.com", "ig:@threadbare.tess"]);
    expect(skipped).toBe(1);
    expect(items[0]).toMatchObject({ ig: "@mara.vellum", firstAt: "2026-12-02T00:00:00.000Z", lastFrom: "lead", stage: "Quoted" });
    expect(items[3].platform).toBe("threads");
  });

  it("makes the identity from the handle, and drops a bad handle when there is a real address", () => {
    const base = { thread: "t", firstAt: "2026-12-01" };
    const { items, skipped } = parseDmItems([
      { ...base, ig: "Ana.K", email: "ig:@somebody.else" },
      { ...base, ig: "bad handle", email: "Real@Example.com" },
      { ...base, ig: "bad handle", email: "ig:@bad handle" },
      { ig: "ana", firstAt: "2026-12-01" },
      { ...base, ig: "ana", firstAt: "someday" },
    ]);
    expect(items).toMatchObject([{ email: "ig:@ana.k", ig: "@ana.k", stage: "Inquiry" }, { email: "real@example.com" }]);
    expect(items[1]).not.toHaveProperty("ig");
    expect(skipped).toBe(3);
  });
});

describe("POST /api/leads/import/dm", () => {
  it("counts on a dry run, adds on a real one, and finds nothing the second time", async () => {
    expect(await post(fixture, true)).toEqual({ dry: true, items: 4, added: 4, updated: 0, same: 0, skipped: 1, gone: 0 });
    expect(await list()).toHaveLength(0);
    expect(await post(fixture)).toMatchObject({ dry: false, added: 4, updated: 0, same: 0, skipped: 1 });
    expect(await list()).toHaveLength(4);
    expect(await post(fixture)).toMatchObject({ added: 0, updated: 0, same: 4, skipped: 1 });
    expect(await list()).toHaveLength(4);
    expect((await desk("POST", "/import/dm", { body: { dry: false } })).status).toBe(400);
    expect((await desk("POST", "/import/dm", { body: { items: fixture }, key: null })).status).toBe(401);
  });

  it("marks the leads it made with dm, under the id of their handle, and keeps their words", async () => {
    await post(fixture);
    const leads = await list();
    const mara = leads.find((l) => l.email === "ig:@mara.vellum")!;
    expect(mara.id).toBe(await idOf("ig:@mara.vellum"));
    expect(mara).toMatchObject({ dm: "instagram", stage: "Quoted", unread: true, quote: 650, snippet: expect.stringContaining("lock the 18th") });
    expect(leads.find((l) => l.email === "ig:@threadbare.tess")).toMatchObject({ dm: "threads", unread: true });
    expect(leads.find((l) => l.email === "ig:@oddly.north")).toMatchObject({ dm: "instagram", unread: false });
    const one = await open(mara.id);
    expect(one).toMatchObject({ ig: "@mara.vellum", source: "Instagram", kind: "portrait" });
    expect(one.events.map((e: { kind: string; note: string }) => [e.kind, e.note])).toEqual([
      ["inquiry", "Moody portraits for a gallery opening · San Jose · hot · via @juliangigola"],
      ["wrote", "Asked to lock the date"],
    ]);
  });

  it("updates a website lead in place: new events, its own stage, no dm", async () => {
    await recordLead({ INBOX: kv as never, LEADS_KEY }, "same@example.com", {
      event: { at: "2026-12-01T10:00:00Z", kind: "inquiry", ref: "msg:1" },
      name: "Sam Example",
    });
    const id = await idOf("same@example.com");
    await patch(id, { stage: "Quoted" });
    expect(await post(fixture)).toMatchObject({ added: 3, updated: 1 });
    const leads = await list();
    expect(leads).toHaveLength(4);
    expect(leads.find((l) => l.id === id)).not.toHaveProperty("dm");
    const sam = await open(id);
    expect(sam).toMatchObject({ stage: "Quoted", ig: "@sam.example", unread: true, when: "2027-02-02T18:00:00.000Z" });
    expect(sam.events.flatMap((e: { ref?: string }) => e.ref ?? [])).toEqual([
      "msg:1",
      "dm:instagram:t-1003",
      "dm:instagram:t-1003:2026-12-16T00:00:00.000Z",
    ]);
    expect(await post(fixture)).toMatchObject({ added: 0, updated: 0, same: 4 });
  });

  it("keeps his stage and notes when a later message comes in", async () => {
    await post(fixture);
    const id = await idOf("ig:@mara.vellum");
    await patch(id, { stage: "Confirmed", notes: "Deposit paid by Zelle", seen: true });
    const later = { ...fixture[0], lastAt: "2026-12-18", stage: "Lost", snippet: "Running ten minutes late", changed: "Running late" };
    expect(await post([later])).toMatchObject({ added: 0, updated: 1, same: 0 });
    const mara = await open(id);
    expect(mara).toMatchObject({
      stage: "Confirmed",
      notes: "Deposit paid by Zelle",
      lastAt: "2026-12-18T00:00:00.000Z",
      snippet: "Running ten minutes late",
      unread: true,
      dm: "instagram",
    });
    // The two DM events, his stage move, and the new message.
    expect(mara.events).toHaveLength(4);
  });

  it("does not bring back a lead that was emptied from the trash", async () => {
    await post(fixture);
    const id = await idOf("ig:@oddly.north");
    await patch(id, { trash: true });
    expect(await (await desk("DELETE")).json()).toEqual({ ok: true, deleted: 1 });
    expect(await post(fixture)).toMatchObject({ added: 0, updated: 0, same: 3, gone: 1 });
    expect(await list()).toHaveLength(3);
  });

  it("updates a lead added by hand in place, and leaves it without dm", async () => {
    const made = await (await desk("POST", "", { body: { name: "Mara", ig: "mara.vellum", stage: "Replied", source: "Referral" } })).json();
    expect(made.id).toBe(await idOf("ig:@mara.vellum"));
    expect(await post(fixture)).toMatchObject({ added: 3, updated: 1 });
    const mara = await open(made.id);
    expect(mara).toMatchObject({ name: "Mara", stage: "Replied", source: "Referral", quote: 650 });
    expect(mara).not.toHaveProperty("dm");
    expect(mara.events.map((e: { kind: string }) => e.kind)).toEqual(["inquiry", "wrote", "added"]);
    expect((await list()).find((l) => l.id === made.id)).not.toHaveProperty("dm");
  });

  it("folds two items for one person in turn, on a dry run as on a real one", async () => {
    const twice = [fixture[1], { ...fixture[1], thread: "t-9", lastAt: "2026-11-30" }];
    expect(await post(twice, true)).toMatchObject({ added: 1, updated: 1, same: 0 });
    expect(await post(twice)).toMatchObject({ added: 1, updated: 1, same: 0 });
    expect((await open(await idOf("ig:@oddly.north"))).events).toHaveLength(4);
  });

  it("files an address found later on the lead already kept under their handle", async () => {
    await post([fixture[1]]);
    const later = { ...fixture[1], email: "oddly@example.com", lastAt: "2026-12-19" };
    expect(await post([later])).toMatchObject({ added: 0, updated: 1 });
    expect((await list()).filter((l) => l.email.includes("oddly"))).toHaveLength(1);
  });
});
