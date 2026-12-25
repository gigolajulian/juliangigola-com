// Draws the contract mail's headline in the site's Inter Tight and writes the inline copies and the public fallbacks.
// Run after changing the words: node scripts/email-headline.mjs [path to a Chromium]
import fs from "node:fs";
import { chromium } from "playwright";

const WORDS = "Your contract";
const font = fs.readFileSync("app/fonts/InterTight-Variable.woff2").toString("base64");
const b = await chromium.launch(process.argv[2] ? { executablePath: process.argv[2] } : {});
const p = await b.newPage({ deviceScaleFactor: 3 });
const out = {};
let size;
// ink wears a rim in the mail's own background color: unseen on it, and it keeps the words readable where an app darkens the page behind them.
for (const [mode, color, rim] of [
  ["ink", "#141211", "#ebedef"],
  ["w", "#f1f0ed", "transparent"],
]) {
  await p.setContent(`<style>@font-face{font-family:T;src:url(data:font/woff2;base64,${font});font-weight:500 900}body{margin:0}
h1{font:900 34px/1 T;letter-spacing:-.05em;word-spacing:.08em;margin:0;padding:2px 4px 2px 0;width:max-content;color:${color};-webkit-text-stroke:3px ${rim};paint-order:stroke fill}</style><h1>${WORDS}</h1>`);
  await p.evaluate(() => document.fonts.ready);
  const box = await p.locator("h1").boundingBox();
  size = { w: Math.round(box.width), h: Math.round(box.height) };
  const png = await p.locator("h1").screenshot({ omitBackground: true });
  fs.writeFileSync(`public/email-contract-${mode}.png`, png);
  out[mode] = png.toString("base64");
}
await b.close();
fs.writeFileSync(
  "lib/email/contract-headline.ts",
  `// "${WORDS}" in Inter Tight, drawn by scripts/email-headline.mjs. Sent inline, since Gmail drops web fonts.
export const CONTRACT_SIZE = ${JSON.stringify(size)
    .replace(/"/g, "")
    .replace(/([{,:])/g, "$1 ")
    .replace("}", " }")
    .replace(/ :/g, ":")};
export const CONTRACT_INK =
  "${out.ink}";
export const CONTRACT_W =
  "${out.w}";
`,
);
console.log(size);
