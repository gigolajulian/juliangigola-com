import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdminSeo } from "@/components/admin/admin-seo";
import { TOKEN_STORE } from "@/lib/admin/admin-github";

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("AdminSeo", () => {
  // Nothing kept may still be an Access sign-in, so it asks; the 401 is what signs it out.
  it("says so when signed out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Not authorized." }), { status: 401 })),
    );
    render(<AdminSeo />);
    expect(screen.getByRole("heading", { name: /SEO/ })).toBeTruthy();
    expect(await screen.findByText("Not authorized.")).toBeTruthy();
  });

  it("pulls the range and switches it", async () => {
    window.localStorage.setItem(TOKEN_STORE, "tok");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ visits: 7, google: { error: "not linked" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminSeo />);
    expect(await screen.findByText("Google: not linked")).toBeTruthy();
    expect((fetchMock.mock.calls as unknown[][])[0][0]).toBe("/api/seo?days=28");
    fireEvent.click(screen.getByRole("button", { name: "7d" }));
    await waitFor(() => expect((fetchMock.mock.calls as unknown[][]).some((c) => c[0] === "/api/seo?days=7")).toBe(true));
    expect(screen.getByRole("button", { name: "7d" }).getAttribute("aria-pressed")).toBe("true");
  });
});
