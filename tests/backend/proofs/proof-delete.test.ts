import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";
import { sealer } from "@/lib/seal";
import type { Proof } from "@/lib/proofs/proof-model";
import { readProof, writeProof } from "@/lib/proofs/proof-store";

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
const { DELETE } = await import("@/app/api/proof/route");

const TOKEN = "AbCdEfGh12345678";
let kv: FakeKV;
let r2: { delete: ReturnType<typeof vi.fn> };
beforeEach(async () => {
  kv = new FakeKV();
  r2 = { delete: vi.fn(async () => {}) };
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY, PROOFS: r2 };
  const p = {
    token: TOKEN,
    name: "Test",
    frames: ["a", "b", "c"].map((id) => ({ id, file: `${id}.jpg`, w: 1, h: 1 })),
    selects: ["a", "c"],
    notes: { a: "keep", b: "x" },
  };
  await writeProof(kv as never, (await sealer(LEADS_KEY))!, p as unknown as Proof);
});
const del = async (query: string) =>
  (await DELETE(new Request(`https://juliangigola.com/api/proof${query}`, { method: "DELETE", headers: { "cf-access-jwt-assertion": KEY } })))!;

describe("DELETE /api/proof", () => {
  it("drops several frames in one write, and one frame the old way", async () => {
    expect((await del(`?token=${TOKEN}&ids=a,b`)).status).toBe(200);
    // The watermarked copies and link cards go with the originals.
    expect(r2.delete).toHaveBeenCalledWith(
      ["a", "b"].flatMap((id) => [
        `${TOKEN}/${id}.jpg`,
        `${TOKEN}/${id}.wm1.jpg`,
        `${TOKEN}/card-${id}.v1.jpg`,
        `${TOKEN}/${id}.t800.wm1.jpg`,
        `${TOKEN}/${id}.t800.jpg`,
      ]),
    );
    let p = (await readProof(kv as never, (await sealer(LEADS_KEY))!, TOKEN))!;
    expect(p.frames.map((f) => f.id)).toEqual(["c"]);
    expect(p.selects).toEqual(["c"]);
    expect(p.notes).toEqual({});
    expect((await del(`?token=${TOKEN}&id=c`)).status).toBe(200);
    p = (await readProof(kv as never, (await sealer(LEADS_KEY))!, TOKEN))!;
    expect(p.frames).toEqual([]);
  });
  it("keeps a gallery that holds unsent finals, but still drops its proof frames", async () => {
    const s = (await sealer(LEADS_KEY))!;
    const p = (await readProof(kv as never, s, TOKEN))!;
    await writeProof(kv as never, s, { ...p, finals: [{ id: "f1", file: "f1.jpg", w: 1, h: 1 }] } as unknown as Proof);
    expect((await del(`?token=${TOKEN}`)).status).toBe(409);
    expect(r2.delete).not.toHaveBeenCalled();
    expect((await readProof(kv as never, s, TOKEN))?.finals?.length).toBe(1);
    expect((await del(`?token=${TOKEN}&ids=a`)).status).toBe(200);
    // Once the finals are out of the gallery, the whole-gallery delete works again.
    expect((await del(`?token=${TOKEN}&ids=f1&final=1`)).status).toBe(200);
    expect((await del(`?token=${TOKEN}`)).status).toBe(200);
    expect(await readProof(kv as never, s, TOKEN)).toBeNull();
  });
  it("refuses a bad id in the list", async () => {
    expect((await del(`?token=${TOKEN}&ids=a,bad%20id`)).status).toBe(400);
    expect(r2.delete).not.toHaveBeenCalled();
  });
});
