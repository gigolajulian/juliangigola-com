import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { AdminTraffic } from "@/components/admin/admin-traffic";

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

  const pull = (funnel?: object) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ visits: 7, funnel }), { status: 200 })));
  const row = (label: string) => screen.getByText(label).closest("li")!.textContent;

  it("lists the funnel steps in order, each with its share of the step before", async () => {
    pull({ book: 40, time: 20, pay: 8, paid: 4, contact: 6, sent: 3 });
    render(<AdminTraffic />);
    expect(await screen.findByRole("heading", { name: /Booking funnel/ })).toBeTruthy();
    const steps = ["Book started", "Time picked", "Deposit step", "Paid", "Contact started", "Contact sent"];
    const items = steps.map((s) => screen.getByText(s).closest("li")!);
    expect(items.map((li) => li.textContent)).toEqual(["Book started40", "Time picked20 · 50%", "Deposit step8 · 40%", "Paid4 · 50%", "Contact started6", "Contact sent3 · 50%"]);
    for (let i = 1; i < 4; i++) expect(items[i - 1].compareDocumentPosition(items[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows zeros, not an error, for an empty range", async () => {
    pull({ book: 0, time: 0, pay: 0, paid: 0, contact: 0, sent: 0 });
    render(<AdminTraffic />);
    await screen.findByRole("heading", { name: /Booking funnel/ });
    expect(row("Book started")).toBe("Book started0");
    expect(row("Time picked")).toBe("Time picked0 · –");
    expect(row("Contact sent")).toBe("Contact sent0 · –");
  });

  it("shows zeros when the route sent no funnel, and its words when the query failed", async () => {
    pull();
    const first = render(<AdminTraffic />);
    await screen.findByRole("heading", { name: /Booking funnel/ });
    expect(row("Paid")).toBe("Paid0 · –");
    first.unmount();
    pull({ error: "quota exceeded" });
    render(<AdminTraffic />);
    expect(await screen.findByText("quota exceeded")).toBeTruthy();
  });
});
