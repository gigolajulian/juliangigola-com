/* Draws the static layers of the delivery link cards (lib/proofs/delivery-card.ts) into public/og/:
   card-base.png, the dark ground, and one overlay per client (scrim, JG monogram, the client's logo,
   "Your photos · Julian Gigola"), the same lockup as the site's cards (lib/og/card.tsx).
   `npx tsx scripts/make-delivery-cards.mts` after adding a client to DELIVERY_CARDS. */
import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { clientMark, renderCard } from "../lib/og/card";

/* overlay file -> the client's logo in assets/clients/ */
const OVERLAYS: Record<string, string> = { "delivery-paradox.png": "paradox.png" };

mkdirSync("public/og", { recursive: true });
const base = await sharp({ create: { width: 1800, height: 945, channels: 3, background: "#0b0a09" } })
  .png()
  .toBuffer();
writeFileSync("public/og/card-base.png", base);
for (const [file, logo] of Object.entries(OVERLAYS)) {
  const mark = await clientMark(logo);
  if (!mark) throw new Error(`${logo} is not a transparent mark.`);
  const res = await renderCard({
    kicker: "Delivery",
    title: "Your photos",
    byline: "Your photos · Julian Gigola",
    frames: [],
    mark,
    overlay: true,
  });
  const png = await sharp(Buffer.from(await res.arrayBuffer()))
    .png({ compressionLevel: 9 })
    .toBuffer();
  writeFileSync(`public/og/${file}`, png);
  console.log(file, png.length);
}
