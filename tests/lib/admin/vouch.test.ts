import { describe, expect, it, vi } from "vitest";
import { fromWorker, refuseAdmin, refuseWorker } from "@/lib/admin/vouch";
import { AdminError, isLocked, loadErrorText, LOCKED } from "@/lib/admin/admin-call";
import type { AccessEnv } from "@/lib/admin/access";

/* The gates in lib/admin/vouch.ts: the booking Worker's WORKER_KEY bearer, and the admin gate, which is the
   Cloudflare Access sign-in only (tested for real in access.test.ts; here TEST_ACCESS stands in for it, see
   tests/backend/setup.ts). */

const req = (headers: Record<string, string>) => new Request("https://x.test/api", { headers });
const ENV = { TEST_ACCESS: "signed-in" } as AccessEnv;

describe("fromWorker", () => {
  it("matches only the booking secret as the bearer", async () => {
    expect(await fromWorker(req({ authorization: "Bearer s3cret" }), "s3cret")).toBe(true);
    expect(await fromWorker(req({ authorization: "Bearer nope" }), "s3cret")).toBe(false);
    expect(await fromWorker(req({}), "s3cret")).toBe(false);
    expect(await fromWorker(req({ authorization: "Bearer s3cret" }), undefined)).toBe(false);
  });

  it("refuseWorker lets the booking secret in and answers anything else with the plain 401", async () => {
    expect(await refuseWorker(req({ authorization: "Bearer s3cret" }), "s3cret")).toBeNull();
    const no = (await refuseWorker(req({ authorization: "Bearer nope" }), "s3cret"))!;
    expect([no.status, await no.json()]).toEqual([401, { error: "Not authorized." }]);
  });
});

describe("refuseAdmin and the desks' lock", () => {
  it("lets the Access sign-in in, and refuses the old admin key, a GitHub token and nothing, without asking GitHub", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await refuseAdmin(req({ "cf-access-jwt-assertion": "signed-in" }), ENV)).toBeNull();
    const offers: Record<string, string>[] = [{ "x-admin-key": "signed-in" }, { authorization: `Bearer ghp_${"t".repeat(36)}` }, {}];
    for (const h of offers) {
      const no = (await refuseAdmin(req(h), ENV))!;
      expect([no.status, (await no.json()).error]).toEqual([401, "Not authorized."]);
    }
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("logs every refusal and every write let in, with method and path, never what was offered", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const at = (method: string, headers: Record<string, string>) =>
      new Request("https://juliangigola.com/api/leads/x", { method, headers });
    await refuseAdmin(at("GET", { "cf-access-jwt-assertion": "signed-in" }), ENV);
    expect(info).not.toHaveBeenCalled();
    await refuseAdmin(at("PATCH", { "cf-access-jwt-assertion": "signed-in" }), ENV);
    expect(info).toHaveBeenLastCalledWith("admin write", "PATCH /api/leads/x");
    await refuseAdmin(at("POST", { "x-admin-key": "wrong-guess" }), ENV);
    expect(warn).toHaveBeenLastCalledWith("admin refused", "POST /api/leads/x");
    const logged = JSON.stringify([...warn.mock.calls, ...info.mock.calls]);
    expect(logged).not.toContain("signed-in");
    expect(logged).not.toContain("wrong-guess");
    warn.mockRestore();
    info.mockRestore();
  });

  it("any 401 shows sign-in on a desk, whichever message the route gave", () => {
    expect(isLocked(new AdminError("Not authorized.", 401))).toBe(true);
    expect(loadErrorText(new AdminError("Not authorized.", 401))).toBe(LOCKED);
    expect(isLocked(new AdminError("Gone.", 404))).toBe(false);
    expect(loadErrorText(new AdminError("Gone.", 404))).toBe("Gone.");
  });
});
