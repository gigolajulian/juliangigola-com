import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { GalleryKind } from "@/components/proofs/desk-comp";

describe("GalleryKind", () => {
  it("shows no comp card fields on a standard gallery", () => {
    render(<GalleryKind p={{}} act={vi.fn(async () => {})} />);
    expect(screen.queryByLabelText("Name on the card")).toBeNull();
  });

  it("saves the comp card's words on a digitals gallery", async () => {
    const act = vi.fn(async () => {});
    render(<GalleryKind p={{ kind: "digitals" }} act={act} />);
    fireEvent.change(screen.getByLabelText("Name on the card"), { target: { value: "Ana Ruiz" } });
    fireEvent.change(screen.getAllByLabelText(/^Value/)[0], { target: { value: "5′8″" } });
    fireEvent.click(await screen.findByRole("button", { name: "Save comp card" }));
    const body = (act.mock.calls[0] as unknown[])[0] as { comp: { name: string; stats: [string, string][] } };
    expect(body.comp.name).toBe("Ana Ruiz");
    expect(body.comp.stats[0]).toEqual(["Height", "5′8″"]);
  });
});
