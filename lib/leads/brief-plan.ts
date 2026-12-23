import type { ShootPlan } from "@/lib/leads/leads";
import { REFS_MAX, cosmosLink } from "@/lib/leads/lead-crm";
import { UNSURE, said, type Ask, type ShootBrief } from "@/lib/leads/shoot-brief";

/** The plan it starts on the lead: place and wardrobe on the call sheet, the rest as the brief, their first four picks as references. */
export function briefPlan(b: ShootBrief, picks: string[] = []): ShootPlan | undefined {
  const sure = (k: Ask) => (b[k] && b[k] !== UNSURE ? said(k, b[k]) : undefined);
  const brief = (["looks", "wear", "when"] as const).flatMap((k) => sure(k) ?? []).map((s) => `${s}.`).join(" ");
  const cosmos = cosmosLink(b.link);
  const sheet = { ...(sure("place") ? { place: sure("place") } : {}), ...(sure("wear") ? { bring: sure("wear") } : {}) };
  const plan: ShootPlan = {
    ...(brief ? { brief } : {}),
    ...(picks.length ? { refs: picks.slice(0, REFS_MAX) } : {}),
    ...(cosmos ? { cosmos } : {}),
    ...(Object.keys(sheet).length ? { sheet } : {}),
  };
  return Object.keys(plan).length ? plan : undefined;
}
