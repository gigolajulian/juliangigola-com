import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.mock("@/lib/leads/enquiry-action", () => ({ submitEnquiry: vi.fn() }));
const flag = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/flags/callquestions", () => ({
  get CALL_QUESTIONS() {
    return flag.on;
  },
}));
const cover = vi.hoisted(() => vi.fn());
vi.mock("@/components/splash/jg-cover", () => ({ JG_COVER: "", mountCover: cover }));

import { monthPT } from "@/lib/booking/call-questions";
import { SessionBook } from "@/components/booking/book";
import { CommissionForm } from "@/components/contact/inquire";
import { forgetAllTimes } from "@/components/booking/picker/use-slots";

// jsdom has no scrolling to an element.
Element.prototype.scrollIntoView ??= () => {};

const day = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
let posts: Record<string, unknown>[];
beforeEach(() => {
  flag.on = true;
  posts = [];
  cover.mockClear();
  forgetAllTimes();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/slots"))
        return Response.json({ title: "Consultation", length: 15, where: false, slots: { [day]: [`${day}T10:00:00.000-08:00`] } });
      if (url === "/api/book") posts.push(JSON.parse(String(init?.body)));
      return Response.json({ id: "x" });
    }),
  );
});

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const dial = () => screen.getByRole("slider", { name: "Budget" });
const squeeze = (ruler: HTMLElement) => Number(ruler.style.getPropertyValue("--sq"));
const keys = (...k: string[]) => k.forEach((key) => fireEvent.keyDown(dial(), { key }));
const heading = (name: string) => screen.getByRole("heading", { level: 1, name });

/** From the calendar's first screen to a booked call. */
async function bookIt() {
  const slot = await waitFor(() => document.querySelector<HTMLElement>("[data-slot]") ?? Promise.reject(new Error("no times yet")), { timeout: 4000 });
  fireEvent.click(slot);
  press("Continue");
  fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "QA Test" } });
  fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: "qa@example.com" } });
}

describe("the questions before the free call", () => {
  it("asks first, with no cover waiting for a calendar, and sets nothing by itself", () => {
    render(<SessionBook slug="consultation" />);
    heading("The shoot");
    expect(cover).not.toHaveBeenCalled();
    expect(dial().getAttribute("aria-valuetext")).toBe("Not set");
    // a scroll the page made is not a choice
    dial().scrollLeft = 0;
    fireEvent.scroll(dial());
    expect(dial().getAttribute("aria-valuetext")).toBe("Not set");
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("moves the dial by key, a stop or five at a time, and to either end", () => {
    render(<SessionBook slug="consultation" />);
    const at = () => dial().getAttribute("aria-valuetext");
    keys("ArrowRight");
    expect(at()).toBe("$2,500");
    keys("ArrowLeft", "ArrowDown");
    expect(at()).toBe("$1,900");
    keys("PageDown");
    expect(at()).toBe("$1,400");
    keys("End", "ArrowRight");
    expect(at()).toBe("$50,000+");
    keys("ArrowLeft", "PageDown", "PageDown");
    expect(at()).toBe("$22,500");
    keys("ArrowLeft");
    expect(at()).toBe("$20,000");
    keys("Home", "PageUp");
    expect(at()).toBe("$1,000");
    press("Not sure yet");
    expect(at()).toBe("Not sure yet");
  });

  it("rolls only the digits that changed, up for more and down for less", () => {
    render(<SessionBook slug="consultation" />);
    const amount = () => document.querySelector(".cq-amt b [aria-hidden]")!.textContent;
    const rolled = () =>
      [...document.querySelectorAll<HTMLElement>(".cq-place")].map((e) => `${e.dataset.was ?? ""}${e.dataset.roll === "up" ? "^" : e.dataset.roll ? "v" : "="}${e.textContent}`);
    expect(rolled()).toEqual(["=Slide to set"]);
    keys("Home"); // $500: from words, all of it rolls in
    expect(rolled()).toEqual(["Slide to set^$", "^5", "^0", "^0"]);
    const zero = document.querySelectorAll(".cq-place")[3];
    keys("ArrowRight");
    expect(rolled()).toEqual(["Slide to set^$", "5^6", "^0", "^0"]);
    // the same element, so its own roll is not started over
    expect(document.querySelectorAll(".cq-place")[3]).toBe(zero);
    keys("ArrowLeft");
    expect(rolled()[1]).toBe("6v5");
    keys("PageUp"); // $1,000: a place more
    expect(amount()).toBe("$1,000");
    expect(document.querySelectorAll(".cq-place")[5]).toBe(zero);
    keys("End");
    expect(amount()).toBe("$50,000+");
    press("Not sure yet");
    expect(rolled()).toEqual(["=Open"]);
    // read out whole, once
    expect(document.querySelector(".cq-amt b .sr-only")!.textContent).toBe("Open");
  });

  it("is a real range input, so VoiceOver can move it, with the ruler out of its way", () => {
    render(<SessionBook slug="consultation" />);
    expect(dial()).toMatchObject({ tagName: "INPUT", type: "range" });
    expect(document.querySelector(".cq-ruler")?.getAttribute("aria-hidden")).toBe("true");
    fireEvent.change(dial(), { target: { value: "16" } });
    expect(dial().getAttribute("aria-valuetext")).toBe("$2,500");
  });

  it("squeezes as the ticks travel, comes back to rest, and changes no amount", async () => {
    render(<SessionBook slug="consultation" />);
    const ruler = document.querySelector<HTMLElement>(".cq-ruler")!;
    fireEvent.scroll(ruler); // where the page placed it
    await new Promise(requestAnimationFrame);
    expect(squeeze(ruler)).toBe(0);
    keys("PageUp");
    const [said, left] = [dial().getAttribute("aria-valuetext"), ruler.scrollLeft];
    fireEvent.scroll(ruler);
    await waitFor(() => expect(squeeze(ruler)).toBeGreaterThan(0.05));
    await waitFor(() => expect(squeeze(ruler)).toBe(0), { timeout: 3000 });
    expect([dial().getAttribute("aria-valuetext"), ruler.scrollLeft]).toEqual([said, left]);
  });

  it("does not squeeze with reduced motion", async () => {
    const mm = window.matchMedia;
    const spy = vi.spyOn(window, "matchMedia").mockImplementation((q) => ({ ...mm(q), matches: q.includes("prefers-reduced-motion") }));
    render(<SessionBook slug="consultation" />);
    const ruler = document.querySelector<HTMLElement>(".cq-ruler")!;
    keys("PageUp");
    fireEvent.scroll(ruler);
    for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
    expect(squeeze(ruler)).toBe(0);
    spy.mockRestore();
  });

  it("leaves the wheel to the page unless the dial has the focus", () => {
    render(<SessionBook slug="consultation" />);
    const ruler = document.querySelector(".cq-ruler")!;
    // false when the page may not scroll with it
    const wheel = () => fireEvent.wheel(ruler, { deltaY: 100 });
    expect(wheel()).toBe(true);
    expect(dial().getAttribute("aria-valuetext")).toBe("Not set");
    dial().focus();
    expect(wheel()).toBe(false);
    expect(dial().getAttribute("aria-valuetext")).toBe("$2,500");
  });

  it("marks a press, which draws no ring, until a key or the focus leaving", () => {
    render(<SessionBook slug="consultation" />);
    const ruler = document.querySelector(".cq-ruler")!;
    fireEvent.mouseDown(ruler);
    expect(document.activeElement).toBe(dial());
    expect(dial().hasAttribute("data-pressed")).toBe(true);
    // another window took the focus: the input is still the page's active element
    fireEvent.blur(dial());
    expect(dial().hasAttribute("data-pressed")).toBe(true);
    fireEvent.keyDown(dial(), { key: "ArrowRight" });
    expect(dial().hasAttribute("data-pressed")).toBe(false);
    fireEvent.mouseDown(ruler);
    act(() => dial().blur());
    expect(dial().hasAttribute("data-pressed")).toBe(false);
  });

  it("a fit goes to the calendar, is not asked what it is for again, and sends its answers", async () => {
    render(<SessionBook slug="consultation" />);
    press("Brand campaign");
    keys("Home", "PageUp", "ArrowRight", "ArrowRight"); // $1,200, the minimum itself
    press(/^Next month/);
    press("Continue");
    expect(document.activeElement).toBe(heading("Pick a time"));
    await bookIt();
    expect(screen.queryByRole("group", { name: "What's it for?" })).toBeNull();
    press("Book the call");
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].answers).toEqual({ kind: "Brand campaign", budget: "$1,200", when: "Next month", month: monthPT() });
    expect(posts[0]).not.toHaveProperty("notes");
  });

  it("a budget under the kind's minimum gets the page for it, and the way back keeps the answers", () => {
    render(<SessionBook slug="consultation" />);
    press("Wedding");
    keys("Home");
    press(/^Later/);
    press("Continue");
    heading("Not a fit for a call yet");
    expect(screen.getByText(/^Weddings start at \$1,500 with me/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Book portraits" }).getAttribute("href")).toBe("/book/portraits");
    // the budget stays out of the URL
    expect(screen.getByRole("link", { name: "Write to me instead" }).getAttribute("href")).toBe("/contact/form");
    act(() => void window.dispatchEvent(new PopStateEvent("popstate", { state: null })));
    heading("The shoot");
    expect(dial().getAttribute("aria-valuetext")).toBe("$500");
  });

  it("the answers just given win over an older inquiry draft", () => {
    const nav = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload" } as unknown as PerformanceEntry]);
    sessionStorage.setItem("jg-commission", JSON.stringify({ k: 0, kinds: ["Editorial"], pick: {}, v: { name: "", email: "", org: "", msg: "" } }));
    const a = render(<SessionBook slug="consultation" />);
    press("Brand campaign");
    keys("Home");
    press(/^Later/);
    press("Continue");
    const link = screen.getByRole("link", { name: "Write to me instead" });
    link.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link);
    a.unmount();
    render(<CommissionForm />);
    expect(screen.getByRole("button", { name: /Brand campaign/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /Editorial/ }).getAttribute("aria-pressed")).toBe("false");
    nav.mockRestore();
    sessionStorage.clear();
  });

  it("Write to me instead fills in the inquiry form, once", () => {
    const a = render(<SessionBook slug="consultation" />);
    press("Brand campaign");
    keys("Home");
    press(/^Later/);
    press("Continue");
    const link = screen.getByRole("link", { name: "Write to me instead" });
    link.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link);
    a.unmount();
    const b = render(<CommissionForm />);
    expect(screen.getByRole("button", { name: /Brand campaign/ }).getAttribute("aria-pressed")).toBe("true");
    press("Continue");
    expect(screen.getByRole("button", { name: "Later this year" }).getAttribute("aria-pressed")).toBe("true");
    // the amount itself, on the same dial
    expect(dial().getAttribute("aria-valuetext")).toBe("$500");
    b.unmount();
    render(<CommissionForm />);
    expect(screen.getByRole("button", { name: /Brand campaign/ }).getAttribute("aria-pressed")).toBe("false");
  });

  it("a mouse drag moves the row of kinds and picks nothing, and a click still picks", () => {
    render(<SessionBook slug="consultation" />);
    const row = screen.getByRole("group", { name: "What are you planning?" }).querySelector<HTMLElement>(".cq-kinds")!;
    row.setPointerCapture = () => {};
    const card = within(row).getByRole("button", { name: "Editorial" });
    fireEvent.pointerDown(card, { pointerType: "mouse", button: 0, clientX: 300 });
    fireEvent.pointerMove(card, { pointerType: "mouse", buttons: 1, clientX: 180 });
    expect(row.scrollLeft).toBe(120);
    fireEvent.click(card, { detail: 1 });
    expect(card.getAttribute("aria-pressed")).toBe("false");
    fireEvent.pointerDown(card, { pointerType: "mouse", button: 0, clientX: 180 });
    fireEvent.click(card, { detail: 1 });
    expect(card.getAttribute("aria-pressed")).toBe("true");
  });

  it("portraits, headshots and grad are three cards before cover art, each to its own session with no more questions", () => {
    render(<SessionBook slug="consultation" />);
    const cards = within(screen.getByRole("group", { name: "What are you planning?" })).getAllByRole("button");
    expect(cards.map((c) => c.textContent).slice(-5)).toEqual(["Portraits", "Headshots", "Grad", "Cover art", "Wedding"]);
    for (const [card, name, href] of [
      ["Portraits", "Book portraits", "/book/portraits"],
      ["Headshots", "Book headshots", "/book/headshots"],
      ["Grad", "Book graduation", "/book/graduation"],
    ]) {
      press(card);
      expect(screen.queryByRole("slider")).toBeNull();
      expect(screen.getByRole("link", { name }).getAttribute("href")).toBe(href);
    }
  });
});

describe("with the flag off", () => {
  it("opens on the calendar, asks what it is for on the details step, and sends no answers", async () => {
    flag.on = false;
    render(<SessionBook slug="consultation" />);
    heading("Pick a time");
    expect(cover).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("list", { name: "Steps" }).textContent).not.toContain("The shoot");
    await bookIt();
    press("Weddings");
    press("Book the call");
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).not.toHaveProperty("answers");
    expect(posts[0].notes).toBe("For: Weddings");
  });
});
