import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdminSeo } from "@/components/admin/admin-seo";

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
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ visits: 7, google: { error: "not linked" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminSeo />);
    expect(await screen.findByText("Google: not linked")).toBeTruthy();
    expect((fetchMock.mock.calls as unknown[][])[0][0]).toBe("/api/seo?days=28");
    fireEvent.click(screen.getByRole("button", { name: "7d" }));
    await waitFor(() => expect((fetchMock.mock.calls as unknown[][]).some((c) => c[0] === "/api/seo?days=7")).toBe(true));
    expect(screen.getByRole("button", { name: "7d" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("opens the click map on phones and switches it to desktop", async () => {
    const map = { path: "/book", views: 4, clicks: 2, grid: [], targets: [], depth: [1, 0.5, 0, 0] };
    const data = { visits: 7, google: { error: "not linked" }, dates: [], pages: [], sources: [], tracked: [{ path: "/book", views: 4 }] };
    const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes("map=") ? map : data), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminSeo />);
    expect(await screen.findByTitle("/book at 390 by 844")).toBeTruthy();
    const asked = () => fetchMock.mock.calls.map((c) => c[0]);
    await waitFor(() => expect(asked()).toContain("/api/seo?map=%2Fbook&dev=phone"));
    fireEvent.click(screen.getByRole("button", { name: "Desktop" }));
    expect(screen.getByTitle("/book at 1440 by 900")).toBeTruthy();
    await waitFor(() => expect(asked()).toContain("/api/seo?map=%2Fbook&dev=desktop"));
  });
});
