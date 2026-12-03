import { afterEach, describe, expect, it, vi } from "vitest";
import { isLiveHost, refused, secretFor, stops, verifyTurnstile } from "@/lib/turnstile";

const answer = (body: unknown, ok = true) => vi.fn(async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 }));

describe("verifyTurnstile", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks nothing when no token was sent, so forms without the flag are unchanged", async () => {
    const f = answer({ success: true });
    vi.stubGlobal("fetch", f);
    expect(await verifyTurnstile(undefined)).toBe("none");
    expect(await verifyTurnstile("")).toBe("none");
    expect(f).not.toHaveBeenCalled();
  });

  it("passes what Cloudflare passes and refuses what it refuses", async () => {
    vi.stubGlobal("fetch", answer({ success: true }));
    expect(await verifyTurnstile("t", "1.2.3.4")).toBe("ok");
    vi.stubGlobal("fetch", answer({ success: false, "error-codes": ["timeout-or-duplicate"] }));
    expect(await verifyTurnstile("t")).toBe("bad");
  });

  it("sends the secret, the token and the address as a form", async () => {
    const f = answer({ success: true });
    vi.stubGlobal("fetch", f);
    await verifyTurnstile("tok", "1.2.3.4", "sec");
    const body = (f.mock.calls[0] as unknown as [string, RequestInit])[1].body as URLSearchParams;
    expect(Object.fromEntries(body)).toEqual({ secret: "sec", response: "tok", remoteip: "1.2.3.4" });
  });

  it("lets a form through when siteverify is down, and refuses junk without asking", async () => {
    vi.stubGlobal("fetch", answer({}, false));
    expect(await verifyTurnstile("t")).toBe("down");
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    expect(await verifyTurnstile("t")).toBe("down");
    expect(refused("down")).toBe(false);
    expect(await verifyTurnstile(42)).toBe("bad");
    expect(await verifyTurnstile("x".repeat(2049))).toBe("bad");
  });
});

describe("stops", () => {
  it("stops a missing token on the live site only, a refused one anywhere, and never an outage", () => {
    expect(stops("none", "real")).toBe(true);
    expect(stops("none", undefined)).toBe(false);
    expect(stops("bad", undefined)).toBe(true);
    expect(stops("down", "real")).toBe(false);
    expect(stops("ok", "real")).toBe(false);
  });
});

describe("secretFor", () => {
  it("uses the real secret on the live site only, picked by host, and the test secret everywhere else", () => {
    const env = { TURNSTILE_SECRET: "real" };
    expect(secretFor(env, "juliangigola.com")).toBe("real");
    expect(secretFor(env, "www.juliangigola.com")).toBe("real");
    for (const h of ["localhost:3000", "x.jg-website-new.workers.dev", "juliangigola.com.evil.test", null])
      expect(secretFor(env, h)).toBeUndefined();
    expect(isLiveHost("juliangigola.com:443")).toBe(true);
  });
});
