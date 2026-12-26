/* Keep in touch: who already knows his work, and the reason to write to them now. Pure, from the lead list. */
import { DAY_MS } from "@/lib/time-zone";
import { isTest } from "./lead-desk";
import { listStage, renewDue, type LeadSummary } from "./leads";

/** Done takes someone off the list this long. */
export const TOUCH_DAYS = 90;
const REVIEW = [7, 60] as const;
/** About five months. */
const AGAIN = 150;

/** One line per person, a licence that ends first, then reviews, then who has not been shot in a while. `off`: lead id to the day it comes back. */
export function touches(leads: LeadSummary[], off: ReadonlyMap<string, string>, today: string, at: number): { l: LeadSummary; why: string }[] {
  const out: { l: LeadSummary; why: string; rank: number; days: number }[] = [];
  for (const l of leads) {
    if (!l.id || l.trashedAt || isTest(l) || (off.get(l.id) ?? "") > today) continue;
    const days = Math.floor((at - Date.parse(l.stageAt)) / DAY_MS);
    if (renewDue(l, at)) out.push({ l, why: "Their license is ending. Ask if they want to renew.", rank: 0, days });
    else if (listStage(l) !== "Delivered") continue;
    else if (days >= REVIEW[0] && days <= REVIEW[1]) out.push({ l, why: `Got their photos ${days} days ago. Ask for a Google review.`, rank: 1, days });
    else if (days >= AGAIN) out.push({ l, why: `Last shoot was ${Math.round(days / 30)} months ago. Offer another one.`, rank: 2, days });
  }
  return out.sort((a, b) => a.rank - b.rank || a.days - b.days).map(({ l, why }) => ({ l, why }));
}
