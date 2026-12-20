/**
 * Caps every JPEG under `public/` so the site stops serving full-size originals.
 *
 *   node scripts/cap-public-images.mjs --dry-run   what would change, and the MB saved
 *   node scripts/cap-public-images.mjs             do it, in place
 *   node scripts/cap-public-images.mjs --check     exit 1 if any JPEG is over the cap (writes nothing)
 *
 * The cap is a box, 2500 wide by 2000 tall, and a picture is fitted inside it:
 *
 *   - 2000 tall is the most a portrait is ever drawn at. Measured at
 *     1440x900 and DPR 2 (the project pages, the grids, the viewers), the
 *     tallest portrait draws at about 1820 device pixels.
 *   - 2500 wide is the width the site is built around: the loader's top
 *     rung (`deviceSizes` in next.config.ts) and the harvest's master width.
 *     A landscape frame full bleed on a 1440px screen at DPR 2 is drawn
 *     2880 wide, so it is already upscaled from 2500 and would be visibly
 *     softer from 2000. Landscape frames are 2500x1667 or smaller, so the
 *     box leaves nearly all of them as they are.
 *
 * What it touches: only files outside the box. A file inside it is never
 * re-encoded or written, so `git diff` shows exactly the over-cap files, and
 * a second run finds nothing to do. The resize is Lanczos, EXIF orientation
 * is applied, and the encode follows the source: mozjpeg, progressive and
 * 4:2:0 or 4:4:4 as the file had them, quality 86 (the harvest wrote 82; a
 * second generation at 86 is not a visible step). A colour profile, if a
 * file has one, is kept.
 *
 * Run it from pristine files: `git checkout -- public` first if a run was
 * interrupted. The `-w640`, `-w1080` and `-w1920` copies are cut by
 * `make-hero.mjs` and `make-cards.mjs`, not here; a `-w1920` portrait is over
 * the box and is capped like any other file.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

export const MAX_WIDTH = 2500;
export const MAX_HEIGHT = 2000;
export const QUALITY = 86;

/** True when a picture of these pixel dimensions needs no resize. */
export const fits = (width, height, maxWidth = MAX_WIDTH, maxHeight = MAX_HEIGHT) => width <= maxWidth && height <= maxHeight;

/** Pixel dimensions as displayed: a 90 or 270 degree EXIF orientation swaps them. */
export const shown = (meta) =>
  meta.orientation >= 5 ? { width: meta.height, height: meta.width } : { width: meta.width, height: meta.height };

const jpgs = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? jpgs(p) : /\.jpe?g$/i.test(e.name) ? [p] : [];
  });

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? fallback : Number(process.argv[i + 1]);
};

async function main() {
  const { default: sharp } = await import("sharp");
  sharp.concurrency(2);
  const dry = process.argv.includes("--dry-run");
  const check = process.argv.includes("--check");
  const root = process.argv.includes("--dir") ? process.argv[process.argv.indexOf("--dir") + 1] : "public";
  const maxW = arg("--max-width", MAX_WIDTH);
  const maxH = arg("--max-height", MAX_HEIGHT);
  const quality = arg("--quality", QUALITY);

  const files = jpgs(root);
  const over = [];
  for (const file of files) {
    const meta = await sharp(file).metadata();
    const { width, height } = shown(meta);
    if (!fits(width, height, maxW, maxH)) over.push({ file, meta, width, height });
  }

  if (check) {
    for (const o of over.slice(0, 20)) console.error(`over the cap: ${relative(".", o.file)} ${o.width}x${o.height}`);
    console.log(`cap-public-images: ${files.length} JPEGs, ${over.length} over ${maxW}x${maxH}`);
    process.exit(over.length ? 1 : 0);
  }

  let before = 0;
  let after = 0;
  let bigger = 0;
  const queue = [...over];
  const work = async () => {
    for (let o = queue.shift(); o; o = queue.shift()) {
      const input = readFileSync(o.file);
      const out = await sharp(input)
        .rotate()
        .resize({ width: maxW, height: maxH, fit: "inside", withoutEnlargement: true, kernel: "lanczos3" })
        .keepIccProfile()
        .jpeg({
          quality,
          mozjpeg: true,
          progressive: o.meta.isProgressive ?? true,
          chromaSubsampling: o.meta.chromaSubsampling === "4:4:4" ? "4:4:4" : "4:2:0",
        })
        .toBuffer();
      before += input.length;
      after += out.length;
      if (out.length >= input.length) bigger += 1;
      if (!dry) writeFileSync(o.file, out);
    }
  };
  await Promise.all([work(), work()]);

  const mb = (n) => (n / 1e6).toFixed(1);
  const total = files.reduce((s, f) => s + statSync(f).size, 0);
  console.log(
    `cap-public-images${dry ? " (dry run)" : ""}: ${files.length} JPEGs, ${over.length} outside ${maxW}x${maxH}` +
      `, those ${mb(before)} MB -> ${mb(after)} MB, ${mb(before - after)} MB saved` +
      (dry ? `; public/ JPEGs now ${mb(total)} MB, would be ${mb(total - before + after)} MB` : `; public/ JPEGs now ${mb(total)} MB`) +
      (bigger ? `; ${bigger} came out no smaller than the source` : ""),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
