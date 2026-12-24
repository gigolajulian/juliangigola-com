/* ── Instagram and Threads DMs, as leads ──────────────────────────
 * Muse reads the DMs and writes a JSON list (from-muse-leads-sync-<day>.json). Pure functions: `parseDmItems` checks
 * and cuts the list, `dmLead` folds one item into a lead. `app/api/leads/import/dm` reads and writes.
 * ─────────────────────────────────────────────────────────────── */

import { clip, identity } from "@/lib/leads/lead-crm";
import { dealOf, isDeal, isStage, type Deal, type Lead, type LeadEvent, type Stage } from "@/lib/leads/leads";
import { asRecord } from "@/lib/json";

/** Items one file may hold. */
const MAX_ITEMS = 2000;
/** Events kept per lead, as in `lib/leads/leads.ts`. */
const KEEP = 50;

export type DmItem = {
  /** "@handle", lower case; absent when the item came with a real address and a bad handle. */
  ig?: string;
  /** A real address, else `ig:@handle`. */
  email: string;
  name: string;
  account?: string;
  platform: "instagram" | "threads";
  thread: string;
  firstAt: string;
  lastAt: string;
  lastFrom: "lead" | "julian";
  kind?: string;
  want?: string;
  when?: string;
  place?: string;
  quote?: number;
  stage: Stage;
  warmth?: "hot" | "warm" | "cold";
  snippet?: string;
  changed?: string;
  /** Muse's call, paid or collab; none when Muse did not say. */
  deal?: Deal;
};

/** A date as full ISO, or undefined when it does not parse. */
const iso = (v: unknown) => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
};

function one(raw: unknown): DmItem | null {
  const x = asRecord(raw);
  const handle = clip(x.ig, 40);
  const ig = handle && /^@?[a-z0-9._]{1,30}$/i.test(handle) ? `@${handle.replace(/^@/, "").toLowerCase()}` : undefined;
  const given = clip(x.email, 120)?.toLowerCase();
  // "ig:@handle" is Muse's stand-in for no address: the identity is made here from the handle, never taken as an email.
  const email = given?.includes("@") && !given.startsWith("ig:") ? identity({ email: given }) : identity({ ig });
  const thread = clip(x.thread, 80);
  const firstAt = iso(x.firstAt);
  if (!email || !thread || !firstAt) return null;
  const quote = typeof x.quote === "number" && Number.isFinite(x.quote) && x.quote > 0 ? x.quote : undefined;
  return {
    ...(ig ? { ig } : {}),
    email,
    name: clip(x.name, 80) ?? ig ?? email,
    account: clip(x.account, 31),
    platform: x.platform === "threads" ? "threads" : "instagram",
    thread,
    firstAt,
    lastAt: iso(x.lastAt) ?? firstAt,
    lastFrom: x.lastFrom === "julian" ? "julian" : "lead",
    kind: clip(x.kind, 40)?.toLowerCase(),
    want: clip(x.want, 200),
    when: iso(x.when),
    place: clip(x.place, 80),
    quote,
    stage: isStage(x.stage) ? x.stage : "Inquiry",
    warmth: x.warmth === "hot" || x.warmth === "warm" || x.warmth === "cold" ? x.warmth : undefined,
    snippet: clip(x.snippet, 300),
    changed: clip(x.changed, 200),
    deal: isDeal(x.deal) ? x.deal : undefined,
  };
}

/** The list Muse wrote, checked: items that name no one, no thread or no first day are counted, not kept. */
export function parseDmItems(v: unknown): { items: DmItem[]; skipped: number } {
  const list = Array.isArray(v) ? v : [];
  const items = list.slice(0, MAX_ITEMS).flatMap((raw) => one(raw) ?? []);
  return { items, skipped: list.length - items.length };
}

/**
 * One item folded into a lead: made new when there is none, else only its new events and the facts the lead lacks.
 * Null when it adds nothing, so a second run of the same file changes nothing.
 * shortcut: the stage is set on create only, so Muse's later stage moves are not applied; upgrade if Julian asks.
 */
export function dmLead(before: Lead | null, d: DmItem): Lead | null {
  const ref = `dm:${d.platform}:${d.thread}`;
  const have = new Set((before?.events ?? []).map((e) => e.ref));
  // What has no field of its own rides in the first event's note.
  const note = [d.want, d.place, d.warmth, d.account && `via ${d.account}`].filter(Boolean).join(" · ") || undefined;
  const asked: LeadEvent = { at: d.firstAt, kind: "inquiry", ref, note };
  const last: LeadEvent | null =
    d.lastAt === d.firstAt
      ? null
      : { at: d.lastAt, kind: d.lastFrom === "julian" ? "replied" : "wrote", ref: `${ref}:${d.lastAt}`, note: d.changed || "Instagram DM" };
  const fresh = [asked, ...(last ? [last] : [])].filter((e) => !have.has(e.ref));
  // His own choice of deal wins: Muse's only counts until he flips it, and only when it differs from what is there.
  const deal = d.deal && !before?.dealSet && d.deal !== dealOf(before ?? {}) ? d.deal : undefined;
  if (!fresh.length) return before && deal ? { ...before, deal } : null;
  const events = [...(before?.events ?? []), ...fresh].sort((a, b) => a.at.localeCompare(b.at)).slice(-KEEP);
  const lastAdded = !!last && fresh.includes(last);
  const incoming = lastAdded && d.lastFrom === "lead";
  if (!before) {
    return {
      email: d.email,
      name: d.name,
      stage: d.stage,
      stageAt: d.lastAt,
      firstAt: d.firstAt,
      lastAt: d.lastAt,
      unread: d.lastFrom === "lead",
      source: "Instagram",
      dm: d.platform,
      ...(d.deal ? { deal: d.deal } : {}),
      ...(d.ig ? { ig: d.ig } : {}),
      ...(d.kind ? { kind: d.kind } : {}),
      ...(d.when ? { when: d.when } : {}),
      ...(d.quote ? { quote: d.quote } : {}),
      ...(d.snippet ? { snippet: d.snippet } : {}),
      events,
    };
  }
  // Never his: stage, name, kind, source, notes, archive, trash, `dm`. A website lead that also DMed stays a website lead.
  return {
    ...before,
    events,
    lastAt: Date.parse(d.lastAt) > Date.parse(before.lastAt) ? d.lastAt : before.lastAt,
    unread: before.unread || incoming,
    ...(deal ? { deal } : {}),
    ...(lastAdded && d.snippet ? { snippet: d.snippet } : {}),
    ...(!before.ig && d.ig ? { ig: d.ig } : {}),
    ...(before.quote === undefined && d.quote ? { quote: d.quote } : {}),
    ...(!before.when && d.when ? { when: d.when } : {}),
  };
}
