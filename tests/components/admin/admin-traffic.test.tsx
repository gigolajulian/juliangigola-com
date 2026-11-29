import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { AdminTraffic } from "@/components/admin/admin-traffic";
import { TOKEN_STORE } from "@/lib/admin/admin-github";

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("AdminTraffic", () => {
  // Nothing kept may still be an Access sign-in, so it asks; the 401 is what signs it out.
  it("says so when signed out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Not authorized." }), { status: 401 })),
    );
    render(<AdminTraffic />);
    expect(screen.getByRole("heading", { name: /Traffic/ })).toBeTruthy();
    expect(await screen.findByText("Not authorized.")).toBeTruthy();
  });

  it("shows the visit counts from /api/traffic", async () => {
    window.localStorage.setItem(TOKEN_STORE, "tok");
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ visits: 42, sources: [{ key: "google", n: 10 }], devices: [{ key: "mobile", n: 21 }] }), {
          status: 200,
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminTraffic />);
    expect(await screen.findByText("42")).toBeTruthy();
    expect(screen.getByText("50%")).toBeTruthy();
    expect((fetchMock.mock.calls as unknown[][])[0][0]).toBe("/api/traffic");
    expect(screen.getByRole("link", { name: "Search Console" }).getAttribute("target")).toBe("_blank");
  });
});
