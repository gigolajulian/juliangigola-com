/* What the /admin desk's routes share: the gate and the answer without LEADS_KEY.
   The routes are /api/inbox (the enquiries), the lead resources under /api/leads, /api/contract and /api/proof. */
import { fromWorker, refuseAdmin } from "@/lib/admin/vouch";
import { sealedStore } from "@/lib/kv";
import { json } from "@/lib/http";

/** What a lead read or write answers on a Worker without LEADS_KEY. */
export const noSeal = () => json({ error: "Leads need LEADS_KEY on the Worker." }, 503);

/** `noInbox`: the 503 message when INBOX is unbound. `refused`: the answer without LEADS_KEY (`sealedGate` only).
    `lightroom`: the route also takes the Lightroom plugin's own key as its bearer. */
export type GateOptions = { noInbox?: string; refused?: () => Response; lightroom?: boolean };

/**
 * The admin gate, then the binding: `kv`, the opened sealer `s` (null without LEADS_KEY, refused per
 * route with `noSeal`, since push and templates need none) and VAPID.
 *
 * Opens with a Cloudflare Access sign-in (`refuseAdmin` in `lib/admin/vouch.ts`). Without one, it refuses everything:
 * an enquiry or a lead carries
 * somebody's name, their email and what they want.
 */
export async function gate(request: Request, opts: GateOptions = {}) {
  const { noInbox = "This build has no inbox attached. Deploy with the INBOX namespace bound.", lightroom = false } = opts;
  const { env, seal, kv } = await sealedStore();
  // Who is asking first: what this build is missing is for /admin only. `lightroom`: the route also takes the
  // Lightroom plugin's own key (LIGHTROOM_KEY) as its bearer, so the plugin never needs an admin sign-in.
  const denied = lightroom && (await fromWorker(request, env.LIGHTROOM_KEY)) ? null : await refuseAdmin(request, env);
  if (denied) return { error: denied };
  if (!kv) return { error: json({ error: noInbox }, 503) };
  return { env, kv, s: seal, vapid: env.VAPID_KEY };
}

/** `gate`, then `refused()` without LEADS_KEY: for the routes that open leads (and contracts, with their own messages). */
export async function sealedGate(request: Request, opts: GateOptions = {}) {
  const g = await gate(request, opts);
  if (g.error) return g;
  if (!g.s) return { error: (opts.refused ?? noSeal)() };
  return { ...g, s: g.s };
}
