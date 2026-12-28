import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LeadsDesk } from "@/components/leads/desk";
import { IconRail, More, Nav, Rail } from "@/components/leads/desk-nav";

/* Photos opens DARKROOM through the LEADS desktop app's bridge, and shows only there. */

const w = window as { leadsShell?: unknown };
const inApp = () => {
  const openDarkroom = vi.fn();
  w.leadsShell = { openDarkroom };
  return openDarkroom;
};
afterEach(() => {
  cleanup();
  delete w.leadsShell;
  vi.unstubAllGlobals();
});

const go = vi.fn();
const find = () => {};
const navs: [string, ReactElement][] = [
  ["side nav", <Nav key="n" needs={2} view="proofs" go={go} find={find} />],
  ["tablet rail", <Rail key="r" needs={2} view="proofs" go={go} />],
  ["icon rail", <IconRail key="i" needs={2} view="proofs" go={go} find={find} mail={false} />],
  ["phone's More", <More key="m" go={go} find={find} />],
];
const photos = () => screen.queryByRole("button", { name: "Photos" });
const current = () => [...document.querySelectorAll("[aria-current]")].map((e) => e.textContent || e.getAttribute("aria-label"));

describe.each(navs)("Photos in the %s", (_, nav) => {
  it("sits right after Proofs in the app, opens DARKROOM and moves nothing", () => {
    const openDarkroom = inApp();
    render(nav);
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") || b.textContent);
    expect(names[names.indexOf("Proofs") + 1]).toBe("Photos");
    const before = current();
    fireEvent.click(photos()!);
    // No arguments: Electron's bridge cannot clone a click event.
    expect(openDarkroom.mock.calls).toEqual([[]]);
    expect(go).not.toHaveBeenCalled();
    expect(current()).toEqual(before);
  });
  it("is not there in a browser, or in an app too old to open DARKROOM", () => {
    render(nav);
    expect(photos()).toBeNull();
    cleanup();
    w.leadsShell = { update: () => {} };
    render(nav);
    expect(photos()).toBeNull();
  });
  it("is left out of the server's HTML even inside the app, so hydration matches", () => {
    inApp();
    expect(renderToString(nav)).not.toContain("Photos");
  });
});

describe("Photos in the Ctrl K menu", () => {
  const search = async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(url.includes("templates") ? { templates: [] } : url.includes("traffic") ? { visits: 0, days: [] } : { leads: [] }),
      ),
    );
    // jsdom has no <dialog> methods.
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false;
    };
    render(<LeadsDesk />);
    const page = (await screen.findByRole("heading", { level: 1 })).textContent;
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const field = await screen.findByRole("combobox");
    return { page, type: (value: string) => fireEvent.change(field, { target: { value } }) };
  };
  it("opens DARKROOM from the app and stays on the page", async () => {
    const openDarkroom = inApp();
    const { page, type } = await search();
    type("photos");
    fireEvent.click(await screen.findByRole("option", { name: "Photos" }));
    expect(openDarkroom.mock.calls).toEqual([[]]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(page);
  });
  it("is not offered in a browser", async () => {
    const { type } = await search();
    type("pro");
    expect(await screen.findByRole("option", { name: "Proofs" })).toBeTruthy();
    type("photos");
    await vi.waitFor(() => expect(screen.queryByRole("option", { name: "Proofs" })).toBeNull());
    expect(screen.queryByRole("option", { name: "Photos" })).toBeNull();
  });
});
