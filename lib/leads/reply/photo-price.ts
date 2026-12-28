/* What a reply draft may say an extra gallery photo costs. An earlier client pays less than a new one, so a figure is given
 * only when the records, or the mail itself, leave no doubt who is writing; else the draft says he will check. Server only. */
import { readLog } from "@/lib/leads/activity-log";
import { findLead } from "@/lib/leads/lead-store";
import { WON } from "@/lib/leads/leads";
import { DEFAULTS } from "@/lib/proofs/proof-model";
import { listProofs, readProof } from "@/lib/proofs/proof-store";
import { termsOf } from "@/lib/proofs/terms";
import { canonicalEmail, type Sealer } from "@/lib/seal";
import { logged } from "@/lib/utils";
import type { Category } from "./sort";
import type { MailBody } from "./store";

/** `theirs`: they are a client already, so it is their gallery's price. */
export type PhotoPrice = { price: number; theirs: boolean };

/** Reads as someone he shot before. Too wide costs only a figure, so it is. */
const PAST =
  /\b(?:my|our|the|that|last|previous|past)\s+(?:\w+\s+){0,2}(?:gallery|galleries|photos?|pictures|pics|images|shoot|session|proofs|selects)\b|\b(?:more|extra|additional|another|other)\s+(?:\w+\s+)?(?:photos?|pictures|pics|images|edits|retouche[ds])\b|\bagain\b|\blast (?:time|week|month|year)\b/i;

/** The gallery prices of `email`, each once. A gallery that will not open throws: its price may be the one that differs. */
async function galleryPrices(kv: Parameters<typeof listProofs>[0], s: Sealer, email: string) {
  const all = await Promise.all((await listProofs(kv)).map((x) => readProof(kv, s, x.token)));
  return [...new Set(all.flatMap((p) => (p?.email && canonicalEmail(p.email) === canonicalEmail(email) ? [p.price] : [])))];
}

export async function photoPriceFor(kv: Parameters<typeof findLead>[0], s: Sealer, mail: MailBody, category: Category): Promise<PhotoPrice | undefined> {
  try {
    const [{ id, lead }, own] = await Promise.all([findLead(kv, s, mail.from), s.id(mail.from)]);
    // Someone listed on another person's lead: that gallery is not theirs.
    if (lead && id !== own) return undefined;
    const log = lead ? await readLog(kv, s, id) : [];
    const theirs = !!lead && (WON.includes(lead.stage) || [...log, ...lead.events].some((e) => e.kind === "booking" || e.kind === "payment"));
    if (theirs) {
      const prices = await galleryPrices(kv, s, mail.from);
      return prices.length > 1 ? undefined : { price: prices[0] ?? termsOf(lead, log).price, theirs };
    }
    // The sorter calls a client it does not know "other" (`sortMail`), and one may write from a new address.
    if (category === "client" || category === "other" || PAST.test(`${mail.subject}\n${mail.text}`)) return undefined;
    return { price: DEFAULTS.price, theirs };
  } catch (e) {
    logged("draft photo price")(e);
    return undefined;
  }
}
