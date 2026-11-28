import { describe, expect, it } from "vitest";
import { barInk, underBar } from "@/components/site/nav-ink";

type RGB = [number, number, number];
describe("bar ink", () => {
  const light: RGB = [244, 244, 242],
    dark: RGB = [20, 25, 40],
    mid: RGB = [150, 140, 130];
  it("takes the ink that fails the fewest spots", () => {
    expect(barInk([dark, dark, dark, light], null)).toBe("w");
    expect(barInk([light, light, mid, dark], null)).toBe("b");
  });
  it("keeps its ink until the other fails clearly fewer spots", () => {
    expect(barInk([dark, light], "b")).toBe("b");
    expect(barInk([dark, dark, dark, light], "b")).toBe("w");
  });
});

describe("under-bar mask", () => {
  it("leaves a dialog's words alone: the large view's count and Close are over the header", () => {
    document.body.innerHTML = `<main id="main"><p id="a">Text</p><dialog class="fv"><div class="fv-bar"><span id="b">01 / 07</span><button id="c">Close</button></div></dialog></main>`;
    expect(underBar(document.getElementById("a")!)).toBe(true);
    expect(underBar(document.getElementById("b")!)).toBe(false);
    expect(underBar(document.getElementById("c")!)).toBe(false);
  });
});
