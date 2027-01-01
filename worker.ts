/* ── the site Worker's entry (wrangler `main`) ─────────────────────
 * OpenNext's generated worker, with film byte ranges on /stream (`lib/edge/films-range.ts`)
 * and the delivery downloads answered first:
 * its response wrapper drops a streamed body's length and backpressure.
 * See `lib/proofs/delivery-serve.ts`. Everything else goes to OpenNext, its pages with
 * non-blocking stylesheets so the JG cover paints from the first bytes (`lib/edge/first-paint.ts`).
 * ─────────────────────────────────────────────────────────────── */

// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- ignore, not expect-error: the file exists only after a build
// @ts-ignore: made by `opennextjs-cloudflare build`, bundled by wrangler
import openNext from "./.open-next/worker.js";
import { deliveryDownload } from "./lib/proofs/delivery-serve";
import { filmRange } from "./lib/edge/films-range";
import { firstPaint } from "./lib/edge/first-paint";
import { scannerMiss } from "./lib/edge/scanner-miss";
import { mcpHostOnly } from "./lib/edge/mcp-host";
import { dropForwardedHost } from "./lib/edge/forwarded-host";

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore: made by `opennextjs-cloudflare build`
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";

const site = {
  async fetch(given: Request, env: CloudflareEnv, ctx: unknown) {
    const request = dropForwardedHost(given);
    return (
      mcpHostOnly(request) ??
      scannerMiss(request) ??
      (await filmRange(request, env)) ??
      (await deliveryDownload(request, env)) ??
      firstPaint(request, await openNext.fetch(request, env, ctx))
    );
  },
};
export default site;
