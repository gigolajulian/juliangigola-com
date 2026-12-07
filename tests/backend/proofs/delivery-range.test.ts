import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";
import { sealer } from "@/lib/seal";
import { deliveryDownload } from "@/lib/proofs/delivery-serve";
import type { Proof } from "@/lib/proofs/proof-model";
import { writeProof } from "@/lib/proofs/proof-store";

/* Resumable downloads (QA 2026-11-30): a dropped zip or Save picks up with `Range`, byte for byte the same file,
   and a resume is never counted against the download limit. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const ID = "11192026-k7m2q9xd";
const enc = new TextEncoder();
const files: Record<string, Uint8Array<ArrayBuffer>> = {
  a: enc.encode("a".repeat(37)),
  b: enc.encode("0123456789".repeat(9)),
  c: enc.encode("cc"),
};
let env: Record<string, unknown>;
let counted: string[];
const limiter = () => ({
  limit: async ({ key }: { key: string }) => {
    counted.push(key);
    return { success: true };
  },
});

beforeEach(async () => {
  // Node has no Workers FixedLengthStream: a plain stream carries the same bytes.
  vi.stubGlobal(
    "FixedLengthStream",
    class {
      constructor() {
        return new TransformStream();
      }
    },
  );
  counted = [];
  const kv = new FakeKV();
  env = {
    INBOX: kv,
    TEST_ACCESS: KEY,
    LEADS_KEY,
    // In-memory R2: `range` slices the body, `size` stays the whole object's, as R2 does.
    PROOFS: {
      get: async (k: string, o?: { range?: { offset: number; length: number } }) => {
        const b = files[k.split("/").pop()!.replace(".jpg", "")];
        if (!b) return null;
        const part = o?.range ? b.subarray(o.range.offset, o.range.offset + o.range.length) : b;
        return { body: new Response(part).body, size: b.length, httpEtag: `"e-${k}"` };
      },
    },
    DOWNLOAD_LIMIT: limiter(),
    DOWNLOAD_LIMIT_GALLERY: limiter(),
  };
  const finals = Object.entries(files).map(([id, b]) => ({ id, file: `${id.toUpperCase()}.jpg`, w: 1, h: 1, bytes: b.length, crc: 0 }));
  await writeProof(kv as never, (await sealer(LEADS_KEY))!, {
    token: ID,
    name: "Paradox",
    frames: [],
    selects: [],
    notes: {},
    finals,
    createdAt: "2026-11-19T20:00:00.000Z",
  } as unknown as Proof);
});

const get = async (path: string, headers: Record<string, string> = {}) =>
  (await deliveryDownload(new Request(`https://x/delivery/${ID}/${path}`, { headers }), env as never))!;
const bytesOf = async (r: Response) => new Uint8Array(await r.arrayBuffer());

describe("a resumable zip", () => {
  it("rebuilds from Range slices byte for byte, across headers and file bodies", async () => {
    const full = await get("zip");
    expect(full.status).toBe(200);
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    const etag = full.headers.get("etag")!;
    const whole = await bytesOf(full);
    expect(whole.length).toBe(Number(full.headers.get("content-length")));

    // Cuts that land inside a local header, inside a file, on a boundary, and in the central directory.
    const cuts = [0, 7, 40, 61, 100, 150, whole.length - 20, whole.length];
    const pieces: Uint8Array[] = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const [a, b] = [cuts[i], cuts[i + 1] - 1];
      const r = await get("zip", { range: `bytes=${a}-${b}`, "if-range": etag });
      expect(r.status).toBe(206);
      expect(r.headers.get("content-range")).toBe(`bytes ${a}-${b}/${whole.length}`);
      expect(r.headers.get("content-length")).toBe(String(b - a + 1));
      pieces.push(await bytesOf(r));
    }
    expect(Buffer.concat(pieces).equals(Buffer.from(whole))).toBe(true);

    const open = await get("zip", { range: "bytes=120-" });
    expect(Buffer.from(await bytesOf(open)).equals(Buffer.from(whole.subarray(120)))).toBe(true);
    const tail = await get("zip", { range: "bytes=-10" });
    expect(Buffer.from(await bytesOf(tail)).equals(Buffer.from(whole.subarray(-10)))).toBe(true);
  });

  it("is 416 past the end, whole on a stale If-Range or a range list", async () => {
    const total = Number((await get("zip")).headers.get("content-length"));
    const past = await get("zip", { range: `bytes=${total}-` });
    expect(past.status).toBe(416);
    expect(past.headers.get("content-range")).toBe(`bytes */${total}`);
    expect((await get("zip", { range: "bytes=5-9", "if-range": '"old"' })).status).toBe(200);
    expect((await get("zip", { range: "bytes=0-1,5-9" })).status).toBe(200);
  });

  it("counts a start, never a resume", async () => {
    await get("zip");
    await get("zip", { range: "bytes=0-" });
    expect(counted).toEqual(["unknown", `dl:t:${ID}`, "unknown", `dl:t:${ID}`]);
    counted = [];
    await get("zip", { range: "bytes=50-" });
    await get("dl/b", { range: "bytes=10-19" });
    expect(counted).toEqual([]);
  });
});

describe("a resumable Save", () => {
  it("answers a range of the full-size final with 206 and its etag", async () => {
    const r = await get("dl/b", { range: "bytes=10-19" });
    expect(r.status).toBe(206);
    expect(r.headers.get("content-range")).toBe(`bytes 10-19/${files.b.length}`);
    expect(r.headers.get("etag")).toBeTruthy();
    expect(await r.text()).toBe("0123456789");
    const whole = await get("dl/b");
    expect(whole.status).toBe(200);
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect(await whole.text()).toBe("0123456789".repeat(9));
  });
});
