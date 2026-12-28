import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LogoSteps } from "@/components/home/logo-steps";

let calm = false;
let anims: { cancel: () => void; finish: () => void }[] = [];

beforeEach(() => {
  calm = false;
  anims = [];
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: calm, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.cb([{ isIntersecting: true }]);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
  Element.prototype.animate = function () {
    let finish = () => {};
    let cancel = () => {};
    const finished = new Promise<void>((res, rej) => {
      finish = res;
      cancel = () => rej(new Error("cancelled"));
    });
    finished.catch(() => {});
    const a = { finished, finish, cancel };
    anims.push(a);
    return a as never;
  };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (Element.prototype as { animate?: unknown }).animate;
});

const setup = () => {
  const r = render(
    <LogoSteps>
      <a href="#a">A</a>
      <a href="#b">B</a>
      <a href="#c">C</a>
    </LogoSteps>,
  );
  const row = r.container.querySelector(".mt-lg-row")!;
  return { ...r, row, order: () => row.textContent };
};
const wait = (ms = 5000) => act(() => vi.advanceTimersByTimeAsync(ms));
const land = () =>
  act(async () => {
    anims.forEach((a) => a.finish());
    await vi.advanceTimersByTimeAsync(0);
  });

describe("LogoSteps", () => {
  it("moves the first logo to the end, then rests before the next move", async () => {
    const { order } = setup();
    await wait();
    expect(anims).toHaveLength(3); // the two on show and the one coming in
    await land();
    expect(order()).toBe("BCA");
    expect(anims).toHaveLength(3);
    await wait();
    expect(anims).toHaveLength(6);
  });

  it("stands still under reduced motion", async () => {
    calm = true;
    setup();
    await wait();
    expect(anims).toHaveLength(0);
  });

  it("puts the logos back in order when it goes away", async () => {
    const { row, order, unmount } = setup();
    await wait();
    await land();
    expect(order()).toBe("BCA");
    unmount();
    expect(row.textContent).toBe("ABC");
  });

  it("holds under the pointer and goes on after it", async () => {
    const { row } = setup();
    fireEvent.pointerEnter(row);
    await wait();
    expect(anims).toHaveLength(0);
    fireEvent.pointerLeave(row);
    await wait();
    expect(anims).toHaveLength(3);
  });

  it("keeps the focused logo in place when focus lands mid-move", async () => {
    const { row, order } = setup();
    await wait();
    const a = row.querySelector("a")!;
    vi.spyOn(a, "matches").mockReturnValue(true);
    act(() => a.focus());
    await land();
    fireEvent.focusOut(a); // the window loses focus, the logo keeps it
    await wait();
    expect(order()).toBe("ABC");
    expect(anims).toHaveLength(3);
    expect(document.activeElement).toBe(a);
  });
});
