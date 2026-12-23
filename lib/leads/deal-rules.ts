/* ── what the deal rules ask, and when (lib/flags/leadrules.ts, leadlook.ts) ──
 * `yesAsked`: a contract goes out only after a yes to the quote. `StageRules`: which of the two checks a move to Confirmed
 * makes, his own setting, kept in INBOX beside his templates. The desk shows it and `patchLead` refuses with it.
 * ─────────────────────────────────────────────────────────────── */
import { LEAD_LOOK } from "@/lib/flags/leadlook";
import { LEAD_RULES } from "@/lib/flags/leadrules";
import type { InboxKV } from "@/lib/kv";
import { asRecord, parseOr } from "@/lib/json";
import { logged } from "@/lib/utils";

/** The yes to a quote is marked on the lead, and sending the contract waits for it. Read at call time, so a test can flip a flag. */
export const yesAsked = () => LEAD_RULES || LEAD_LOOK;

/** The checks for Confirmed: a shoot date, a paid deposit. */
export type StageRules = { date: boolean; paid: boolean };
export const ALL_RULES: StageRules = { date: true, paid: true };
/** The setting is offered, and read, only with both flags on. */
export const stageRulesOn = () => LEAD_RULES && LEAD_LOOK;

const KEY = "leads:stage-rules";
/** Only a plain `false` turns a check off. */
export const cleanStageRules = (v: unknown): StageRules => {
  const o = asRecord(v);
  return { date: o.date !== false, paid: o.paid !== false };
};
/** The stored checks; both when none is stored, it will not read, or the setting is not on. */
export const readStageRules = async (kv: InboxKV): Promise<StageRules> =>
  stageRulesOn() ? cleanStageRules(parseOr<unknown>(await kv.get(KEY).catch(logged("stage rules")), null)) : ALL_RULES;
export const writeStageRules = (kv: InboxKV, rules: StageRules) => kv.put(KEY, JSON.stringify(rules));
