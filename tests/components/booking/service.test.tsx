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
