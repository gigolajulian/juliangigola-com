import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { LeadsDesk } from "@/components/leads/desk";

afterEach(() => vi.unstubAllGlobals());

describe("Desk palette, site links", () => {
  it("lists a project and a page for a query, and opens the page", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) =>
        Promise.resolve(
          new Response(
            JSON.stringify(url.includes("templates") ? { templates: [] } : url.includes("traffic") ? { visits: 0, days: [] } : { leads: [] }),
            { status: 200 },
          ),
        ),
      ));
    // jsdom has no <dialog> methods.
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false;
    };
    const open = vi.fn();
    vi.stubGlobal("open", open);
    render(
      <LeadsDesk
        site={[
          { href: "/portfolio/neon-nights", label: "Neon Nights", group: "Projects" },
          { href: "/book", label: "Book a session", group: "Pages" },
        ]}
      />,
    );
    await screen.findByRole("heading", { level: 1 });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const field = await screen.findByRole("combobox");
    fireEvent.change(field, { target: { value: "neon" } });
    expect(await screen.findByText("Neon Nights")).toBeTruthy();
    fireEvent.change(field, { target: { value: "book a" } });
    fireEvent.click(await screen.findByText("Book a session"));
    expect(open).toHaveBeenCalledWith("/book", "_blank", "noopener");
  });
});
