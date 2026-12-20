import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fits, shown } from "../../scripts/cap-public-images.mjs";

/* `scripts/cap-public-images.mjs`: a picture outside 2500x2000 is fitted
   inside it, and a picture inside is never touched. */

const run = (dir: string, ...args: string[]) =>
  spawnSync(process.execPath, ["scripts/cap-public-images.mjs", "--dir", dir, ...args], { encoding: "utf8" });

const jpeg = (width: number, height: number, rotate?: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 90, g: 70, b: 60 } } })
    .withMetadata({ orientation: rotate ?? 1 })
    .jpeg({ quality: 90 })
    .toBuffer();

describe("the box", () => {
  it("lets a landscape frame stay 2500 wide and a portrait stay 2000 tall", () => {
    expect(fits(2500, 1667)).toBe(true);
    expect(fits(2500, 2000)).toBe(true);
    expect(fits(2000, 2000)).toBe(true);
    expect(fits(1600, 2000)).toBe(true);
    expect(fits(2499, 3124)).toBe(false);
    expect(fits(2400, 2400)).toBe(false);
    expect(fits(2501, 1000)).toBe(false);
  });

  it("reads an EXIF-rotated file in the shape it is shown", () => {
    expect(shown({ width: 3000, height: 2000, orientation: 6 })).toEqual({ width: 2000, height: 3000 });
    expect(shown({ width: 3000, height: 2000, orientation: 1 })).toEqual({ width: 3000, height: 2000 });
    expect(shown({ width: 3000, height: 2000 })).toEqual({ width: 3000, height: 2000 });
  });
});

describe("the script", () => {
  let dir = "";
  const inside = { a: Buffer.alloc(0), b: Buffer.alloc(0) };

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "cap-public-"));
    inside.a = await jpeg(2500, 1667);
    inside.b = await jpeg(1600, 2000);
    writeFileSync(join(dir, "landscape.jpg"), inside.a);
    writeFileSync(join(dir, "portrait-in.jpg"), inside.b);
    writeFileSync(join(dir, "portrait-over.jpg"), await jpeg(2500, 3124));
    writeFileSync(join(dir, "square-over.jpg"), await jpeg(2400, 2400));
    // 3000x2000 on disk, shown 2000x3000 once turned: over the box in height.
    writeFileSync(join(dir, "turned.jpg"), await jpeg(3000, 2000, 6));
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("fits what is outside, leaves what is inside byte for byte, and is a no-op the second time", async () => {
    expect(run(dir, "--check").status).toBe(1);
    expect(run(dir, "--dry-run").status).toBe(0);
    expect((await sharp(join(dir, "portrait-over.jpg")).metadata()).height).toBe(3124); // a dry run writes nothing

    expect(run(dir).status).toBe(0);
    expect(readFileSync(join(dir, "landscape.jpg"))).toEqual(inside.a);
    expect(readFileSync(join(dir, "portrait-in.jpg"))).toEqual(inside.b);

    const size = async (f: string) => {
      const m = await sharp(join(dir, f)).metadata();
      return [m.width, m.height];
    };
    expect(await size("portrait-over.jpg")).toEqual([1601, 2000]);
    expect(await size("square-over.jpg")).toEqual([2000, 2000]);
    // The orientation is applied, so the file is upright and no tag is left to turn it again.
    expect(await size("turned.jpg")).toEqual([1333, 2000]);
    expect((await sharp(join(dir, "turned.jpg")).metadata()).orientation).toBeUndefined();

    expect(run(dir, "--check").status).toBe(0);
    const before = readFileSync(join(dir, "portrait-over.jpg"));
    expect(run(dir).status).toBe(0);
    expect(readFileSync(join(dir, "portrait-over.jpg"))).toEqual(before);
  }, 60_000);
});
