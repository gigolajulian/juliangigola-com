import { describe, expect, it, vi } from "vitest";
import { isOpen, type Proof } from "../../../lib/proofs/proof-model";
import { DAY_MS } from "../../../lib/time-zone";

/* Archive hides a gallery and shuts its link; 60 days on, the daily job takes its files off R2 and keeps the record. 2026-12-04. */

const store = vi.hoisted(() => ({ byToken: {} as Record<string, Proof>, written: [] as Proof[] }));
vi.mock("../../../lib/proofs/proof-store", async (actual) => ({
  ...(await actual<typeof import("../../../lib/proofs/proof-store")>()),
  readProof: async (_kv: unknown, _s: unknown, t: string) => store.byToken[t] ?? null,
  writeProof: async (_kv: unknown, _s: unknown, p: Proof) => void store.written.push(p),
  forDesk: (p: Proof) => p,
}));
const { purgeArchived } = await import("../../../lib/proofs/archive");
const { galleryAction } = await import("../../../lib/proofs/desk-api");

const NOW = Date.parse("2026-12-04T17:00:00Z");
const ago = (days: number) => new Date(NOW - days * DAY_MS).toISOString();
const proof = (token: string, o: Partial<Proof> = {}): Proof =>
  ({
    token,
    name: token,
    included: 2,
    price: 15,
    days: 14,
    createdAt: ago(200),
    frames: [{ id: "a" }],
    selects: ["a"],
    notes: {},
    views: 0,
    ...o,
  }) as Proof;

/** R2 with a few files per gallery, under both prefixes, plus a look-alike that must survive. */
function bucket(tokens: string[]) {
  const keys = new Set(tokens.flatMap((t) => [`${t}/a.jpg`, `${t}/a.wm1.jpg`, `delivery/${t}/a.jpg`]));
  keys.add("aaaaaaaaaaaaaaab/a.jpg");
  return {
    keys,
    list: vi.fn(async ({ prefix }: { prefix: string }) => ({
      objects: [...keys].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
      truncated: false,
    })),
    delete: vi.fn(async (k: string | string[]) => [k].flat().forEach((x) => keys.delete(x))),
  };
}

const run = (proofs: Proof[], dry = false) => {
  store.byToken = Object.fromEntries(proofs.map((p) => [p.token, p]));
  store.written = [];
  const r2 = bucket(proofs.map((p) => p.token));
  return { r2, out: purgeArchived({ kv: {} as never, s: {} as never, r2: r2 as never }, proofs, { now: NOW, dry }) };
};

describe("purge", () => {
  it("takes a gallery archived 61 days ago off R2, keeps its record, and leaves its neighbours", async () => {
    const p = proof("aaaaaaaaaaaaaaaa", { archivedAt: ago(61) });
    const { r2, out } = run([p]);
    expect((await out).purged).toEqual([{ token: p.token, name: p.name, files: 3 }]);
    expect([...r2.keys]).toEqual(["aaaaaaaaaaaaaaab/a.jpg"]);
    expect(store.written[0]).toMatchObject({ purgedAt: new Date(NOW).toISOString(), frames: p.frames, selects: p.selects });
  });

  it("leaves 59 days, never archived, restored, and already purged alone", async () => {
    const { r2, out } = run([
      proof("bbbbbbbbbbbbbbbb", { archivedAt: ago(59) }),
      proof("cccccccccccccccc", { closesAt: ago(300) }),
      proof("dddddddddddddddd", { archivedAt: ago(61), purgedAt: ago(1) }),
    ]);
    expect((await out).purged).toEqual([]);
    expect(r2.delete).not.toHaveBeenCalled();
  });

  it("re-reads first: a Restore since the list wins", async () => {
    const listed = proof("eeeeeeeeeeeeeeee", { archivedAt: ago(70) });
    const r2 = bucket([listed.token]);
    store.byToken = { [listed.token]: { ...listed, archivedAt: undefined } };
    const out = await purgeArchived({ kv: {} as never, s: {} as never, r2: r2 as never }, [listed], { now: NOW });
    expect(out.purged).toEqual([]);
    expect(r2.delete).not.toHaveBeenCalled();
  });

  it("dry lists what would go and deletes and writes nothing", async () => {
    const { r2, out } = run([proof("ffffffffffffffff", { archivedAt: ago(90) })], true);
    expect((await out).purged).toHaveLength(1);
    expect(r2.delete).not.toHaveBeenCalled();
    expect(store.written).toEqual([]);
  });
});

describe("archive and restore", () => {
  const act = (p: Proof, action: string) => {
    store.byToken = { [p.token]: p };
    store.written = [];
    return galleryAction({} as never, { token: p.token, action }, new Request("https://x/api/proof/action"));
  };

  it("archive shuts the link now and a restore comes back closed", async () => {
    const p = proof("aaaaaaaaaaaaaaaa", { sentAt: ago(2), closesAt: new Date(NOW + 5 * DAY_MS).toISOString() });
    expect((await act(p, "archive")).status).toBe(200);
    const archived = store.written[0];
    expect(archived.archivedAt).toBeTruthy();
    expect(isOpen(archived)).toBe(false);
    expect((await act(archived, "restore")).status).toBe(200);
    expect(store.written[0].archivedAt).toBeUndefined();
    expect(isOpen(store.written[0])).toBe(false);
  });

  it("refuses mails and Extend while archived, and Restore once purged", async () => {
    const a = proof("aaaaaaaaaaaaaaaa", { archivedAt: ago(1), closesAt: ago(1) });
    for (const action of ["send", "deliver", "remind", "extend", "resend"]) expect((await act(a, action)).status).toBe(409);
    expect((await act({ ...a, purgedAt: ago(0) }, "restore")).status).toBe(409);
  });
});
