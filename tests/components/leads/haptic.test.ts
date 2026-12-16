import { afterEach, describe, expect, it, vi } from "vitest";
import { audioTick, hapticVariant, iosVersion, primeHaptic, setHapticVariant, switchTick, tick } from "@/lib/haptic";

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
  it("defaults to 2", () => expect(hapticVariant()).toBe(2));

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

  it("accepts 4 and 5, from the query and from storage", () => {
    history.replaceState(null, "", "/?haptic=4");
    expect(hapticVariant()).toBe(4);
    history.replaceState(null, "", "/");
    setHapticVariant(5);
    expect(hapticVariant()).toBe(5);
  });

  it("ignores bad values, falling back to storage then 2", () => {
    history.replaceState(null, "", "/?haptic=7");
    expect(hapticVariant()).toBe(2);
    history.replaceState(null, "", "/?haptic=0");
    expect(hapticVariant()).toBe(2);
    localStorage.setItem("jg-haptic", "9");
    expect(hapticVariant()).toBe(2);
    setHapticVariant(1);
    expect(hapticVariant()).toBe(1);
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

describe("audioTick", () => {
  function fakeAudio(state = "running") {
    const o = { frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    const g = { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
    const ctx = { state, currentTime: 1, destination: {}, resume: vi.fn(() => Promise.resolve()), createOscillator: () => o, createGain: () => g, createBuffer: vi.fn(), createBufferSource: vi.fn() };
    const Ctor = vi.fn(function () {
      return ctx;
    });
    return { ctx, o, g, Ctor };
  }

  it("plays a short 1.8 kHz click with a peak gain of about 0.08, on one shared context", async () => {
    vi.resetModules();
    const { ctx, o, g, Ctor } = fakeAudio();
    vi.stubGlobal("AudioContext", Ctor);
    const mod = await import("@/lib/haptic");
    expect(mod.audioTick()).toBe("running");
    mod.audioTick();
    expect(Ctor).toHaveBeenCalledTimes(1);
    expect(o.frequency.value).toBe(1800);
    expect(o.start).toHaveBeenCalledWith(1);
    expect(o.stop.mock.calls[0][0] - 1).toBeLessThan(0.02);
    expect(g.gain.exponentialRampToValueAtTime.mock.calls[0][0]).toBe(0.08);
    expect(ctx.resume).not.toHaveBeenCalled();
  });

  it("resumes a suspended context", async () => {
    vi.resetModules();
    const { ctx, Ctor } = fakeAudio("suspended");
    vi.stubGlobal("AudioContext", Ctor);
    const mod = await import("@/lib/haptic");
    expect(mod.audioTick()).toBe("suspended");
    expect(ctx.resume).toHaveBeenCalled();
  });

  it("returns null with no audio, and never throws", () => {
    vi.stubGlobal("AudioContext", undefined);
    expect(() => audioTick()).not.toThrow();
  });

  it("primeHaptic unlocks the context on the first pointerdown, once", async () => {
    vi.resetModules();
    const { ctx, Ctor } = fakeAudio("suspended");
    vi.stubGlobal("AudioContext", Ctor);
    vi.stubGlobal("navigator", {});
    const mod = await import("@/lib/haptic");
    mod.primeHaptic();
    mod.primeHaptic();
    expect(ctx.resume).not.toHaveBeenCalled();
    document.dispatchEvent(new Event("pointerdown"));
    expect(ctx.resume).toHaveBeenCalled();
    const n = ctx.resume.mock.calls.length;
    document.dispatchEvent(new Event("pointerdown"));
    expect(ctx.resume).toHaveBeenCalledTimes(n);
  });
});
