import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const submitEnquiry = vi.hoisted(() => vi.fn());
vi.mock("@/lib/leads/enquiry-action", () => ({ submitEnquiry }));
Element.prototype.scrollTo = () => {};
vi.stubGlobal("scrollTo", () => {});
const emptyFiles = () => Object.assign(document.createElement("input"), { type: "file" }).files;
vi.stubGlobal(
  "DataTransfer",
  class {
    items = { add() {} };
    files = emptyFiles();
  },
);

import { PlanForm } from "@/components/contact/plan-form";
import { FIRST_WALL } from "@/lib/leads/plan-frames";

const show = (from = "") => render(<PlanForm from={from} />);
const field = (name: string) => document.querySelector<HTMLInputElement>(`.pf [name=${name}]`);
const line = (k: string) => document.querySelector<HTMLElement>(`[data-w="${k}"]`)!;
const tap = (name: string | RegExp) =>
  fireEvent.click(within(document.querySelector<HTMLElement>(".pf-ops")!).getByRole("button", { name }));
const send = () => document.querySelector<HTMLButtonElement>(".pf-bar [type=submit]")!;
const brief = () => JSON.parse(field("brief")!.value);
const pick = (name: RegExp) => fireEvent.click(within(document.querySelector<HTMLElement>(".pf-ti")!).getByRole("button", { name }));
const you = () => {
  fireEvent.change(field("name")!, { target: { value: "Noor Vale" } });
  fireEvent.change(field("email")!, { target: { value: "noor@example.com" } });
};

let page = 0;
beforeEach(() => {
  submitEnquiry.mockReset().mockResolvedValue({ status: "sent" });
  history.replaceState(null, "", `/contact-${page++}`); // the picks are kept per page, so each test gets its own
});

describe("PlanForm", () => {
  it("untouched, it is the simple note: no brief posted, message required", () => {
    show();
    expect(field("brief")).toBeNull();
    expect(field("type")!.value).toBe("other");
    fireEvent.click(send());
    expect(screen.getAllByRole("alert").map((x) => x.textContent)).toEqual([
      "Add your name",
      "That email does not look right",
      "Tell me what you have in mind",
    ]);
  });

  it("each answer fills its line and opens the next, and the brief carries them all", async () => {
    show();
    fireEvent.click(line("session"));
    for (const o of [/^Portraits/, "In the city", "All black", "Two", "Flexible"]) tap(o);
    expect(line("place").textContent).toContain("In the city");
    expect(brief()).toEqual({ session: "Portraits", place: "In the city", wear: "All black", looks: "Two", when: "Flexible" });
    expect(field("type")!.value).toBe("session");
    expect(field("detail")!.value).toBe("Portraits");
    expect(send().textContent).toContain("Send and pick a time");
    expect(document.querySelector(".pf-ops")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(line("when")));
  });

  it("a line opens and closes, and says what it is", () => {
    show();
    expect(line("place").textContent).toBe("LocationAdd");
    fireEvent.click(line("place"));
    expect(line("place").getAttribute("aria-expanded")).toBe("true");
    expect(line("place").textContent).toBe("LocationSkip");
    fireEvent.click(line("place"));
    expect(line("place").getAttribute("aria-expanded")).toBe("false");
  });

  it("a session picked at the top fills the form and opens its next question", async () => {
    show();
    pick(/^Headshots/);
    expect(brief()).toEqual({ session: "Headshots" });
    expect(line("place").getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(line("place")));
    pick(/^Studio digitals/);
    expect(line("place")).toBeNull();
    expect(line("when").getAttribute("aria-expanded")).toBe("true");
  });

  it("shows the photo of the title they are on, one at a time", () => {
    show();
    const lit = () => [...document.querySelectorAll(".pf-faces > span")].findIndex((x) => x.className === "lit");
    expect(lit()).toBe(0);
    fireEvent.focus(within(document.querySelector<HTMLElement>(".pf-ti")!).getByRole("button", { name: /^Weddings/ }));
    expect(lit()).toBe(5);
    expect(document.querySelectorAll(".pf-ti .lit")).toHaveLength(1);
  });

  it("an artist presskit is quoted, and lands in the inbox as one", () => {
    show();
    pick(/^Artist presskit/);
    expect(field("type")!.value).toBe("presskit");
    expect(screen.queryByRole("button", { name: "Just send" })).toBeNull();
    expect(send().textContent).toContain("Send inquiry");
    expect(screen.getByText("Artist presskits are by quote.")).toBeTruthy();
  });

  it("a consultation asks nothing more and leads to the call's calendar", async () => {
    show();
    pick(/^Consultation/);
    expect(document.querySelectorAll("[data-w]")).toHaveLength(1);
    expect(send().textContent).toContain("Pick a time");
    you();
    await act(async () => fireEvent.click(send()));
    expect((await screen.findByRole("link", { name: "Pick a time" })).getAttribute("href")).toBe("/book/consultation");
  });

  it("Just write to me goes to the message", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Just write to me" }));
    expect(document.activeElement).toBe(field("message"));
    expect(field("brief")).toBeNull();
  });

  it("the opening links art directors to the commission inquiry", () => {
    show();
    expect(screen.getByRole("link", { name: "Start a commission" }).getAttribute("href")).toBe("/contact/form");
  });

  it("on a phone, Just write to me waits for the keyboard, then lifts the message above it", () => {
    const seen = Object.assign(new EventTarget(), { height: innerHeight });
    const to = vi.fn();
    vi.stubGlobal("visualViewport", seen);
    vi.stubGlobal("scrollTo", to);
    const media = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} })) as never;
    try {
      show();
      field("message")!.getBoundingClientRect = () => ({ top: 500, bottom: 560 }) as DOMRect;
      fireEvent.click(screen.getByRole("button", { name: "Just write to me" }));
      expect(to).not.toHaveBeenCalled();
      seen.height = 380;
      seen.dispatchEvent(new Event("resize"));
      expect(to).toHaveBeenCalledExactlyOnceWith({ top: 560 + 24 - 380, behavior: "instant" });
    } finally {
      window.matchMedia = media;
      vi.stubGlobal("visualViewport", undefined);
      vi.stubGlobal("scrollTo", () => {});
    }
  });

  it("a session asks only its own questions, and drops answers that no longer fit", () => {
    show();
    fireEvent.click(line("session"));
    tap(/^Portraits/);
    tap("In the city");
    fireEvent.click(line("session"));
    tap(/^Weddings/);
    expect(brief()).toEqual({ session: "Weddings" });
    expect(line("place").getAttribute("aria-expanded")).toBe("true");
    tap("City hall");
    tap("Later on");
    expect(brief()).toEqual({ session: "Weddings", place: "City hall", when: "Later on" });
    expect(screen.queryByRole("button", { name: "Just send" })).toBeNull();
    expect(send().textContent).toContain("Send inquiry");
  });

  it("three looks point to a quote, a line left alone stays empty", () => {
    show("Portraits");
    fireEvent.click(line("looks"));
    tap("Three or more");
    expect(brief()).toEqual({ session: "Portraits", looks: "Three or more" });
    expect(line("place").textContent).toBe("LocationSkip"); // next in line, still unanswered
    expect(send().textContent).toContain("Send inquiry");
    expect(screen.getByText(/Portraits includes two looks/)).toBeTruthy();
  });

  it("a session the page brought is not an answer: the message is still asked for", () => {
    show("Portraits");
    expect(field("brief")).toBeNull();
    expect(field("detail")!.value).toBe("Portraits");
    expect(line("session").textContent).toContain("Portraits");
    expect(send().textContent).toContain("Send note");
    fireEvent.click(send());
    expect(screen.getByText("Tell me what you have in mind")).toBeTruthy();
  });

  it("takes eight photos and no more, and the tray gives them back", () => {
    show();
    const at = (i: number) => document.querySelector<HTMLButtonElement>(`[data-i="${i}"]`)!;
    for (let i = 0; i < 9; i++) fireEvent.click(at(i));
    expect(field("picks")!.value.split("\n")).toHaveLength(8);
    expect(at(9).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Remove picked photo 1" }));
    expect(field("picks")!.value.split("\n")).toHaveLength(7);
    expect(at(9).disabled).toBe(false);
  });

  it("leaving for another page and coming back keeps the draft, but not after Sent", async () => {
    const first = show();
    fireEvent.click(line("session"));
    tap(/^Headshots/);
    you();
    first.unmount();
    const again = show();
    expect(field("name")!.value).toBe("Noor Vale");
    expect(brief()).toEqual({ session: "Headshots" });
    await act(async () => fireEvent.click(send()));
    await screen.findByText(/carry over to the booking/);
    again.unmount();
    show();
    expect(field("name")!.value).toBe("");
    expect(field("brief")).toBeNull();
  });

  it("photos picked while uploads are being prepared count against the eight", async () => {
    show();
    const files = Array.from({ length: 5 }, (_, i) => new File(["x"], `${i}.heic`, { type: "image/heic" }));
    URL.createObjectURL = (f) => `blob:${(f as File).name}`;
    fireEvent.change(document.querySelector(".pf-up input")!, { target: { files } });
    for (let i = 0; i < 6; i++) fireEvent.click(document.querySelector(`[data-i="${i}"]`)!);
    await waitFor(() => expect(document.querySelectorAll(".pf-tray button")).toHaveLength(8));
  });

  it("a keyboard goes from a line into its answers, and Escape brings it back", async () => {
    show();
    fireEvent.click(line("looks")); // no pointer behind it: detail is 0
    await waitFor(() => expect(document.activeElement?.textContent).toBe("One"));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(line("looks")));
    expect(document.querySelector(".pf-ops")).toBeNull();
  });

  it("a tap on a photo that is leaving keeps that photo, not the one coming in", () => {
    show();
    const at = (i: number) => document.querySelector<HTMLButtonElement>(`[data-i="${i}"]`)!;
    fireEvent.click(at(3));
    expect(at(0).querySelector(".old")).toBeTruthy();
    fireEvent.click(at(0));
    expect(field("picks")!.value.split("\n")).toEqual([FIRST_WALL[3], FIRST_WALL[0]]);
    expect(at(0).querySelector(".old")).toBeNull();
  });

  it("posts once, with the brief and no message", async () => {
    show();
    fireEvent.click(line("session"));
    tap(/^Headshots/);
    you();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Just send" })));
    expect(submitEnquiry).toHaveBeenCalledTimes(1);
    const data = submitEnquiry.mock.calls[0][1] as FormData;
    expect(JSON.parse(String(data.get("brief"))).session).toBe("Headshots");
    expect(data.get("message")).toBe("");
    expect(await screen.findByText("I got it. I’ll reply with a quote.")).toBeTruthy();
  });

  it("Send and pick a time leads to that session's booking", async () => {
    show();
    fireEvent.click(line("session"));
    tap(/^Headshots/);
    you();
    await act(async () => fireEvent.click(send()));
    expect(await screen.findByText("I got it. Your name and email carry over to the booking.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Pick a time" }).getAttribute("href")).toBe("/book/headshots");
  });
});
