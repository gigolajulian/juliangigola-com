import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/leads/enquiry-action", () => ({ submitEnquiry: vi.fn() }));
vi.stubGlobal(
  "fetch",
  vi.fn(() => Promise.reject(new Error("offline"))),
);

import BookingPage from "@/app/[service]/page";
import { ServiceBook } from "@/components/booking/service";
import { BOOKING_PAGES, GUIDE_PAGES } from "@/lib/booking/service-pages";
import { PRICES, TOGETHER } from "@/tests/prices";
import { PROJECTS } from "@/lib/work/work";

describe("ServiceBook", () => {
  it("renders a booking page with its gallery link", () => {
    const page = BOOKING_PAGES.find((p) => p.slug === "headshots")!;
    const frames = PROJECTS.slice(0, 6).map((p) => p.cover);
    const { container } = render(<ServiceBook page={page} frames={frames} />);
    expect(screen.getAllByRole("heading", { level: 1 }).length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: page.gallery.label })).toBeTruthy();
    // headshots shows its whole gallery here; its old address redirects back, so no button to itself
    expect(screen.queryByRole("link", { name: "See the gallery" })).toBeNull();
    expect(container.querySelectorAll(".sv-seq figure")).toHaveLength(6);
  });

  it("offers Portraits with digitals, at the rates' own figures, on the digitals page only", () => {
    const at = (slug: string) => {
      const page = BOOKING_PAGES.find((p) => p.slug === slug)!;
      return render(<ServiceBook page={page} frames={PROJECTS.slice(0, 6).map((p) => p.cover)} />);
    };
    const { container, unmount } = at("model-digitals");
    const text = container.querySelector(".sv-new")!.textContent!;
    const total = TOGETHER;
    expect(text).toContain(
      `45 minutes, 6 digitals, unretouched$${PRICES.digitals}Portraits90 minutes, two looks, 15 retouched photos$${PRICES.portraits}One visit, 2 hours 15 minutes$${PRICES.digitals + PRICES.portraits} booked separately, $${total} together`,
    );
    expect(text).toContain("A price for beginner models: digitals and portraits in one visit.");
    expect(container.querySelector(".sv-new del")!.textContent).toBe(`$${PRICES.digitals + PRICES.portraits}`);
    expect(container.querySelector(".sv-new ins")!.textContent).toBe(`$${total}`);
    expect(text).toContain(`A $${total / 2} deposit holds the date`);
    expect(screen.getByRole("link", { name: "Book both" }).getAttribute("href")).toBe("/book/studio-digitals?add=editorial");
    expect(container.textContent).toContain(`The two together are $${total}, $100 less than booked apart, and the deposit is half, $${total / 2}.`);
    unmount();
    expect(at("headshots").container.querySelector(".sv-new")).toBeNull();
  });

  it("links to a gallery that lives on its own page", () => {
    const page = BOOKING_PAGES.find((p) => p.slug === "weddings")!;
    render(<ServiceBook page={page} frames={PROJECTS.slice(0, 6).map((p) => p.cover)} />);
    expect(screen.getByRole("link", { name: "See the gallery" }).getAttribute("href")).toBe(page.gallery.href);
  });

  it("the brand page links to the brand campaign inquiry", () => {
    const page = BOOKING_PAGES.find((p) => p.slug === "brand-photography")!;
    render(<ServiceBook page={page} frames={PROJECTS.slice(0, 6).map((p) => p.cover)} />);
    expect(screen.getByRole("link", { name: "the brand campaign inquiry" }).getAttribute("href")).toBe("/brand-inquiry");
  });
});

it("every block's link label sits inside its body, so linked() never glues it on (QA #2161)", () => {
  for (const p of [...BOOKING_PAGES, ...GUIDE_PAGES])
    for (const b of p.blocks ?? []) if (b.link) expect(b.body, `${p.slug}: ${b.heading}`).toContain(b.link.label);
});

// /graduation-photos drew no photo at all from 2026-11-11: its gallery link had moved off /portfolio and the page looked its frames up by that link.
it.each(BOOKING_PAGES.map((p) => p.slug))("/%s has photos", async (service) => {
  const page = await BookingPage({ params: Promise.resolve({ service }), searchParams: Promise.resolve({}) });
  const { container } = render(page);
  expect(container.querySelectorAll(".sv-pics img").length).toBeGreaterThan(0);
  expect(container.querySelectorAll(".sv-seq figure").length).toBeGreaterThan(2);
});
