/* ── the "Reply owed" ping ────────────────────────────────────────
 * An Inquiry nobody has answered for REPLY_HOURS (24) is the desk's own `isLate`; the desk already puts it
 * under Needs me and Today. This adds the ping: hourly (booking Worker cron, `worker/index.ts`) the site
 * pushes one notification per owed lead to his devices, then waits 23 hours before the next one, so it
 * repeats daily until he replies. His reply moves the lead out of Inquiry (`applyLeadEvent`), which ends it.
 * Never mails anyone. The marker is `owed:<lead id>` in INBOX, its value the ping's time.
 * ─────────────────────────────────────────────────────────────── */
import type { InboxKV as KV } from "@/lib/kv";
import { leadUrl, notify } from "@/lib/leads/lead-push";
import { isSetAside, isTest } from "@/lib/leads/lead-desk";
import { isLate, type LeadSummary } from "@/lib/leads/leads";
import { DAY_MS } from "@/lib/time-zone";

/** Hours between pings of one lead: a little under a day, so the hourly cron's drift never skips a day. */
const GAP_MS = 23 * 3600e3;

/** Inquiries past the reply window and still his: not a test, archived, trashed or snoozed (`isLate` holds off a snooze). */
export const replyOwed = (leads: LeadSummary[], now: number) =>
  leads.filter((l) => l.stage === "Inquiry" && isLate(l, now) && !isTest(l) && !isSetAside(l));

/** "Ana Lee · portrait session · waiting 26 h": hours under two days, then days. */
export function owedBody(l: LeadSummary, now: number) {
  const h = Math.floor((now - Date.parse(l.stageAt)) / 3600e3);
  return [l.name, l.kind?.replace(/-/g, " "), `waiting ${h < 48 ? `${h} h` : `${Math.floor(h / 24)} d`}`].filter(Boolean).join(" · ");
}

/** Pings each owed lead not pinged in the last 23 hours; returns how many. Never throws (`notify` does not). */
export async function pingReplyOwed(kv: KV, secret: string | undefined, leads: LeadSummary[], now: number): Promise<number> {
  let sent = 0;
  for (const l of replyOwed(leads, now)) {
    const key = `owed:${l.id}`;
    const last = Date.parse((await kv.get(key)) ?? "");
    if (now - last < GAP_MS) continue;
    await notify(kv, secret, { title: "Reply owed", body: owedBody(l, now), url: leadUrl(l.id) });
    await kv.put(key, new Date(now).toISOString(), { expirationTtl: 3 * DAY_MS / 1000 });
    sent++;
  }
  return sent;
}
