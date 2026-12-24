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
const word = (k: string) => document.querySelector<HTMLElement>(`[data-w="${k}"]`)!;
const tap = (name: string | RegExp) =>
  fireEvent.click(within(document.querySelector<HTMLElement>(".pf-strip, .pf-asks")!).getByRole("button", { name }));
const send = () => document.querySelector<HTMLButtonElement>(".pf-bar [type=submit]")!;
const brief = () => JSON.parse(field("brief")!.value);
const said = () => document.querySelector(".pf .pf-say")!.textContent;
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
    expect(said()).toBe("I’d like a shoot somewhere, wearing something. A few looks, sometime.");
    fireEvent.click(send());
    expect(screen.getAllByRole("alert").map((x) => x.textContent)).toEqual([
      "Add your name",
      "That email does not look right",
      "Tell me what you have in mind",
    ]);
  });

  it("each answer fills its blank and opens the next, and the brief carries them all", async () => {
    show();
    fireEvent.click(word("session"));
    for (const o of [/^Portraits/, "In the city", "All black", "Two", "Flexible"]) tap(o);
    expect(said()).toBe("I’d like portraits in the city, wearing all black. Two looks, whenever works for you.");
    expect(brief()).toEqual({ session: "Portraits", place: "In the city", wear: "All black", looks: "Two", when: "Flexible" });
    expect(field("type")!.value).toBe("session");
    expect(field("detail")!.value).toBe("Portraits");
    expect(send().textContent).toContain("Send and pick a time");
    expect(document.querySelector(".pf-strip, .pf-asks")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(word("when")));
  });

  it("the words answer to the keyboard, and say what they are", () => {
    show();
    expect(word("place").getAttribute("aria-label")).toBe("Place: not picked");
    fireEvent.keyDown(word("place"), { key: "Enter" });
    expect(word("place").getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(word("place"), { key: " " });
    expect(word("place").getAttribute("aria-expanded")).toBe("false");
  });

  it("a session asks only its own questions, and drops answers that no longer fit", () => {
    show();
    fireEvent.click(word("session"));
    tap(/^Portraits/);
    tap("In the city");
    fireEvent.click(word("session"));
    tap(/^Weddings/);
    expect(brief()).toEqual({ session: "Weddings" });
    expect(word("place").getAttribute("aria-expanded")).toBe("true");
    tap("City hall");
    tap("Later on");
    expect(said()).toBe("I’d like wedding photos at city hall, later on.");
    expect(screen.queryByRole("button", { name: "Just send" })).toBeNull();
    expect(send().textContent).toContain("Send inquiry");
  });

  it("three looks point to a quote, a blank left alone stays open", () => {
    show("Portraits");
    fireEvent.click(word("looks"));
    tap("Three or more");
    expect(brief()).toEqual({ session: "Portraits", looks: "Three or more" });
    expect(word("place").className).toBe("w");
    expect(send().textContent).toContain("Send inquiry");
    expect(screen.getByText(/Portraits includes two looks/)).toBeTruthy();
  });

  it("a session the page brought is not an answer: the message is still asked for", () => {
    show("Portraits");
    expect(field("brief")).toBeNull();
    expect(field("detail")!.value).toBe("Portraits");
    expect(word("session").textContent).toBe("portraits");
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
    fireEvent.click(word("session"));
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

  it("a keyboard goes from a word into its answers, and Escape brings it back", async () => {
    show();
    fireEvent.keyDown(word("looks"), { key: "Enter" });
    await waitFor(() => expect(document.activeElement?.textContent).toBe("One"));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(word("looks")));
    expect(document.querySelector(".pf-strip, .pf-asks")).toBeNull();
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
    fireEvent.click(word("session"));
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
    fireEvent.click(word("session"));
    tap(/^Headshots/);
    you();
    await act(async () => fireEvent.click(send()));
    expect(await screen.findByText("I got it. Your name and email carry over to the booking.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Pick a time" }).getAttribute("href")).toBe("/book/headshots");
  });
});
