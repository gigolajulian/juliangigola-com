import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH, POST } from "@/app/api/proof/[token]/route";
import { sealer } from "@/lib/seal";
import { proofKey, type Proof } from "@/lib/proofs/proof-model";
import { readProof, writeProof } from "@/lib/proofs/proof-store";
import { FakeKV, LEADS_KEY } from "../fakes";

/* MAC audit of 8853ae1, must-fix 1: a gallery visitor never writes the gallery record. Visits, autosaved picks and
   looks go to the visitors' own key (`readViews`), so a visitor's stale copy can never put back an old Offline, password
   or link, or wipe a paid submission. The desk still reads everything as before. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const TOKEN = "TestGalleryToken";
let kv: FakeKV;
const seal = async () => (await sealer(LEADS_KEY))!;
const gallery: Proof = {
  token: TOKEN,
  name: "Ana portraits",
  included: 2,
  price: 15,
  days: 14,
  createdAt: "2026-11-01T00:00:00Z",
  sentAt: "2026-11-01T00:00:00Z",
  frames: [
    { id: "a", file: "a.jpg", w: 1, h: 1 },
    { id: "b", file: "b.jpg", w: 1, h: 1 },
  ],
  selects: [],
  notes: {},
  views: 0,
};
beforeEach(() => {
  kv = new FakeKV();
  ctx.env = {
    INBOX: kv,
    LEADS_KEY,
    PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: true }) },
    DOWNLOAD_LIMIT: { limit: async () => ({ success: true }) },
    EMAIL: { send: async () => {} },
  };
});
const params = { params: Promise.resolve({ token: TOKEN }) };
const req = (method: string, body: unknown) =>
  new Request("https://juliangigola.com/api/proof/x", { method, body: JSON.stringify(body) });

describe("gallery visitors", () => {
  it("leave the gallery record untouched on an open, a look and an autosave, and the desk still sees them", async () => {
    await writeProof(kv as never, await seal(), gallery);
    const before = kv.data.get(proofKey(TOKEN));
    expect((await POST(req("POST", { action: "track", email: "ana@gmail.com", kind: "open", looks: { a: 1200 } }), params)).status).toBe(200);
    expect((await PATCH(req("PATCH", { email: "ana@gmail.com", selects: ["a"] }), params)).status).toBe(200);
    // Not one byte of Julian's record moved.
    expect(kv.data.get(proofKey(TOKEN))).toBe(before);
    const seen = (await readProof(kv as never, await seal(), TOKEN))!;
    expect(Object.keys(seen.viewers ?? {})).toHaveLength(1);
    expect(seen.selects).toEqual(["a"]);
    expect(seen.firstSelectAt).toBeTruthy();
  });

  it("keep their visits when the desk writes the gallery from a copy read before them", async () => {
    await writeProof(kv as never, await seal(), gallery);
    const desk = (await readProof(kv as never, await seal(), TOKEN))!;
    await POST(req("POST", { action: "track", email: "ana@gmail.com", kind: "open" }), params);
    // Julian takes it offline from the copy he read before the visit.
    await writeProof(kv as never, await seal(), { ...desk, offline: true });
    const after = (await readProof(kv as never, await seal(), TOKEN))!;
    expect(after.offline).toBe(true);
    expect(Object.keys(after.viewers ?? {})).toHaveLength(1);
  });
});
