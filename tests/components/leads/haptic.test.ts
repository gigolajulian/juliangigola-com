import { afterEach, describe, expect, it, vi } from "vitest";
import { tick } from "@/lib/haptic";

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("the haptic tick", () => {
  it("vibrates 10 ms where navigator.vibrate exists, and makes no switch", () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal("navigator", { vibrate });
    tick();
    expect(vibrate).toHaveBeenCalledWith(10);
    expect(document.querySelector("input[switch]")).toBeNull();
  });

  it("else clicks a hidden switch's label, which no one can reach", () => {
    vi.stubGlobal("navigator", {});
    tick();
    const input = document.querySelector<HTMLInputElement>("input[switch]");
    expect(input).toBeTruthy();
    expect(input!.checked).toBe(true);
    expect(input!.getAttribute("aria-hidden")).toBe("true");
    expect(input!.tabIndex).toBe(-1);
    expect(input!.closest("label")?.getAttribute("aria-hidden")).toBe("true");
    expect(input!.closest("label")?.style.pointerEvents).toBe("none");
    expect(document.activeElement).not.toBe(input);
    tick();
    expect(document.querySelectorAll("input[switch]")).toHaveLength(1);
    expect(input!.checked).toBe(false);
  });

  it("fails silently when the click throws", () => {
    vi.stubGlobal("navigator", {});
    vi.spyOn(HTMLElement.prototype, "click").mockImplementation(() => {
      throw new Error("no");
    });
    expect(() => tick()).not.toThrow();
    vi.restoreAllMocks();
  });
});
