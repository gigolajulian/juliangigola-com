import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, POST } from "@/app/api/leads/own/route";
import { ratesForDrafts } from "@/lib/leads/own-store";
import { sealer } from "@/lib/seal";
import { FakeKV, LEADS_KEY, TEST_ACCESS } from "../fakes";

/* His own lists (lib/leads/own.ts) through the route. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

let kv: FakeKV;
const call = (method: "GET" | "POST" | "DELETE", { q = "", body, key = TEST_ACCESS as string | null }: { q?: string; body?: unknown; key?: string | null } = {}) =>
  ({ GET, POST, DELETE })[method](
    new Request(`https://juliangigola.com/api/leads/own${q}`, { method, headers: key ? { "cf-access-jwt-assertion": key } : {}, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
  );
const add = (kind: string, item: object) => call("POST", { body: { kind, item } });
const list = async (kinds: string) => ((await (await call("GET", { q: `?kinds=${kinds}` })).json()) as { items: Record<string, { id: string; text?: string }[]> }).items;

beforeEach(() => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS, LEADS_KEY };
});

describe("/api/leads/own", () => {
  it("is shut without the /admin sign-in", async () => {
    for (const m of ["GET", "POST", "DELETE"] as const) expect((await call(m, { key: null, q: "?kinds=todo", body: m === "GET" ? undefined : { kind: "todo" } })).status).toBeGreaterThanOrEqual(401);
    expect(kv.puts).toEqual([]);
  });

  it("keeps each item under its own key, sealed, and lists them by kind", async () => {
    await add("todo", { id: "a", text: "Send Noor the parking note" });
    await add("todo", { id: "b", text: "Buy cards" });
    await add("bag", { id: "a", text: "Strobe" });
    expect(kv.puts).toEqual(["own:todo:a", "own:todo:b", "own:bag:a"]);
    expect(JSON.stringify([...kv.data.values()])).not.toContain("parking");
    const got = await list("todo,bag");
    expect(got.todo.map((t) => t.text)).toEqual(["Send Noor the parking note", "Buy cards"]);
    expect(got.bag).toHaveLength(1);
  });

  it("changes one item, and takes one off", async () => {
    await add("todo", { id: "a", text: "One" });
    await add("todo", { id: "b", text: "Two" });
    await add("todo", { id: "a", text: "One, later" });
    await call("DELETE", { body: { kind: "todo", id: "b" } });
    expect((await list("todo")).todo.map((t) => t.text)).toEqual(["One, later"]);
  });

  it("puts only the fields that changed over what another device saved", async () => {
    await add("edit", { id: "maya", edited: 3 });
    await add("edit", { id: "maya", edited: 3, backedUp: true }); // the phone
    await call("POST", { body: { kind: "edit", item: { id: "maya", edited: 9 }, fields: ["edited"] } }); // the PC, from its older copy
    expect((await list("edit")).edit[0]).toMatchObject({ edited: 9, backedUp: true });
    await call("POST", { body: { kind: "edit", item: { id: "maya", edited: 9 }, fields: ["backedUp"] } });
    expect((await list("edit")).edit[0]).not.toHaveProperty("backedUp");
  });

  it("holds an item too long for the metadata, and leaves out one that will not open", async () => {
    await add("pitch", { id: "a", who: "界".repeat(100), what: "界".repeat(200) });
    expect(kv.data.get("own:pitch:a")!.metadata).toBeUndefined();
    const other = (await sealer(btoa("x".repeat(32))))!;
    await kv.put("own:pitch:b", await other.seal({ id: "b", who: "Lost" }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await list("pitch")).pitch.map((p) => p.id)).toEqual(["a"]);
  });

  it("refuses what it does not know", async () => {
    expect((await call("GET", { q: "?kinds=todo,lead" })).status).toBe(400);
    expect((await add("constructor", { id: "a" })).status).toBe(400);
    expect((await add("todo", { id: "a:b", text: "x" })).status).toBe(400);
    expect((await call("DELETE", { body: { kind: "todo", id: "../lead" } })).status).toBe(400);
    expect(kv.puts).toEqual([]);
  });

  it("turns a rate's switch off, and clears its deposit, by naming only those fields", async () => {
    await add("rate", { id: "a", name: "Half day", price: 1111, deposit: 200, reply: true });
    await call("POST", { body: { kind: "rate", item: { id: "a" }, fields: ["reply", "deposit"] } });
    const [got] = (await list("rate")).rate;
    expect(got).toMatchObject({ name: "Half day", price: 1111 });
    expect(got).not.toHaveProperty("reply");
    expect(got).not.toHaveProperty("deposit");
  });

  it("drafts with no rates when the list cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { ...kv, list: async () => Promise.reject(new Error("KV is down")) };
    expect(await ratesForDrafts(broken as never, (await sealer(LEADS_KEY))!)).toBeUndefined();
  });

  it("gives a reply draft only the private rates he let it quote, and stores none in the clear", async () => {
    await add("rate", { id: "a", name: "Half day", price: 1111, length: "4 hours", reply: true });
    await add("rate", { id: "b", name: "Full day", price: 2222 });
    expect(JSON.stringify([...kv.data.entries()])).not.toMatch(/1111|2222|Full day/);
    const s = (await sealer(LEADS_KEY))!;
    expect(await ratesForDrafts(kv as never, s)).toBe("Half day: $1,111, 4 hours.");
    await call("DELETE", { body: { kind: "rate", id: "a" } });
    expect(await ratesForDrafts(kv as never, s)).toBeUndefined();
  });
});
