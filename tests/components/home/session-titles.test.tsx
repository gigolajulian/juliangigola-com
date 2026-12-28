import { existsSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/lib/leads/enquiry-action", () => ({ submitEnquiry: vi.fn() }));
vi.mock("@/lib/flags/homesessions", () => ({ useHomeSessions: () => true }));
vi.stubGlobal(
  "fetch",
  vi.fn(() => Promise.reject(new Error("offline"))),
);

const planner = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/flags/planform", () => ({ usePlanForm: () => planner.on }));

import { ABOUT } from "@/components/home/book-online";
import { Home } from "@/components/home/home";
import { SESSIONS } from "@/lib/booking/catalog";
import { TITLE_ROWS } from "@/lib/home/data";
import { HOME_DATA } from "@/lib/home/server";
import { PRICES } from "@/tests/prices";

const sec = () => document.querySelector<HTMLElement>("#sessions")!;
const title = (name: string) => within(sec()).getByRole("link", { name: new RegExp(`^${name}`) });

describe("Sessions as titles (?homesessions=1)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("lists what books online, then the calls, each a link to its own page", () => {
    render(<Home data={HOME_DATA} />);
    const [paid, calls] = within(sec())
      .getAllByRole("list")
      .map((l) => within(l).getAllByRole("link"));
    expect(paid.map((a) => a.textContent)).toEqual([
      `Portraits$${PRICES.portraits}`,
      `Headshots$${PRICES.headshots}`,
      `Studio digitals$${PRICES.digitals}`,
    ]);
    expect(calls.map((a) => a.textContent)).toEqual(["Artist press kit", "Consultation"]);
    for (const r of TITLE_ROWS) {
      expect(title(r.name).getAttribute("href")).toBe(ABOUT[r.slug] ?? `/book/${r.slug}`);
      expect(existsSync(`public${r.src}`), r.src).toBe(true);
      expect(!!r.call, r.name).toBe(!SESSIONS[r.slug].paid);
    }
  });

  it("a click opens the booking in place, and Back returns to that title", () => {
    render(<Home data={HOME_DATA} />);
    fireEvent.click(title("Headshots"));
    expect(sec().hasAttribute("data-open")).toBe(true);
    expect(sec().dataset.on).toBe("headshots");
    expect(within(sec()).getByRole("link", { name: "Write to me instead" }).getAttribute("href")).toBe("/contact?from=Headshots");
    fireEvent.click(within(sec()).getByRole("button", { name: "Back" }));
    expect(document.activeElement).toBe(title("Headshots"));
  });

  it("offers the planner only where /contact has it, and never for a call", () => {
    planner.on = true;
    render(<Home data={HOME_DATA} />);
    fireEvent.click(title("Headshots"));
    expect(within(sec()).getByRole("link", { name: "Plan the look first" })).toBeTruthy();
    fireEvent.click(within(sec()).getByRole("button", { name: "Back" }));
    fireEvent.click(title("Consultation"));
    expect(within(sec()).getByRole("link", { name: "Write to me instead" })).toBeTruthy();
    planner.on = false;
  });

  it("a click with Ctrl held is left to the browser", () => {
    render(<Home data={HOME_DATA} />);
    fireEvent.click(title("Portraits"), { ctrlKey: true });
    expect(sec().hasAttribute("data-open")).toBe(false);
  });

  it("graduation, booked from the footer, still opens here", () => {
    render(<Home data={HOME_DATA} />);
    fireEvent.click(within(document.querySelector<HTMLElement>("footer")!).getByRole("button", { name: "Graduation" }));
    expect(sec().dataset.on).toBe("graduation");
    expect(within(sec()).getByRole("heading", { name: "Graduation" })).toBeTruthy();
  });
});
