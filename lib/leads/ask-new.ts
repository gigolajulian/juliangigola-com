/* ── a new deposit link, written on the lead: the one write behind Claude's token route and the connector ── */
import { openLead, UNOPENABLE, writeLead } from "@/lib/leads/lead-store";
import { askFrom, askMail, type AskInput } from "@/lib/leads/ask-make";
import { payUrl, type DepositAsk } from "@/lib/leads/deposit-ask";
import { usd } from "@/lib/leads/invoice";
import { todayPT } from "@/lib/booking/engine";
import type { InboxKV as KV } from "@/lib/kv";
import type { Sealer } from "@/lib/seal";

export type NewLink = { ask: DepositAsk; url: string; subject: string; text: string; again: boolean; to: string };

/** Makes the link (or hands back the same open one) and logs "made by Claude" on the lead. `status` with `error`. */
export async function newLink(kv: KV, s: Sealer, id: string, given: AskInput): Promise<NewLink | { error: string; status: number }> {
  const before = await openLead(kv, s, id);
  if (before === undefined) return { error: UNOPENABLE, status: 500 };
  if (!before || before.trashedAt) return { error: "Gone.", status: 404 };
  const made = askFrom(before, given, todayPT());
  if ("error" in made) return { ...made, status: 400 };
  const { ask, again } = made;
  if (!again) {
    const event = { at: ask.at, kind: "edit" as const, note: `deposit link made by Claude, ${usd(ask.amount)}`, by: "claude" as const };
    await writeLead(kv, s, id, { ...before, asks: [...(before.asks ?? []), ask], events: [...before.events, event].slice(-50) }, before);
  }
  const url = payUrl(id, ask.id);
  return { ask, url, subject: ask.for, text: askMail(before, ask, url), again, to: before.email };
}
