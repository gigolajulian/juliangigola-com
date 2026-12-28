import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/components/site/foot", () => ({ PageFoot: () => null }));

import { Packages } from "@/components/booking/packages";
import { FlowShell } from "@/components/enquiry/flow";
import { SESSIONS } from "@/lib/booking/catalog";
import { DEPOSIT } from "@/lib/leads/deposit-terms";

describe("/book package cards", () => {
  it("lists six sessions, the priced ones cheapest first then the quoted ones, each with its deposit and a link to its calendar", () => {
    render(<Packages />);
    const cards = [...document.querySelectorAll(".pk-c")];
    expect(cards).toHaveLength(6);
    const prices = cards.map((c) => /\$(\d+)(?! deposit)/.exec(c.querySelector("h2")!.textContent!)?.[1]).map((p) => (p ? Number(p) : Infinity));
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    const weddings = cards.at(-1)!;
    expect(weddings.querySelector("h2")!.textContent).toContain("On request");
    expect(weddings.querySelector(".pk-dl")!.textContent).toContain("Quote");
    const model = cards.find((c) => c.textContent!.includes(SESSIONS["model-test"].name))!;
    expect(model.querySelector(".pk-dl")!.textContent).toContain(`$${DEPOSIT["model-test"]}`);
    expect(model.querySelector("h2")!.textContent).toContain(`$${SESSIONS["model-test"].from}`);
    // studio-digitals books the `digitals` event: its deposit is that event's, not the legacy $100
    const digitals = cards.find((c) => c.textContent!.includes(SESSIONS["studio-digitals"].name))!;
    expect(digitals.querySelector(".pk-dl")!.textContent).toContain(`$${DEPOSIT.digitals}`);
    expect(screen.getByRole("link", { name: "Book studio digitals" }).getAttribute("href")).toBe("/book/studio-digitals");
    expect(screen.getByRole("list", { name: "Steps" }).querySelector('[aria-current="step"]')?.textContent).toContain("Session");
  });

  it("FlowShell puts a lead step first in the rail and numbers its own steps after it", () => {
    render(
      <FlowShell
        steps={["Time", "You"]}
        at={1}
        head="Pick a time"
        body={null}
        photo={{ d: "/a.jpg", l: "/b.jpg" }}
        name="Portraits"
        sum={[]}
        lead={{ name: "Session", href: "/book" }}
      />,
    );
    const rail = screen.getByRole("list", { name: "Steps" });
    // the visible rail: each name is also in an sr-only copy for when a phone hides it
    const seen = (l: Element) => {
      const c = l.cloneNode(true) as Element;
      c.querySelectorAll(".sr-only").forEach((n) => n.remove());
      return c.textContent!.replace(/\s+/g, " ").trim();
    };
    expect([...rail.children].map(seen)).toEqual(["01 Session", "02 Time", "03 You"]);
    expect([...rail.querySelectorAll(".sr-only")].map((n) => n.textContent)).toEqual(["Session", "Time", "You"]);
    expect(rail.querySelector("a")?.getAttribute("href")).toBe("/book");
    expect(rail.querySelector('[aria-current="step"]')?.textContent).toContain("Time");
  });
});
