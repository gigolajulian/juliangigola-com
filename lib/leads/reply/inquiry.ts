/* ── a site inquiry, read and drafted ─────────────────────────────
 * An inquiry from the contact form (`lib/leads/enquiry-action.ts`):
 * - `suggestFor`: the kind of shoot and the session that fits, from the form's
 *   type, its session chip and the words they wrote. A closed list; prices from
 *   content/site.json and content/rates.json, never from a model.
 * - `draftInquiry`, with the reply desk on (`replyDesk`): a reply in his voice
 *   from the desk's drafter (`draftReply`, Workers AI), saved as a tracked Gmail
 *   draft on hello@ (`makeDraft`) and logged on the lead as Claude's, then one
 *   ping. Nothing here sends: he reads it and sends it himself.
 * No row in D1 `mail`: the lead and the Gmail draft are the record.
 * ─────────────────────────────────────────────────────────────── */
import { CONTENT } from "@/lib/content";
import { RATES } from "@/lib/rates";
import type { Enquiry } from "@/lib/leads/enquiry";
import type { Lead, Suggest } from "@/lib/leads/leads";
import { leadHistory } from "@/lib/leads/lead-view";
import type { LeadStore } from "@/lib/leads/lead-store";
import { leadUrl, notify } from "@/lib/leads/lead-push";
import { makeDraft, type DraftEnv } from "@/lib/leads/mail/make";
import { ratesForDrafts } from "@/lib/leads/own-store";
import type { Sealer } from "@/lib/seal";
import { askFound, draftReply } from "./draft";
import { replyDesk, type ReplyEnv } from "./ingest";
import { photoPriceFor } from "./photo-price";
import { unmark } from "./rules";
import { CATEGORY_LABEL, type Category } from "./sort";
import type { MailBody } from "./store";

/** A session by its slug, as the site lists it, and the model test from the rates. */
const SESSION = (slug: string): { name: string; price?: number } | undefined => {
  if (slug === "model-test") return { name: "Model test", price: RATES.modelTest.from };
  const s = CONTENT.sessions.find((x) => x.slug === slug);
  return s && { name: s.name, price: s.from ?? undefined };
};

/** The words that name a session, first match wins: a wedding before a portrait, a headshot before a portrait. */
const WORDS: [RegExp, string][] = [
  [/\b(?:wedding|elop(?:e|ing|ement)|engagement)/i, "weddings"],
  [/\bgrad(?:uat\w*|s?\b)|\bcap and gown\b/i, "graduation"],
  [/\bhead ?shots?\b|\blinkedin\b/i, "headshots"],
  [/\bmodel test\b|\btest shoot\b/i, "model-test"],
  [/\bdigitals?\b|\bpolaroids?\b/i, "studio-digitals"],
  [/\bportraits?\b|\bphoto ?shoot\b/i, "portraits"],
];
const MUSIC = /\b(?:album|single|ep|cover art|band|musician|rapper|singer|press (?:kit|photos))\b/i;
const BRAND = /\b(?:brand|campaign|editorial|lookbook|product|commercial|magazine)\b/i;

/** The form's shoot types by what the desk drafts for them. A musician's shoot is a Portraits session (`FACTS`). */
const OF_TYPE: Record<string, { category: Category; slug?: string; shoot?: string }> = {
  music: { category: "music", slug: "portraits" },
  coverart: { category: "music", slug: "portraits" },
  presskit: { category: "music", slug: "portraits" },
  editorial: { category: "brand", shoot: "Editorial" },
  campaign: { category: "brand", shoot: "Campaign" },
  video: { category: "brand", shoot: "Video" },
  event: { category: "brand", shoot: "Event" },
};

const bySlug = (slug: string, category?: Category) => {
  const s = SESSION(slug);
  const cat = category ?? (slug === "weddings" ? "wedding" : "portrait");
  return { category: cat, suggest: { shoot: CATEGORY_LABEL[cat], ...(s ? { session: s.name, ...(s.price ? { price: s.price } : {}) } : {}) } };
};

/** What the inquiry reads as: the desk's category for the draft, and the suggestion kept on the lead. */
export function suggestFor(m: Pick<Enquiry, "type" | "detail" | "message">): { category: Category; suggest: Suggest } {
  const text = `${m.detail}\n${m.message}`;
  const named = WORDS.find(([re]) => re.test(text))?.[1];
  // A service page's Inquire names its session first in `detail` ("Headshots · Oct, SF").
  if (m.type === "session") {
    const chip = m.detail.split(/[·,]/)[0].trim().toLowerCase();
    const slug = CONTENT.sessions.find((s) => s.name.toLowerCase() === chip)?.slug;
    if (slug || named) return bySlug((slug ?? named)!);
  }
  const typed = OF_TYPE[m.type];
  if (typed) {
    if (typed.slug) return bySlug(typed.slug, typed.category);
    return { category: typed.category, suggest: { shoot: typed.shoot ?? CATEGORY_LABEL[typed.category] } };
  }
  if (m.type === "portrait") return bySlug(named && named !== "weddings" ? named : "portraits");
  if (named) return bySlug(named);
  if (MUSIC.test(text)) return bySlug("portraits", "music");
  if (BRAND.test(text)) return { category: "brand", suggest: { shoot: CATEGORY_LABEL.brand } };
  return { category: "other", suggest: { shoot: CATEGORY_LABEL.other } };
}

/** The timeline's line for the draft: what it was written for. */
const noteOf = (s: Suggest) => ["Reply drafted", [s.session ?? s.shoot, s.price ? `$${s.price}` : s.session ? "by quote" : ""].filter(Boolean).join(", ")].join(": ");

/** The wait for the model and Gmail: waitUntil is cut off after 30 seconds, and the ping must still go. */
export const DRAFT_WAIT_MS = 20_000;

export type InquiryEnv = DraftEnv & LeadStore & ReplyEnv & { VAPID_KEY?: string };

/**
 * With the reply desk on: drafts the reply into hello@'s Gmail and pings once, "Draft ready", or "New inquiry" when no
 * draft was made (a vendor, a Gmail or model failure, the wait ran out). Never throws: the inquiry is already stored.
 * `told`: the form said how they found him, so the draft does not ask.
 */
export async function draftInquiry(env: InquiryEnv, seal: Sealer, m: Enquiry, lead: { lead: Lead; id: string } | null, told: boolean) {
  const desk = replyDesk(env);
  if (!desk || !env.INBOX) return;
  const { category, suggest } = suggestFor(m);
  let title = "New inquiry";
  try {
    const mail: MailBody = { from: m.email, name: m.name, subject: suggest.session ? `Your ${suggest.session} inquiry` : "Your inquiry", text: [m.detail, m.message].filter(Boolean).join("\n\n") };
    const work = async () => {
      // The suggestion goes in too, so the draft quotes the session the lead shows.
      const fits = suggest.session ? `This inquiry reads as ${suggest.session}${suggest.price ? `, $${suggest.price}` : ", priced by quote"}.` : "";
      const history = [lead ? leadHistory(lead.lead) : "", fits].filter(Boolean).join("\n");
      const d = await draftReply(desk, seal, mail, category, undefined, await ratesForDrafts(env.INBOX!, seal), history || undefined, await photoPriceFor(env.INBOX!, seal, mail, category));
      if (!d) return false;
      const text = unmark(told ? d.text : askFound(d.text, mail, category));
      await makeDraft(env, { to: m.email, subject: mail.subject, text }, { note: noteOf(suggest), by: "claude" });
      return true;
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const out = await Promise.race([work(), new Promise<false>((done) => (timer = setTimeout(() => done(false), DRAFT_WAIT_MS)))]).finally(() => clearTimeout(timer));
    if (out) title = "Draft ready";
  } catch {
    // No reason logged: a Gmail or model error may quote the inquiry (PRIV-2).
    console.error("inquiry draft failed");
  }
  await notify(env.INBOX, env.VAPID_KEY, { title, body: [lead?.lead.name || m.name, suggest.session ?? suggest.shoot].filter(Boolean).join(", "), url: leadUrl(lead?.id) });
}
