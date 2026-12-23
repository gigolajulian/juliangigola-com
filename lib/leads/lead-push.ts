import { send, type Push, type Subscription } from "./web-push";
import type { Lead, LeadEvent } from "./leads";
import type { InboxKV as KV } from "@/lib/kv";
import { sha256Hex } from "@/lib/token";
import { whenPT } from "@/lib/time-zone";

/* ── the lead desk's devices ──────────────────────────────────────
 * Each device that turned notifications on (`components/leads/setup-panels.tsx`)
 * is one `push:<hash of its endpoint>` row in INBOX. A lead's arrival
 * pings them all; a device the push service says is gone is forgotten.
 * Nothing is sent while no device has subscribed, so the switch on the
 * desk is the only thing that turns this on.
 * ─────────────────────────────────────────────────────────────── */

// 12 bytes of the hash: 24 hex.
const keyOf = async (endpoint: string) => `push:${(await sha256Hex(endpoint)).slice(0, 24)}`;

export const subscribe = async (kv: KV, sub: Subscription) => kv.put(await keyOf(sub.endpoint), JSON.stringify(sub));
export const unsubscribe = async (kv: KV, endpoint: string) => kv.delete(await keyOf(endpoint));

/** What reaching the site looks like on the lock screen. Only arrivals ping. */
const TITLE: Partial<Record<LeadEvent["kind"], string>> = {
  inquiry: "New inquiry",
  call: "Call booked",
  booking: "New booking",
  "deposit-stuck": "Deposit stuck",
  wrote: "New reply",
  cancel: "Session cancelled",
  reschedule: "Session moved",
  selects: "Selects in",
  // Recorded once per gallery, on the client's first download (`app/api/proof/[token]`).
  download: "Finals downloaded",
};

/** Where a ping about a lead lands: the desk, with that lead open (`openPushed` in components/leads/desk.tsx). */
export const leadUrl = (id?: string) => (id ? `/admin/leads?lead=${encodeURIComponent(id)}` : "/admin/leads");

export function pushFor(lead: Lead, event: LeadEvent, id?: string): Push | null {
  // A payment pings unless it is a deposit: the booking already did.
  const title = event.kind === "payment" && !/deposit/i.test(event.note ?? "") ? "Payment in" : TITLE[event.kind];
  if (!title) return null;
  // No tag: on iOS a push with an earlier one's tag replaces it without a banner.
  // A booking or call says when the session is, in Pacific (Julian, 2026-12-10).
  const when = event.kind === "booking" || event.kind === "call" ? whenPT(lead.when) : "";
  return { title, body: [lead.name, lead.kind, when].filter(Boolean).join(", "), url: leadUrl(id) };
}

/** Pings every device. Never throws: the lead is already stored. */
export async function notify(kv: KV, secret: string | undefined, push: Push): Promise<void> {
  if (!secret) return;
  try {
    const { keys } = await kv.list({ prefix: "push:" });
    await Promise.all(
      keys.map(async ({ name }: { name: string }) => {
        const raw = await kv.get(name);
        if (!raw) return;
        if ((await send(secret, JSON.parse(raw) as Subscription, push)) === "gone") await kv.delete(name);
      }),
    );
  } catch (e) {
    console.error("push", String(e));
  }
}
