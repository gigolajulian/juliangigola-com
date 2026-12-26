import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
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
  // The by-source table's column heads reuse the step names, so a row is the list item with that label.
  const li = (label: string) => screen.getAllByText(label).map((el) => el.closest("li")).find(Boolean)!;
  const row = (label: string) => li(label).textContent;

  it("lists the funnel steps in order, each with its share of the step before", async () => {
    pull({ book: 40, time: 20, pay: 8, paid: 4, contact: 6, sent: 3 });
    render(<AdminTraffic />);
    expect(await screen.findByRole("heading", { name: /Booking funnel/ })).toBeTruthy();
    const steps = ["Saw open times", "Time picked", "Deposit step", "Paid", "Contact started", "Contact sent"];
    const items = steps.map((s) => li(s));
    expect(items.map((li) => li.textContent)).toEqual(["Saw open times40", "Time picked20 · 50%", "Deposit step8 · 40%", "Paid4 · 50%", "Contact started6", "Contact sent3 · 50%"]);
    for (let i = 1; i < 4; i++) expect(items[i - 1].compareDocumentPosition(items[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows zeros, not an error, for an empty range", async () => {
    pull({ book: 0, time: 0, pay: 0, paid: 0, contact: 0, sent: 0 });
    render(<AdminTraffic />);
    await screen.findByRole("heading", { name: /Booking funnel/ });
    expect(row("Saw open times")).toBe("Saw open times0");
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

  it("lists visits and the booking steps by source for 7 and 28 days, with the date it began", async () => {
    const zero = { visits: 0, book: 0, time: 0, pay: 0, paid: 0 };
    const mk = (ig: object) => ({ ig: { ...zero, ...ig }, site: zero, google: zero, direct: zero, other: zero });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              visits: 7,
              bySource: { since: "2026-12-15 20:01:02", d7: mk({ visits: 30, book: 10, pay: 2, paid: 1 }), d28: mk({ visits: 90, book: 25, time: 12, pay: 6, paid: 3 }) },
            }),
            { status: 200 },
          ),
      ),
    );
    render(<AdminTraffic />);
    expect(await screen.findByRole("heading", { name: /By source/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /since Dec 15/ })).toBeTruthy();
    const ig = screen.getAllByText("Instagram").map((el) => el.closest("li")!.textContent);
    expect(ig).toEqual(["Instagram3010021", "Instagram90251263"]);
    expect(screen.getAllByText("My site")).toHaveLength(2);
  });

  it("shows zeros by source with no data, and the route's words when its query failed", async () => {
    pull();
    const first = render(<AdminTraffic />);
    await screen.findByRole("heading", { name: /By source/ });
    expect(screen.getAllByText("Instagram")[0].closest("li")!.textContent).toBe("Instagram00000");
    first.unmount();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ visits: 7, bySource: { error: "sql down" } }), { status: 200 })));
    render(<AdminTraffic />);
    expect(await screen.findByText("sql down")).toBeTruthy();
  });

  const taps = (igTaps: object | undefined, bySource?: object) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ visits: 7, igTaps, bySource }), { status: 200 })));
  const mkDays = (n: (i: number) => number | null) => Array.from({ length: 28 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, "0")}`, taps: n(i) }));
  const zero = { visits: 0, book: 0, time: 0, pay: 0, paid: 0 };
  const bySource = (visits: number) => ({ since: null, d7: { ig: { ...zero, visits }, site: zero, google: zero, direct: zero, other: zero }, d28: { ig: zero, site: zero, google: zero, direct: zero, other: zero } });

  it("shows the Instagram link taps for 7 and 28 days, a bar a day, and the Instagram visits beside them", async () => {
    taps({ status: "ok", days: mkDays((i) => (i < 20 ? null : i)), total7: 150, total28: 310, updatedAt: "x" }, bySource(30));
    render(<AdminTraffic />);
    const head = await screen.findByRole("heading", { name: /Instagram link taps/ });
    const card = within(head.parentElement!);
    expect(card.getByText("Last 7 days").nextSibling?.textContent).toBe("150");
    expect(card.getByText("Last 28 days").nextSibling?.textContent).toBe("310");
    expect(card.getByText("Same 7 days: 150 taps on the link, 30 visits from Instagram.")).toBeTruthy();
    const chart = card.getByRole("img");
    expect(chart.getAttribute("aria-label")).toMatch(/^Link taps per day, last 28 days: .*12-01 none yet.*12-28 27$/);
    expect(chart.children).toHaveLength(28);
    // A day not asked yet is an empty bar of its own colour, a zero is a real one.
    expect(chart.children[0].className).toContain("bg-border");
    expect(chart.children[27].className).toContain("bg-foreground");
  });

  it("drops the comparison when the by-source numbers failed, and shows a zero as zero", async () => {
    taps({ status: "ok", days: mkDays(() => 0), total7: 0, total28: 0, updatedAt: "x" }, { error: "sql down" });
    render(<AdminTraffic />);
    const head = await screen.findByRole("heading", { name: /Instagram link taps/ });
    expect(within(head.parentElement!).getByText("Last 7 days").nextSibling?.textContent).toBe("0");
    expect(screen.queryByText(/Same 7 days/)).toBeNull();
  });

  it("says not connected for a missing or refused token, unavailable on an error, and nothing else breaks", async () => {
    for (const [status, words] of [
      ["missing", "Instagram not connected, reconnect"],
      ["invalid", "Instagram not connected, reconnect"],
      ["error", "Instagram taps unavailable"],
    ] as const) {
      taps({ status, days: mkDays(() => null), total7: 0, total28: 0, updatedAt: null });
      const view = render(<AdminTraffic />);
      expect(await screen.findByText(words)).toBeTruthy();
      expect(screen.queryByRole("img")).toBeNull();
      expect(screen.getByRole("heading", { name: /Booking funnel/ })).toBeTruthy();
      view.unmount();
    }
  });

  it("shows no taps block when the route sent none, and keeps the card from spilling at 320 px", async () => {
    taps(undefined);
    const first = render(<AdminTraffic />);
    await screen.findByRole("heading", { name: /Booking funnel/ });
    expect(screen.queryByRole("heading", { name: /Instagram link taps/ })).toBeNull();
    first.unmount();
    taps({ status: "ok", days: mkDays(() => 1), total7: 7, total28: 28, updatedAt: "x" });
    render(<AdminTraffic />);
    const card = (await screen.findByRole("img")).closest("div.min-w-0")!;
    expect(card.className).toContain("min-w-0");
    expect(screen.getByRole("img").className).toContain("flex");
    expect(screen.getByRole("img").children[0].className).toContain("min-w-0");
  });

  const where = (w: object | undefined) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ visits: 7, where: w }), { status: 200 })));
  // By source has an "Other" row of its own, so look inside the Where they are section only.
  const city = (label: string) => within(screen.getByRole("heading", { name: /Where they are/ }).parentElement!).getByText(label).closest("li")!.textContent;

  it("lists countries by name, each with its top cities, and what the caps left out", async () => {
    where({
      since: "2026-12-19 18:00:00",
      total: 60,
      countries: [
        { country: "US", n: 40, cities: [{ city: "San Jose", n: 30 }, { city: "Austin", n: 6 }], rest: 4 },
        { country: "IR", n: 14, cities: [{ city: "Tehran", n: 14 }], rest: 0 },
      ],
      rest: { places: 2, n: 6 },
    });
    render(<AdminTraffic />);
    expect(await screen.findByRole("heading", { name: /Where they are/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /since Dec 19/ })).toBeTruthy();
    expect(city("United States")).toBe("United States40");
    expect(city("San Jose")).toBe("San Jose30");
    expect(city("Other")).toBe("Other4");
    expect(city("Iran")).toBe("Iran14");
    expect(city("+2 more countries")).toBe("+2 more countries6");
    // Country first, its cities after it.
    expect(screen.getByText("United States").compareDocumentPosition(screen.getByText("San Jose")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps each row in a flex line that truncates, so a long place never spills past 320 px", async () => {
    where({ since: null, total: 1, countries: [{ country: "US", n: 1, cities: [{ city: "Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch".repeat(2), n: 1 }], rest: 0 }], rest: { places: 0, n: 0 } });
    render(<AdminTraffic />);
    await screen.findByRole("heading", { name: /Where they are/ });
    const li = screen.getByText(/Llanfair/).closest("li")!;
    expect(li.className).toContain("flex");
    expect(screen.getByText(/Llanfair/).className).toMatch(/min-w-0.*truncate|truncate.*min-w-0/);
    expect(li.closest("div.min-w-0")).toBeTruthy();
  });

  it("says none yet, with no date, when no place has been written, and shows the route's words on an error", async () => {
    where({ since: null, total: 0, countries: [], rest: { places: 0, n: 0 } });
    const first = render(<AdminTraffic />);
    expect(await screen.findByText(/None yet\. Visits from before this was added/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Where they are/ }).textContent).not.toMatch(/since/);
    first.unmount();
    where(undefined);
    const second = render(<AdminTraffic />);
    expect(await screen.findByText(/None yet/)).toBeTruthy();
    second.unmount();
    where({ error: "sql down" });
    render(<AdminTraffic />);
    expect(await screen.findByText("sql down")).toBeTruthy();
  });
});
