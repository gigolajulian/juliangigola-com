import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/proof/[token]/unlock/route";
import { sealer } from "@/lib/seal";
import type { Proof } from "@/lib/proofs/proof-model";
import { hashPass, writeProof } from "@/lib/proofs/proof-store";
import { FakeKV, LEADS_KEY } from "../fakes";

/* A gallery's password gate with Bot check on (lib/proofs/gallery-api.ts `unlock`): an address's first two wrong
   passwords are answered as today; from the third try a Turnstile token that passes is needed. Off: no change. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

const TOKEN = "AbCdEfGh12345678";
let kv: FakeKV;
const verdicts: boolean[] = [];

const gallery = async (botCheck: boolean) => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, LEADS_KEY, PUBLIC_WRITE_LIMIT: { limit: async () => ({ success: true }) } };
  const p = {
    token: TOKEN,
    name: "Test",
    included: 2,
    price: 15,
    days: 14,
    createdAt: new Date().toISOString(),
    frames: [{ id: "a", file: "a.jpg", w: 1, h: 1 }],
    selects: [],
    notes: {},
    views: 0,
    pass: await hashPass("right"),
    ...(botCheck ? { botCheck: true } : {}),
  };
  await writeProof(kv as never, (await sealer(LEADS_KEY))!, p as Proof);
};

const tryPass = async (password: string, turnstile?: string) =>
  POST(
    new Request("https://juliangigola.com/api/proof/x/unlock", {
      method: "POST",
      headers: { "cf-connecting-ip": "1.2.3.4" },
      body: JSON.stringify({ password, ...(turnstile ? { turnstile } : {}) }),
    }),
    { params: Promise.resolve({ token: TOKEN }) },
  );

beforeEach(() => {
  verdicts.length = 0;
  // siteverify: passes a token named "good", refuses any other
  vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
    const ok = new URLSearchParams(String(init.body)).get("response") === "good";
    verdicts.push(ok);
    return new Response(JSON.stringify({ success: ok }));
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("unlock with Bot check", () => {
  it("asks for the check from an address's third try, and lets a passing token through", async () => {
    await gallery(true);
    expect((await tryPass("wrong")).status).toBe(403);
    expect((await tryPass("wrong")).status).toBe(403);
    const third = await tryPass("right");
    expect(third.status).toBe(403);
    expect(await third.json()).toMatchObject({ code: "check" });
    expect((await tryPass("right", "bad")).status).toBe(403);
    expect((await tryPass("right", "good")).status).toBe(200);
    expect(verdicts).toEqual([false, true]);
  });

  it("is today's gate with Bot check off", async () => {
    await gallery(false);
    for (let i = 0; i < 3; i++) expect((await tryPass("wrong")).status).toBe(403);
    expect((await tryPass("right")).status).toBe(200);
    expect(verdicts).toEqual([]);
  });
});
