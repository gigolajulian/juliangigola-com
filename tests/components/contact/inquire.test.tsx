import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("@/lib/leads/enquiry-action", () => ({ submitEnquiry: vi.fn() }));
vi.stubGlobal(
  "fetch",
  vi.fn(() => Promise.reject(new Error("offline"))),
);
// ReferencePicks and the steps rail touch these; jsdom has none of them.
Element.prototype.scrollTo = () => {};
Element.prototype.scrollIntoView ??= () => {};
const emptyFiles = () => Object.assign(document.createElement("input"), { type: "file" }).files;
vi.stubGlobal(
  "DataTransfer",
  class {
    items = { add() {} };
    files = emptyFiles();
  },
);

import { CommissionForm, Contact } from "@/components/contact/inquire";

describe("Contact", () => {
  it("renders the note and the call card", () => {
    render(<Contact />);
    expect(screen.getByRole("heading", { level: 1, name: "Get in touch" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Book a consultation" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Schedule a call" }).getAttribute("href")).toBe("/book/consultation");
    expect(screen.getByRole("link", { name: "Brand campaign inquiry" }).getAttribute("href")).toBe("/brand-inquiry");
  });

  it("an empty note shows its errors instead of sending", () => {
    render(<Contact />);
    fireEvent.click(screen.getByRole("button", { name: "Send note" }));
    const alerts = screen.getAllByRole("alert").map((a) => a.textContent);
    expect(alerts).toContain("Add your name");
    expect(alerts).toContain("Add your email");
  });
});

describe("Contact from a service page (ds, S2)", () => {
  const type = () => document.querySelector<HTMLInputElement>("input[name=type]")!.value;
  it("labels the note with the session, and Other takes the label off", () => {
    document.documentElement.dataset.ds = "";
    history.replaceState(null, "", "/contact?from=Portraits");
    try {
      render(<Contact />);
      expect(type()).toBe("session");
      expect(document.querySelector<HTMLInputElement>("input[name=detail]")!.value).toBe("Portraits");
      expect(document.querySelector(".ds-eye")!.textContent).toBe("Contact · from Portraits");
      fireEvent.click(within(screen.getByRole("group", { name: "What it is about" })).getByRole("button", { name: "Other" }));
      expect(type()).toBe("other");
      expect(document.querySelector("input[name=detail]")).toBeNull();
    } finally {
      delete document.documentElement.dataset.ds;
      history.replaceState(null, "", "/");
    }
  });
  it("without the flag the note stays unlabeled", () => {
    history.replaceState(null, "", "/contact?from=Portraits");
    render(<Contact />);
    expect(type()).toBe("other");
    history.replaceState(null, "", "/");
  });
});

describe("CommissionForm", () => {
  it("starts on the Project step", () => {
    render(<CommissionForm />);
    expect(screen.getByRole("list", { name: "Steps" }).querySelector('[aria-current="step"]')?.textContent).toContain("Project");
    expect(screen.getByRole("button", { name: "Continue" })).toBeTruthy();
  });

  it("shows the picks on the button's right, and Back is there from the second step", () => {
    render(<CommissionForm />);
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Editorial" }));
    fireEvent.click(screen.getByRole("button", { name: "Cover art" }));
    expect(document.querySelector(".cw-pick")?.textContent).toBe("Editorial +1");
    fireEvent.click(document.querySelector<HTMLElement>(".cw-go")!);
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
    expect(document.querySelector(".cw-pick")).toBeNull();
  });

  const dial = () => screen.getByRole("slider", { name: "Budget" });
  const said = () => dial().getAttribute("aria-valuetext");
  const next = () => fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  const detail = () => document.querySelector<HTMLInputElement>("input[name=detail]")?.value;

  it("asks the budget on the dial, sends what it says, and nothing until it is set", () => {
    render(<CommissionForm />);
    fireEvent.click(screen.getByRole("button", { name: /^Editorial/ }));
    next();
    expect(said()).toBe("Not set");
    expect(detail()).toBe("Editorial");
    fireEvent.keyDown(dial(), { key: "End" });
    fireEvent.click(screen.getByRole("button", { name: "Flexible" }));
    expect(detail()).toBe("Editorial · Flexible · $50,000+");
    // on to the next step and back: the dial still holds it
    next();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(said()).toBe("$50,000+");
    fireEvent.click(screen.getByRole("button", { name: "Not sure yet" }));
    expect(detail()).toBe("Editorial · Flexible · Not sure yet");
    fireEvent.click(screen.getByRole("button", { name: "Not sure yet" }));
    expect(detail()).toBe("Editorial · Flexible");
  });

  it.each([
    ["$7,500", "$7,500", "Editorial · Flexible · $7,500"],
    ["Not sure yet", "Not sure yet", "Editorial · Flexible · Not sure yet"],
    ["$2k to $5k", "Not set", "Editorial · Flexible"], // a range, from before the dial
  ])("a draft with the budget %s comes back through a reload", (budget, shown, sent) => {
    const nav = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload" } as unknown as PerformanceEntry]);
    const v = { place: "Oakland", name: "", email: "", org: "", msg: "" };
    sessionStorage.setItem("jg-commission", JSON.stringify({ k: 2, kinds: ["Editorial"], pick: { when: "Flexible", budget }, v }));
    render(<CommissionForm />);
    expect(said()).toBe(shown);
    expect(detail()).toBe(`${sent} · Oakland`);
    nav.mockRestore();
    sessionStorage.clear();
  });
});
