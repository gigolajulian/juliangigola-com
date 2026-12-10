import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";
import { sealer } from "@/lib/seal";
import {
  addExample,
  addMail,
  canSpend,
  forgetPerson,
  listMail,
  nearest,
  NEURON_CAP,
  setState,
  spend,
  spent,
  sweep,
  YEAR_MS,
  type MailDb,
} from "@/lib/leads/reply/store";
import { LEADS_KEY } from "../fakes";

type Row = Record<string, unknown>;
type Sqlite = {
  exec(sql: string): void;
  prepare(sql: string): { run(...v: unknown[]): unknown; all(...v: unknown[]): Row[]; get(...v: unknown[]): Row | undefined };
};
// node:sqlite (Node 22.5+) is not in this repo's @types/node yet.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => Sqlite };

/** D1's shape over node:sqlite, with the real migration applied. */
function d1(): MailDb & { raw: Sqlite } {
  const raw = new DatabaseSync(":memory:");
  raw.exec(readFileSync("migrations/jg-mail/0001_reply_desk.sql", "utf8"));
  return {
    raw,
    prepare: (sql) => ({
      bind: (...v) => {
        const st = raw.prepare(sql);
                return {
          run: async () => st.run(...v),
          all: async <T>() => ({ results: st.all(...v) as T[] }),
          first: async <T>() => (st.get(...v) as T | undefined) ?? null,
        };
      },
    }),
  };
}

let db: ReturnType<typeof d1>;
const s = () => sealer(LEADS_KEY)!;
beforeEach(() => {
  db = d1();
});

describe("the reply desk's store", () => {
  it("keeps every word sealed: no address, subject or text in any row", async () => {
    await addMail(db, await s(), { id: "m1", thread: "t1", person: "p1", category: "wedding", state: "new", received: 1 }, {
      from: "sofia@example.com",
      subject: "Wedding in Napa",
      text: "We are getting married September 25",
    });
    await addExample(db, await s(), { id: "e1", person: "p1", source: "hello", category: "wedding", at: 1 }, { incoming: "Napa wedding?", reply: "Congratulations" }, [1, 0]);
    const dump = JSON.stringify([db.raw.prepare("SELECT * FROM mail").all(), db.raw.prepare("SELECT * FROM examples").all()]);
    expect(dump).not.toMatch(/sofia|example\.com|Napa|married|Congratulations/i);
    const [m] = await listMail(db, await s());
    expect(m.body.subject).toBe("Wedding in Napa");
  });

  it("stores a repeat once, lists newest first, and hides not-a-lead unless asked", async () => {
    const body = { from: "a@b.com", subject: "s", text: "t" };
    const base = { thread: null, person: "p", category: "other" as const, state: "new" as const };
    await addMail(db, await s(), { ...base, id: "old", received: 1 }, body);
    await addMail(db, await s(), { ...base, id: "new", received: 2 }, body);
    await addMail(db, await s(), { ...base, id: "new", received: 3 }, body);
    expect((await listMail(db, await s())).map((m) => m.id)).toEqual(["new", "old"]);
    await setState(db, "old", "not_lead");
    expect((await listMail(db, await s())).map((m) => m.id)).toEqual(["new"]);
    expect((await listMail(db, await s(), { notLead: true })).map((m) => m.id)).toEqual(["old"]);
  });

  it("deletes a client everywhere, and clears mail past a year", async () => {
    const body = { from: "a@b.com", subject: "s", text: "t" };
    const now = 10 * YEAR_MS;
    await addMail(db, await s(), { id: "a", thread: null, person: "gone", category: "other", state: "new", received: now }, body);
    await addMail(db, await s(), { id: "b", thread: null, person: "kept", category: "other", state: "new", received: now - YEAR_MS - 1 }, body);
    await addMail(db, await s(), { id: "c", thread: null, person: "kept", category: "other", state: "new", received: now - 5 }, body);
    await addExample(db, await s(), { id: "e", person: "gone", source: "hello", category: "other", at: now }, { incoming: "x", reply: "y" }, [1]);
    await forgetPerson(db, "gone");
    await sweep(db, now);
    expect(db.raw.prepare("SELECT id FROM mail").all().map((r) => r.id)).toEqual(["c"]);
    expect(db.raw.prepare("SELECT id FROM examples").all()).toEqual([]);
  });

  it("finds the closest examples in the category, weighting hello@ over iCloud", async () => {
    const now = Date.UTC(2026, 11, 9);
    const add = (id: string, source: "hello" | "icloud", category: "wedding" | "portrait", vec: number[]) =>
      s().then((x) => addExample(db, x, { id, person: null, source, category, at: now }, { incoming: id, reply: `reply ${id}` }, vec));
    await add("same-hello", "hello", "wedding", [1, 0.1]);
    await add("same-icloud", "icloud", "wedding", [1, 0]);
    await add("far", "hello", "wedding", [0, 1]);
    await add("other-cat", "hello", "portrait", [1, 0]);
    const got = await nearest(db, await s(), "wedding", [1, 0], 3, now);
    expect(got.map((g) => g.id)).toEqual(["same-hello", "same-icloud", "far"]);
    expect(got[0].reply).toBe("reply same-hello");
    // Too few in the category: the rest of the examples fill in.
    expect((await nearest(db, await s(), "brand", [1, 0], 2, now)).length).toBe(2);
  });

  it("caps Workers AI at 9,000 neurons a UTC day", async () => {
    const t = Date.UTC(2026, 11, 9, 23);
    await spend(db, 8900, t);
    await spend(db, 50.2, t);
    expect(await spent(db, t)).toBe(8951);
    expect(await canSpend(db, 49, t)).toBe(true);
    expect(await canSpend(db, 93, t)).toBe(false);
    expect(await canSpend(db, 93, t + 3600e3)).toBe(true);
    expect(NEURON_CAP).toBe(9000);
  });
});
