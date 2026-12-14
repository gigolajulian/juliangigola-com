import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/components/site/foot", () => ({ PageFoot: () => null }));
// The stepper itself is covered in picker/cards.test.tsx: here only what it is handed.
vi.mock("@/components/booking/book-times", () => ({
  BookTimes: (p: { path: string; full?: object; skin: { name: string; from: number } }) => (
    <div data-testid="times" data-path={p.path} data-full={JSON.stringify(p.full)} data-name={p.skin.name} />
  ),
}));

import { MiniBook, MiniCards, miniDay, type Mini } from "@/components/booking/minis";

const mini: Mini = {
  slug: "valentines-minis-2027",
  title: "Valentine's minis",
  day: "2027-02-14",
  look: "20 minutes on red gel seamless, five retouched frames.",
  place: "Studio in San Jose.",
  price: 150,
  length: 20,
  left: 6,
  total: 12,
};
const answer = (r: Response | Promise<Response>) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => r),
  );

afterEach(() => {
  vi.unstubAllGlobals();
  replace.mockReset();
});

describe("MiniCards (review A4)", () => {
  it.each([
    ["an empty list", () => Response.json({ minis: [] })],
    ["a 404 (route not deployed)", () => new Response("", { status: 404 })],
    ["a 503", () => Response.json({ error: "Not set up." }, { status: 503 })],
    ["a body with no list", () => Response.json({})],
  ])("draws nothing for %s", async (_, res) => {
    answer(res());
    const { container } = render(<MiniCards />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/minis", undefined));
    await new Promise((r) => setTimeout(r));
    expect(container.innerHTML).toBe("");
  });

  it("draws nothing when the fetch fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("offline"))),
    );
    const { container } = render(<MiniCards />);
    await new Promise((r) => setTimeout(r));
    expect(container.innerHTML).toBe("");
  });

  it("draws a dated card per mini with its count, look, place, price and the way to its times", async () => {
    answer(Response.json({ minis: [mini] }));
    render(<MiniCards />);
    const h = await screen.findByRole("heading", { level: 2, name: "Valentine's minis" });
    const card = h.closest("article")!;
    expect(card.querySelector(".mn-when")!.textContent).toBe("Sun, Feb 14 · 6 of 12 times left");
    expect(card.textContent).toContain("20 minutes on red gel seamless, five retouched frames. Studio in San Jose.");
    expect(card.textContent).toContain("$150, paid in full");
    expect(card.querySelector(".mn-pol")!.textContent).toBe(
      "Refundable up to 7 days before. After that, move your time once or send someone in your place.",
    );
    expect(screen.getByRole("link", { name: "Pick a time for Valentine's minis" }).getAttribute("href")).toBe(
      "/book?mini=valentines-minis-2027",
    );
  });

  it("shows the Portraits card's photo, as /book's package card has it", async () => {
    answer(Response.json({ minis: [mini] }));
    const { container } = render(<MiniCards />);
    await screen.findByRole("heading", { level: 2 });
    const img = container.querySelector(".mn-ph img") as HTMLImageElement;
    expect(decodeURIComponent(img.getAttribute("src")!)).toContain("/work/channel-orange/05.jpg");
    expect(img.style.objectPosition).toBe("50% 12%");
  });

  it("reads Full and cannot be opened when no time is left", async () => {
    answer(Response.json({ minis: [{ ...mini, left: 0 }] }));
    render(<MiniCards />);
    const card = (await screen.findByRole("heading", { level: 2 })).closest("article")!;
    expect(card.querySelector(".mn-when")!.textContent).toBe("Sun, Feb 14");
    expect(card.textContent).not.toMatch(/of 12|times left/);
    expect((screen.getByRole("button", { name: "Valentine's minis is full" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Valentine's minis is full" }).textContent).toBe("Full");
    expect(card.querySelector("a")).toBeNull();
  });

  it("reads the day as a calendar date, never shifted a day by the zone", () => {
    expect(miniDay("2027-02-14")).toBe("Sun, Feb 14");
  });
});

describe("MiniBook", () => {
  it("opens the mini's stepper, paid in full at its price and place", async () => {
    answer(Response.json({ minis: [mini] }));
    render(<MiniBook slug="valentines-minis-2027" />);
    const t = await screen.findByTestId("times");
    expect(t.dataset.path).toBe("juliangigola/valentines-minis-2027");
    expect(JSON.parse(t.dataset.full!)).toEqual({ price: 150, place: "Studio in San Jose." });
    expect(t.dataset.name).toBe("Valentine's minis");
    expect(replace).not.toHaveBeenCalled();
  });

  it("goes back to /book when the mini is full", async () => {
    answer(Response.json({ minis: [{ ...mini, left: 0 }] }));
    render(<MiniBook slug="valentines-minis-2027" />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/book"));
    expect(screen.queryByTestId("times")).toBeNull();
  });

  it("goes back to /book when the mini is not on sale", async () => {
    answer(Response.json({ minis: [] }));
    render(<MiniBook slug="gone" />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/book"));
    expect(screen.queryByTestId("times")).toBeNull();
  });
});
