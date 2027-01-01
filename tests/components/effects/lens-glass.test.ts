import { describe, expect, it } from "vitest";
import { createLens, laidOut, tintFor } from "@/components/effects/lens-glass";
import { restAt } from "@/components/site/photo-notice";

describe("laidOut", () => {
  const box = { x: 10, y: 20, w: 100, h: 100 };
  const tall = { w: 300, h: 600 };

  it("lays a covered picture past its box, and centers it", () => {
    expect(laidOut(box, tall, "cover", "50% 50%")).toEqual({ x: 10, y: -30, w: 100, h: 200 });
  });
  it("follows object-position", () => {
    expect(laidOut(box, tall, "cover", "50% 0%").y).toBe(20);
    expect(laidOut(box, tall, "cover", "0px -12px").y).toBe(8);
  });
  it("keeps a contained picture whole", () => {
    expect(laidOut(box, tall, "contain", "50% 50%")).toEqual({ x: 35, y: 20, w: 50, h: 100 });
  });
  it("stretches with fill", () => {
    expect(laidOut(box, tall, "fill", "50% 50%")).toEqual(box);
  });
});

it("white words pass 4.5 on the glass over any grey", () => {
  const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  for (let grey = 0; grey <= 255; grey++) {
    const tint = tintFor(grey);
    expect(1.05 / (linear(grey * (1 - tint) + 10 * tint) + 0.05)).toBeGreaterThan(4.5);
  }
});

it("no WebGL2, no lens", () => {
  expect(createLens({ getContext: () => null } as unknown as HTMLCanvasElement)).toBeNull();
});

describe("restAt", () => {
  const view = { w: 1440, h: 900 };
  const photo = { x: 100, y: 100, w: 600, h: 700 };
  const pane = (x: number, y: number, on = photo) => {
    const at = restAt(x, y, on, view);
    return { left: at.x - 118, right: at.x + 118, top: at.y - 54, bottom: at.y + 54 };
  };

  it("lands below and right of the pointer", () => {
    expect(pane(200, 200)).toEqual({ left: 212, right: 448, top: 212, bottom: 320 });
  });
  it("stays on the photo, and never under the pointer", () => {
    for (let x = 110; x < 700; x += 30)
      for (let y = 110; y < 800; y += 30) {
        const p = pane(x, y);
        expect(p.left >= 108 && p.right <= 692 && p.top >= 108 && p.bottom <= 792).toBe(true);
        expect(x > p.left && x < p.right && y > p.top && y < p.bottom).toBe(false);
      }
  });
  it("stays on the screen over a photo smaller than itself", () => {
    const p = pane(1400, 880, { x: 1350, y: 850, w: 80, h: 40 });
    expect(p.right).toBeLessThanOrEqual(1424);
    expect(p.bottom).toBeLessThanOrEqual(884);
  });
  it("fits a phone at 200% zoom", () => {
    const at = restAt(100, 200, { x: 0, y: 0, w: 195, h: 300 }, { w: 195, h: 422 });
    expect(at.x).toBe(195 / 2); // the full width less 16 a side
  });
});
