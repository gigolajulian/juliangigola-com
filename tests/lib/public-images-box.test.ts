import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_HEIGHT, MAX_WIDTH, fits, jpegSize, jpgs } from "../../scripts/cap-public-images.mjs";
import { MAX_HEIGHT as ADMIN_HEIGHT, MAX_WIDTH as ADMIN_WIDTH } from "@/lib/admin/admin-image";

/* The 2500x2000 box (`scripts/cap-public-images.mjs`) holds for every JPEG in
   public/, and for the two sources that make new ones. */

describe("one box", () => {
  it("is the same in the cap script and the admin uploader", () => {
    expect([ADMIN_WIDTH, ADMIN_HEIGHT]).toEqual([MAX_WIDTH, MAX_HEIGHT]);
    expect([MAX_WIDTH, MAX_HEIGHT]).toEqual([2500, 2000]);
  });

  it("is imported by the harvester, not copied into it", () => {
    const harvest = readFileSync("scripts/harvest.mjs", "utf8");
    const named = harvest.match(/import \{([^}]*)\} from "\.\/cap-public-images\.mjs"/)?.[1] ?? "";
    expect(named).toMatch(/\bMAX_WIDTH\b/);
    expect(named).toMatch(/\bMAX_HEIGHT\b/);
    expect(harvest).not.toMatch(/const MAX_(WIDTH|HEIGHT)\b/);
  });
});

describe("jpegSize", () => {
  it("reads the displayed size from the header, as sharp does", async () => {
    const dir = mkdtempSync(join(tmpdir(), "jpeg-size-"));
    try {
      const plain = join(dir, "plain.jpg");
      const turned = join(dir, "turned.jpg");
      const make = (orientation: number) =>
        sharp({ create: { width: 300, height: 200, channels: 3, background: "#554" } })
          .withMetadata({ orientation })
          .jpeg()
          .toBuffer();
      writeFileSync(plain, await make(1));
      writeFileSync(turned, await make(6));
      expect(jpegSize(plain)).toEqual({ width: 300, height: 200 });
      expect(jpegSize(turned)).toEqual({ width: 200, height: 300 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("public/", () => {
  // reads every file: a busy PC (Defender) can take past the default 5 s
  it("holds no JPEG outside the box", { timeout: 30_000 }, () => {
    const files = jpgs("public");
    expect(files.length).toBeGreaterThan(100);
    const over = files.flatMap((file) => {
      const { width, height } = jpegSize(file);
      return fits(width, height) ? [] : [`${file} ${width}x${height}`];
    });
    // Fix with `node scripts/cap-public-images.mjs`.
    expect(over).toEqual([]);
    // It reads every JPEG header in public/: seconds alone, past the 5 s default when other suites load the machine (bedrock REL-1).
  }, 30_000);
});
