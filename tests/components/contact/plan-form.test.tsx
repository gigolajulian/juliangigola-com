import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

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

const show = (from = "") => render(<PlanForm from={from} call={<p>Book a consultation</p>} />);
const field = (name: string) => document.querySelector<HTMLInputElement>(`.pf-form [name=${name}]`);
const tap = (name: string | RegExp) =>
  fireEvent.click(within(document.querySelector<HTMLElement>(".pf-ask")!).getByRole("button", { name }));
const send = () => document.querySelector<HTMLButtonElement>(".pf-bar [type=submit]")!;
const brief = () => JSON.parse(field("brief")!.value);

beforeEach(() => submitEnquiry.mockReset().mockResolvedValue({ status: "sent" }));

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

  it("each answer opens the next question, and the brief carries them all", () => {
    show();
    for (const o of [/^Portraits/, "In the city", "All black", "Two", "Flexible"]) tap(o);
    expect(brief()).toEqual({ session: "Portraits", place: "In the city", wear: "All black", looks: "Two", when: "Flexible", link: "" });
    expect(field("type")!.value).toBe("session");
    expect(field("detail")!.value).toBe("Portraits");
    expect(send().textContent).toContain("Send and pick a time");
    expect(document.activeElement?.textContent).toBe("What happens next?");
  });

  it("a session asks only its own questions, and drops answers that no longer fit", () => {
    show();
    tap(/^Portraits/);
    tap("In the city");
    fireEvent.click(screen.getByRole("button", { name: /^Session/ }));
    tap(/^Weddings/);
    expect(brief()).toEqual({ session: "Weddings", link: "" });
    expect(screen.getByRole("heading", { name: "Where is the wedding?" })).toBeTruthy();
    tap("City hall");
    tap("Later on");
    expect(screen.queryByRole("button", { name: /^Book a session/ })).toBeNull();
    expect(send().textContent).toContain("Send inquiry");
  });

  it("three looks point to a quote, a skipped question stays open", () => {
    show("Portraits");
    tap("Skip");
    tap("Skip");
    tap("Three or more");
    tap("Skip");
    expect(brief()).toEqual({ session: "Portraits", looks: "Three or more", link: "" });
    expect(send().textContent).toContain("Send inquiry");
    expect(screen.getByText(/Portraits includes two looks/)).toBeTruthy();
  });

  it("a session the page brought is not an answer: the message is still asked for", () => {
    show("Portraits");
    expect(field("brief")).toBeNull();
    expect(field("detail")!.value).toBe("Portraits");
    expect(send().textContent).toContain("Send note");
    fireEvent.click(send());
    expect(screen.getByText("Tell me what you have in mind")).toBeTruthy();
  });

  it("Enter in the links field does not send", () => {
    show();
    tap(/^Portraits/);
    expect(fireEvent.keyDown(field("link")!, { key: "Enter" })).toBe(false);
  });

  it("skipping the last question with only photos picked keeps the focus in the form", () => {
    show();
    fireEvent.click(document.querySelector(".pf-wall button")!);
    for (let i = 0; i < 5; i++) tap("Skip");
    expect(document.activeElement?.className).toContain("pf-ans");
  });

  it("takes eight photos and no more", () => {
    show();
    const wall = [...document.querySelectorAll<HTMLButtonElement>(".pf-wall button")];
    wall.slice(0, 9).forEach((b) => fireEvent.click(b));
    expect(field("picks")!.value.split("\n")).toHaveLength(8);
    expect(wall[9].disabled).toBe(true);
  });

  it("posts once, with the brief and no message", async () => {
    show();
    tap(/^Headshots/);
    fireEvent.change(field("name")!, { target: { value: "Noor Vale" } });
    fireEvent.change(field("email")!, { target: { value: "noor@example.com" } });
    await act(async () => fireEvent.click(send()));
    expect(submitEnquiry).toHaveBeenCalledTimes(1);
    const data = submitEnquiry.mock.calls[0][1] as FormData;
    expect(JSON.parse(String(data.get("brief"))).session).toBe("Headshots");
    expect(data.get("message")).toBe("");
    expect(await screen.findByText("I have your brief. I’ll reply with a quote.")).toBeTruthy();
  });
});
