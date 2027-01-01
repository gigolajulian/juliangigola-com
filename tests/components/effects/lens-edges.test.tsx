import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LensEdges } from "@/components/effects/edges";
import { edgeRow, rush, sidesOf } from "@/components/effects/lens-edges";

describe("sidesOf", () => {
  it("leaves a row at its start plain on the left, and at its end plain on the right", () => {
    expect(sidesOf(0, 900)).toEqual([0, 1]);
    expect(sidesOf(900, 900)).toEqual([1, 0]);
    expect(sidesOf(400, 900)).toEqual([1, 1]);
  });
  it("leaves a row with nothing past either edge alone", () => {
    expect(sidesOf(0, 0)).toEqual([0, 0]);
  });
  it("stays within bounds when a phone pulls the row past its end", () => {
    expect(sidesOf(-60, 900)).toEqual([0, 1]);
    expect(sidesOf(960, 900)).toEqual([1, 0]);
  });
});

describe("rush", () => {
  it("is nothing at rest, so a photo lands sharp", () => expect(rush(0, 0, 1440)).toBe(0));
  it("is full a quarter of the way over, either way, and for a quick one", () => {
    expect(rush(360, 0, 1440)).toBe(1);
    expect(rush(-360, 0, 1440)).toBe(1);
    expect(rush(0, -2400, 1440)).toBe(1);
  });
});

describe("without WebGL", () => {
  it("leaves the row as it was", () => {
    const { container } = render(
      <LensEdges kind="strip">
        <div>
          <button type="button">one</button>
        </div>
      </LensEdges>,
    );
    const wrap = container.firstElementChild as HTMLElement;
    const row = wrap.firstElementChild as HTMLElement;
    edgeRow(wrap, row, "strip")();
    expect(wrap.querySelector("canvas")).toBeNull();
    expect(row.dataset.le).toBeUndefined();
  });
});

describe("reduced motion", () => {
  afterEach(() => vi.restoreAllMocks());
  it("never looks for the row", () => {
    vi.spyOn(window, "matchMedia").mockImplementation((q) => ({ matches: q.includes("reduce"), addEventListener() {}, removeEventListener() {} }) as never);
    const observe = vi.spyOn(IntersectionObserver.prototype, "observe");
    render(
      <LensEdges kind="kinds">
        <div />
      </LensEdges>,
    );
    expect(observe).not.toHaveBeenCalled();
  });
});
