import { fillTemplate, mailable } from "@/lib/leads/lead-crm";
import { listStage, type Lead, type LeadSummary, type Stage } from "@/lib/leads/leads";
import { DAY_MS } from "@/lib/time-zone";

/* ── campaigns: one template and one audience each ───────────────
 * From MAIL PROTO PLAN-campaigns.md (path B, approved 2026-12-10). The batch
 * (`app/api/leads/campaign`) makes one Gmail draft per person; nothing sends.
 * Kept apart from the desk's TEMPLATES so they never show in the compose
 * picker. `{first}`, `{kind}` and the rest are `fillTemplate`'s; `{dates}`,
 * `{price}` and `{review}` come with the batch request (`vars`), and a draft
 * with any `{...}` left unfilled is refused.
 * ─────────────────────────────────────────────────────────────── */

export type Campaign = {
  id: string;
  name: string;
  /** Julian paused it: the batch refuses it, dry run included. */
  paused?: boolean;
  /** The desk stages it may go to; `audience` narrows them on the list summary. */
  stages: readonly Stage[];
  audience?: (l: LeadSummary, now: number) => boolean;
  /** Checked on the full lead just before its draft, for what the summary doesn't carry (refunds). */
  exclude?: (l: Lead) => boolean;
  /** Skip anyone this other campaign reached within `days`. */
  after?: { campaign: string; days: number };
  subject: string;
  body: string;
};

const OPT_OUT = "If you'd rather not get these, reply and I'll take you off.";
const within = (iso: string, days: number, now: number) => now - Date.parse(iso) <= days * DAY_MS;

export const CAMPAIGNS: Campaign[] = [
  {
    id: "testimonial",
    name: "Testimonial ask",
    // Paused by Julian, 2026-12-10.
    paused: true,
    stages: ["Delivered"],
    audience: (l) => !!l.paid && !l.flags?.length,
    exclude: (l) => l.events.some((e) => e.kind === "refund"),
    subject: "A quick favor",
    body:
      "Hi {first},\n\nIt's been a while since our {kind} shoot. I hope the photos are still getting use.\n\n" +
      "I'm adding a few client notes to my site and would love two or three sentences from you: what the day was like, and what you did with the photos.\n\n" +
      "You can reply right here. If you have another minute, a Google review helps people find me: {review}\n\n" +
      "If you'd rather I use only your first name, or no name, tell me and I'll do that.\n\nThank you,\nJulian",
  },
  {
    id: "mini-session",
    name: "Mini sessions",
    // Past clients, and inquiries that never booked, from the last two years.
    stages: ["Delivered", "Lost"],
    audience: (l, now) => within(l.lastAt, 730, now),
    subject: "Mini sessions on {dates}",
    body:
      "Hi {first},\n\nI'm opening a few short sessions on {dates}, {price} each.\n\n" +
      "You can pick a time here: https://juliangigola.com/book\n\n" +
      `${OPT_OUT}\n\nJulian`,
  },
  {
    id: "spring",
    name: "Booking for spring",
    // Past clients and warm leads (replied, call booked, quoted), not anyone mini sessions reached in the last two weeks.
    stages: ["Delivered", "Replied", "Call booked", "Quoted"],
    after: { campaign: "mini-session", days: 14 },
    subject: "Spring shoots",
    body:
      "Hi {first},\n\nI'm planning my spring calendar now. If you have a shoot in mind, reply with a rough date and the kind of shoot, and I'll hold a spot for you.\n\n" +
      `${OPT_OUT}\n\nJulian`,
  },
];

/** Drafts per batch call: each costs about eight subrequests (lock, Gmail, the lead), under the Worker's cap. */
export const LIMIT = 5;

/** The words a batch request may fill in. */
export const VARS = ["dates", "price", "review"] as const;

export const campaignOf = (id: unknown) => CAMPAIGNS.find((c) => c.id === id);

/** Who a campaign's stage and audience take in. Trashed leads, leads with no address and ones he turned down never do. */
export const inAudience = (c: Campaign, l: LeadSummary, now: number) =>
  c.stages.includes(listStage(l)) && l.outcome !== "declined" && !l.trashedAt && mailable(l.email) && (c.audience?.(l, now) ?? true);

/** The subject and text for one lead, or the first `{...}` left unfilled. */
export function fillCampaign(c: Campaign, l: Pick<Lead, "name" | "kind" | "when" | "shootOn" | "licence">, vars: Record<string, string> = {}) {
  const fill = (t: string) => fillTemplate(t.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m), l);
  const subject = fill(c.subject);
  const text = fill(c.body);
  const gap = /\{\w+\}/.exec(subject + text)?.[0];
  return gap ? { gap } : { subject, text };
}
