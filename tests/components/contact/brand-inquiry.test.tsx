import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

/* /brand-inquiry's form: idle, errors and thanks. The action is a stand-in, so nothing is stored or mailed. */

const act = vi.hoisted(() => ({ submitEnquiry: vi.fn() }));
vi.mock("@/lib/leads/enquiry-action", () => act);

import { BrandInquiry } from "@/components/contact/brand-inquiry";

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`)), { target: { value } });
const fill = () => {
  type("Name", "Ana Reyes");
  type("Email", "ana@acme.studio");
  type("Company", "Acme Studio");
  type("What the campaign is", "A spring lookbook.");
  type("Timeline", "April 2027");
};
const send = () => fireEvent.click(screen.getByRole("button", { name: "Send inquiry" }));
const dial = () => screen.getByRole("slider", { name: "Budget" });
const posted = () => act.submitEnquiry.mock.calls[0][1] as FormData;

beforeEach(() => {
  act.submitEnquiry.mockReset();
  act.submitEnquiry.mockResolvedValue({ status: "sent", message: "Thanks. Your note came in." });
});

describe("BrandInquiry", () => {
  it("idle: the heading, the fields, the budget dial and the honeypot", () => {
    render(<BrandInquiry />);
    expect(screen.getByRole("heading", { level: 1, name: "Brand campaign inquiry" })).toBeTruthy();
    for (const l of ["Name", "Email", "Company", "Your role", "What the campaign is", "Timeline", "Anything else"]) expect(screen.getByLabelText(new RegExp(`^${l}`))).toBeTruthy();
    expect(screen.getAllByRole("button", { pressed: false }).map((b) => b.textContent)).toEqual(["Not sure yet"]);
    expect(dial().getAttribute("aria-valuetext")).toBe("Not set");
    expect(document.querySelector("input[name=company]")?.hasAttribute("hidden")).toBe(true);
    expect(document.querySelector<HTMLInputElement>("input[name=form]")?.value).toBe("brand");
    expect(document.querySelector<HTMLInputElement>("input[name=type]")?.value).toBe("campaign");
  });

  it("an empty send names the five required fields and posts nothing", () => {
    render(<BrandInquiry />);
    send();
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([
      "Add your name",
      "That email does not look right",
      "Add your company",
      "Tell me what you have in mind",
      "Add a timeline",
    ]);
    expect(document.activeElement?.id).toBe("f-name");
    expect(act.submitEnquiry).not.toHaveBeenCalled();
  });

  it("role, budget and the extra message are not required, and an untouched dial sends no budget", async () => {
    render(<BrandInquiry />);
    fill();
    send();
    expect(screen.queryAllByRole("alert")).toEqual([]);
    await waitFor(() => expect(act.submitEnquiry).toHaveBeenCalled());
    expect(posted().getAll("budget")).toEqual([""]);
  });

  it("Not sure yet is sent as said, and a second press takes it back", async () => {
    render(<BrandInquiry />);
    fill();
    const unsure = screen.getByRole("button", { name: "Not sure yet" });
    const budget = () => document.querySelector<HTMLInputElement>("input[name=budget]")!.value;
    fireEvent.click(unsure);
    fireEvent.click(unsure);
    expect(budget()).toBe("");
    fireEvent.click(unsure);
    send();
    await waitFor(() => expect(act.submitEnquiry).toHaveBeenCalled());
    expect(posted().get("budget")).toBe("Not sure yet");
  });

  it("posts the brand fields, with the picked budget, and then says thanks", async () => {
    render(<BrandInquiry />);
    fill();
    fireEvent.keyDown(dial(), { key: "End" });
    send();
    await waitFor(() => expect(act.submitEnquiry).toHaveBeenCalled());
    const data = posted();
    expect(Object.fromEntries(["form", "type", "name", "email", "org", "campaign", "timeline", "budget"].map((k) => [k, data.get(k)]))).toEqual({
      form: "brand",
      type: "campaign",
      name: "Ana Reyes",
      email: "ana@acme.studio",
      org: "Acme Studio",
      campaign: "A spring lookbook.",
      timeline: "April 2027",
      budget: "$50,000+",
    });
    await screen.findByText("Sent.");
    expect(screen.getByText(/Thanks, Ana\. I read every brief myself and will reply with an approach and a quote\./)).toBeTruthy();
    expect(screen.getByText("Acme Studio, April 2027, $50,000+.")).toBeTruthy();
    expect(screen.getByText("A note confirming this is on its way to ana@acme.studio.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "See the work" })).toBeTruthy();
  });

  it("shows what the server could not take, with the mail-app way round, and keeps what was typed", async () => {
    act.submitEnquiry.mockResolvedValue({
      status: "error",
      message: "That has been sent. If you have something to add, you can write again in 5 minutes, or use the email link below any time.",
      mailto: "mailto:contact@juliangigola.com?subject=campaign",
    });
    render(<BrandInquiry />);
    fill();
    send();
    const note = await screen.findByText(/write again in 5 minutes/);
    expect(note.querySelector("a")?.getAttribute("href")).toMatch(/^mailto:contact@/);
    expect((screen.getByLabelText(/^Company/) as HTMLInputElement).value).toBe("Acme Studio");
    expect(screen.queryByText("Sent.")).toBeNull();
  });
});
