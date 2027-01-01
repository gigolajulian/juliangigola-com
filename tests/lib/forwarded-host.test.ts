import { describe, expect, it } from "vitest";
import { dropForwardedHost } from "@/lib/edge/forwarded-host";

/* A visitor can't pick the hostname the routes see: OpenNext would copy X-Forwarded-Host over Host. */
describe("dropForwardedHost", () => {
  it("drops the visitor's X-Forwarded-Host and keeps the rest", async () => {
    const r = dropForwardedHost(new Request("https://juliangigola.com/api/book", { method: "POST", body: "{}", headers: { "x-forwarded-host": "x.example", "content-type": "application/json" } }));
    expect([r.headers.get("x-forwarded-host"), r.headers.get("content-type"), r.url, await r.text()]).toEqual([null, "application/json", "https://juliangigola.com/api/book", "{}"]);
  });
  it("passes a request without it through as it is", () => {
    const r = new Request("https://juliangigola.com/");
    expect(dropForwardedHost(r)).toBe(r);
  });
});
