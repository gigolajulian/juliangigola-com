import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { About, Age, joinParts, Next } from "@/components/leads/row";
import { lead } from "./leads-fixtures";

describe("row", () => {
  it("joins only the parts there are", () => {
    expect(joinParts(["Consultation", null, "", "Call booked", undefined, false])).toBe("Consultation · Call booked");
    render(<About>{joinParts(["Portraits", "Quoted"])}</About>);
    expect(screen.getByText("Portraits · Quoted")).toBeTruthy();
  });

  it("puts stuck money ahead of the next step", () => {
    render(<Next l={lead("a", { flags: ["stuck"] } as never)} />);
    expect(screen.getByText(/Deposit stuck/)).toBeTruthy();
    expect(screen.queryByText(/Refund or rebook/)).toBeNull();
  });

  it("shows Reply on a fresh inquiry", () => {
    render(<Next l={lead("a")} />);
    expect(screen.getByText("Reply →")).toBeTruthy();
  });

  it("marks the row with its lead for the LEADS app's right-click Status menu", () => {
    const { container } = render(<Age l={lead("a", { stage: "Quoted" } as never)} />);
    const mark = container.querySelector<HTMLElement>("[data-lead-id]")!;
    expect(mark.dataset.leadId).toBe("a");
    expect(mark.dataset.leadStage).toBe("Quoted");
    expect(mark.dataset.leadStages!.split("|")).toContain("Lost");
  });

  it("shows a late lead as red text, not a badge", () => {
    const old = new Date(Date.now() - 3 * 864e5).toISOString();
    render(<Age l={lead("a", { stage: "Inquiry", stageAt: old, lastAt: old } as never)} />);
    expect(screen.getByText("3 d late")).toBeTruthy();
  });
});
