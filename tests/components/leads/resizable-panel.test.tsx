import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { panelMax, ResizablePanel } from "@/components/leads/resizable-panel";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const desk = () =>
  render(
    <Layout
      content={<LayoutContent>list</LayoutContent>}
      end={
        <ResizablePanel id="list" width={400} label="Open lead">
          lead
        </ResizablePanel>
      }
    />,
  );

describe("ResizablePanel", () => {
  it("leaves the column beside it 280 px and never goes under 320", () => {
    expect(panelMax(1200)).toBe(919);
    expect(panelMax(500)).toBe(320);
  });

  it("steps 24 px on the arrows, resets on double-click and remembers the width", () => {
    desk();
    const bar = screen.getByRole("separator", { name: "Resize open lead panel" });
    expect(bar.getAttribute("aria-orientation")).toBe("vertical");
    expect(bar.getAttribute("aria-valuenow")).toBe("400");
    fireEvent.keyDown(bar, { key: "ArrowLeft" });
    expect(bar.getAttribute("aria-valuenow")).toBe("424");
    fireEvent.keyDown(bar, { key: "ArrowRight" });
    fireEvent.keyDown(bar, { key: "ArrowRight" });
    expect(bar.getAttribute("aria-valuenow")).toBe("376");
    expect(localStorage.getItem("astryx-resizable:leads-panel:list")).toContain("376");
    fireEvent.doubleClick(bar);
    expect(bar.getAttribute("aria-valuenow")).toBe("400");
  });
});

describe("ResizablePanel restore", () => {
  it("opens at the saved width on its first render", () => {
    localStorage.setItem("astryx-resizable:leads-panel:list", JSON.stringify({ size: 520, isCollapsed: false }));
    desk();
    expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe("520");
  });
});
