import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { render, screen } from "@testing-library/react";
import { MotionGate, NAV, FootLine, SiteFooter, SiteHeader } from "@/components/site/chrome";

const nav = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path, useRouter: () => ({ prefetch: () => {}, push: () => {} }) }));

describe("chrome", () => {
  it("NAV lists the four pages", () => {
    expect(NAV.map((n) => n.href)).toEqual(["/portfolio", "/about", "/contact", "/book"]);
  });

  it("MotionGate renders the fallback on the server and its children on the client", () => {
    const gate = (
      <MotionGate fallback={<span>still</span>}>
        <span>moving</span>
      </MotionGate>
    );
    expect(renderToString(gate)).toBe("<span>still</span>");
    render(gate);
    expect(screen.getByText("moving")).toBeTruthy();
    expect(screen.queryByText("still")).toBeNull();
  });

  it("FootLine has the legal link", () => {
    render(<FootLine />);
    expect(screen.getByRole("link", { name: "Legal" }).getAttribute("href")).toBe("/legal");
    expect(document.querySelector(".foot-c")?.textContent).toBe(`© ${new Date().getFullYear()} Julian Gigola`);
  });

  it("SiteFooter stays out on the homepage, which has its own", () => {
    const { container } = render(<SiteFooter />);
    expect(container.innerHTML).toBe("");
  });

  it.each(["/headshots/linkedin", "/headshots/actors", "/headshots/teams", "/graduation-photos/sjsu", "/brand-inquiry", "/book"])(
    "SiteFooter stays out on %s, which draws its own footer",
    (path) => {
      nav.path = path;
      const { container } = render(<SiteFooter />);
      nav.path = "/";
      expect(container.innerHTML).toBe("");
    },
  );

  it("SiteHeader renders on the homepage", () => {
    const { container } = render(<SiteHeader />);
    expect(container.querySelector("header")).toBeTruthy();
  });
});
