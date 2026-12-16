import { afterEach, describe, expect, it, vi } from "vitest";
import { iosVersion, primeHaptic, switchTick, tick } from "@/lib/haptic";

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

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";

describe("iosVersion", () => {
  it("reads OS 18_2 as 18.2", () => expect(iosVersion(IPHONE)).toBe("18.2"));
  it("is null for an iPad with a Mac user agent, Android and nothing", () => {
    expect(iosVersion(IPAD_DESKTOP)).toBeNull();
    expect(iosVersion("Mozilla/5.0 (Linux; Android 14; Pixel 8)")).toBeNull();
    expect(iosVersion("")).toBeNull();
  });
});

describe("switchTick's result", () => {
  it("says the label was there, the click was sent and the switch flipped", () => {
    vi.stubGlobal("navigator", { userAgent: IPHONE, userActivation: { isActive: true } });
    const r = switchTick();
    expect(r).toMatchObject({ label: true, clicked: true, checkedFlipped: true, vibrate: false, ios: "18.2", activation: true });
    expect(typeof r.switchSupported).toBe("boolean");
    expect(switchTick().checkedFlipped).toBe(true);
  });

  it("reports vibrate, no iOS and no activation elsewhere", () => {
    vi.stubGlobal("navigator", { userAgent: IPAD_DESKTOP, vibrate: () => true });
    expect(switchTick()).toMatchObject({ vibrate: true, ios: null, activation: false });
  });

  it("says the click was not sent when it throws", () => {
    vi.stubGlobal("navigator", {});
    vi.spyOn(HTMLElement.prototype, "click").mockImplementation(() => {
      throw new Error("no");
    });
    expect(switchTick()).toMatchObject({ label: true, clicked: false, checkedFlipped: false });
    vi.restoreAllMocks();
  });
});
