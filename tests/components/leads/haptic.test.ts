import { afterEach, describe, expect, it, vi } from "vitest";
import { hapticVariant, primeHaptic, setHapticVariant, tick } from "@/lib/haptic";

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, "", "/");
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

describe("primeHaptic", () => {
  it("puts the switch label in the page before any touch, with a real size and no display:none", () => {
    vi.stubGlobal("navigator", {});
    primeHaptic();
    const label = document.querySelector<HTMLLabelElement>("label")!;
    expect(label.querySelector("input[switch]")).toBeTruthy();
    expect(label.style.display).not.toBe("none");
    expect(label.style.width).toBe("24px");
    expect(label.style.height).toBe("24px");
    expect(label.style.clipPath).toBe("");
    expect(label.style.opacity).toBe("0");
    primeHaptic();
    expect(document.querySelectorAll("label")).toHaveLength(1);
  });

  it("makes nothing where navigator.vibrate exists", () => {
    vi.stubGlobal("navigator", { vibrate: vi.fn() });
    primeHaptic();
    expect(document.querySelector("label")).toBeNull();
  });
});

describe("the haptic variant", () => {
  it("defaults to 3", () => expect(hapticVariant()).toBe(3));

  it("reads what setHapticVariant stored", () => {
    setHapticVariant(2);
    expect(hapticVariant()).toBe(2);
  });

  it("takes ?haptic= over storage, and keeps it", () => {
    setHapticVariant(2);
    history.replaceState(null, "", "/?haptic=1");
    expect(hapticVariant()).toBe(1);
    history.replaceState(null, "", "/");
    expect(hapticVariant()).toBe(1);
  });

  it("ignores bad values, falling back to storage then 3", () => {
    history.replaceState(null, "", "/?haptic=7");
    expect(hapticVariant()).toBe(3);
    localStorage.setItem("jg-haptic", "9");
    expect(hapticVariant()).toBe(3);
    setHapticVariant(1);
    expect(hapticVariant()).toBe(1);
  });
});
