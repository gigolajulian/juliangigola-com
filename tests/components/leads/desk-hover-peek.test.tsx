import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

/* lib/flags/deskhover.ts and lib/flags/leadsios.ts, flipped per test. */
const flags = vi.hoisted(() => ({ hover: true }));
vi.mock("@/lib/flags/deskhover", () => ({
  get DESK_HOVER() {
    return flags.hover;
  },
}));
vi.mock("@/lib/flags/leadsios", () => ({ LEADS_IOS: true }));
vi.mock("@/lib/haptic", () => ({ tick: vi.fn(), switchTick: vi.fn(), audioTick: vi.fn(), primeHaptic: vi.fn(), canVibrate: () => true, hapticVariant: () => 3 }));

import { LeadRow } from "@/components/leads/lead-row";
import { HOVER, PeekCtx } from "@/components/leads/peek";
import { lead } from "./leads-fixtures";

const realMatchMedia = window.matchMedia;
/** A pointer that can hover and is fine (a mouse), or one that cannot (a finger). */
const pointer = (fine: boolean) => {
  window.matchMedia = ((query: string) => ({ ...realMatchMedia(query), matches: fine && query.includes("hover: hover") })) as typeof window.matchMedia;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ lead: { ...lead("ana"), phone: "(408) 555-0142", events: [], invoices: [] } }))));
  pointer(true);
});
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  flags.hover = true;
});

const ana = () => lead("ana", { name: "Ana Ruiz", kind: "portrait", stage: "Confirmed", unread: true });

function setup(phone = false) {
  const open = vi.fn();
  render(
    <PeekCtx.Provider value={phone ? () => {} : null}>
      <ul>
        <LeadRow l={ana()} open={open} />
      </ul>
    </PeekCtx.Provider>,
  );
  return { open, row: screen.getByText("Ana Ruiz").closest("li") as HTMLElement };
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const card = () => screen.queryByRole("dialog", { name: "Lead preview" });

describe("the desktop hover peek", () => {
  it("opens after a rest of 500 ms with the phone peek's content, and has no menu", async () => {
    const { row } = setup();
    fireEvent.mouseEnter(row);
    await wait(HOVER.delayMs - 20);
    expect(card()).toBeNull();
    await wait(40);
    expect(card()).toBeTruthy();
    expect(screen.getByText("Step 5 of 9")).toBeTruthy();
    expect(screen.getByText("Your next step")).toBeTruthy();
    expect(screen.getByText("Last contact")).toBeTruthy();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("leaving closes it after the grace, and moving onto the card keeps it", async () => {
    const { row } = setup();
    fireEvent.mouseEnter(row);
    await wait(HOVER.delayMs + 20);
    fireEvent.mouseLeave(row);
    await wait(HOVER.graceMs - 50);
    fireEvent.mouseEnter(screen.getByText("Step 5 of 9"));
    await wait(HOVER.graceMs * 3);
    expect(card()).toBeTruthy();
    fireEvent.mouseLeave(screen.getByText("Step 5 of 9"));
    await wait(HOVER.graceMs + 20);
    expect(card()).toBeNull();
  });

  it("leaving before the rest ends never opens it", async () => {
    const { row } = setup();
    fireEvent.mouseEnter(row);
    await wait(200);
    fireEvent.mouseLeave(row);
    await wait(HOVER.delayMs);
    expect(card()).toBeNull();
  });

  it("Escape closes it", async () => {
    const { row } = setup();
    fireEvent.mouseEnter(row);
    await wait(HOVER.delayMs + 20);
    expect(card()).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await wait(50);
    expect(card()).toBeNull();
  });

  it("a scroll closes it", async () => {
    const { row } = setup();
    fireEvent.mouseEnter(row);
    await wait(HOVER.delayMs + 20);
    fireEvent.scroll(window);
    await wait(50);
    expect(card()).toBeNull();
  });

  it("a click on the row closes it and still opens the lead", async () => {
    const { row, open } = setup();
    fireEvent.mouseEnter(row);
    await wait(HOVER.delayMs + 20);
    fireEvent.pointerDown(row, { pointerType: "mouse", button: 0 });
    fireEvent.click(row);
    await wait(50);
    expect(card()).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("does not open while a button is held (a drag) or a menu is open", async () => {
    const { row } = setup();
    fireEvent.mouseEnter(row, { buttons: 1 });
    await wait(HOVER.delayMs + 20);
    expect(card()).toBeNull();
    fireEvent.mouseLeave(row);
    const menu = document.body.appendChild(document.createElement("div"));
    menu.setAttribute("role", "menu");
    fireEvent.mouseEnter(row);
    await wait(HOVER.delayMs + 20);
    expect(card()).toBeNull();
    menu.remove();
  });

  it("opens with a closed modal dialog in the page (the desk's search keeps aria-modal while closed)", async () => {
    const closed = document.body.appendChild(document.createElement("dialog"));
    closed.setAttribute("aria-modal", "true");
    const { row } = setup();
    fireEvent.mouseEnter(row);
    await wait(HOVER.delayMs + 20);
    expect(card()).not.toBeNull();
    closed.remove();
  });

  it("does not open while a modal dialog is open", async () => {
    const shown = document.body.appendChild(document.createElement("dialog"));
    shown.setAttribute("aria-modal", "true");
    shown.setAttribute("open", "");
    const { row } = setup();
    fireEvent.mouseEnter(row);
    await wait(HOVER.delayMs + 20);
    expect(card()).toBeNull();
    shown.remove();
  });

  it("focusing the row does not open it", async () => {
    const { row } = setup();
    fireEvent.focusIn(row);
    await wait(HOVER.delayMs + 20);
    expect(card()).toBeNull();
  });

  it("never opens for a pointer that cannot hover", async () => {
    pointer(false);
    const { row } = setup();
    fireEvent.mouseEnter(row);
    await wait(HOVER.delayMs + 20);
    expect(card()).toBeNull();
  });

  it("never opens with the flag off", async () => {
    flags.hover = false;
    const { row } = setup();
    fireEvent.mouseEnter(row);
    await wait(HOVER.delayMs + 20);
    expect(card()).toBeNull();
  });

  it("leaves a row the phone's hold owns alone", async () => {
    const { row } = setup(true);
    fireEvent.mouseEnter(row);
    await wait(HOVER.delayMs + 20);
    expect(card()).toBeNull();
  });
});
