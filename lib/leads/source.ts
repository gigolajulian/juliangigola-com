/* How a lead found Julian. `source` is free text: picked on the desk, typed in, or the referrer host an enquiry
   came with (`lib/leads/enquiry-action.ts`). Stored rows keep what they say; reading them, AI assistants fold into
   one source, so Numbers and the Sheet count them together. */

import type { Source } from "@/lib/analytics/source";

export const AI_SOURCE = "ChatGPT / AI";

/** What the desk calls a visit's first-touch bucket (`lib/analytics/source.ts`). Direct and other say nothing, so they name no source. */
const SOURCE_LABEL: Partial<Record<string, string>> = { ig: "Instagram", site: "My site", google: "Google" };
export const sourceLabel = (bucket: Source | string | undefined) => (bucket ? SOURCE_LABEL[bucket] : undefined);

/** What a booking says of where its visit began: the bucket's name, else the site itself ("chatgpt.com"). */
export const bookingSource = (b: { source?: string; cameFrom?: string }) => sourceLabel(b.source) ?? b.cameFrom;

/** Sources that only say nothing better was known: a later, named one takes their place. Nobody picks these by hand. */
export const isPlaceholder = (source: string | undefined) => source === "Booking page" || source === "Direct";

/** The picker on the desk's new-lead form. */
export const SOURCES = ["Instagram DM", "Referral", AI_SOURCE, "Text", "Phone call", "Email", "In person", "Other"];

// Hosts an AI assistant's link comes from, and what a person might type for one.
const AI_HOST = /(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com)$/i;
const AI_WORD = /^(chat\s?gpt|openai|perplexity|claude|gemini|copilot|ai)\b/i;

/** The source as Numbers and the Sheet group it: an AI assistant's host or name reads as `AI_SOURCE`. */
export function sourceGroup(source: string | undefined): string | undefined {
  const s = source?.trim();
  if (!s) return source;
  return AI_HOST.test(s) || AI_WORD.test(s) ? AI_SOURCE : s;
}

/** What the contact form's "How did you find me" may send (components on #1956). Anything else is dropped. */
export const FORM_SOURCES = ["Instagram", "Google", AI_SOURCE, "A friend or referral", "Other"];

/** The visitor's own answer when it is one of `FORM_SOURCES`, else undefined. */
export const formSource = (v: unknown) => (typeof v === "string" && FORM_SOURCES.includes(v.trim()) ? v.trim() : undefined);

/** A lead's source once its client answered "How did you find me?" (`lib/leads/found.ts`). The answer beats what the visit
    showed (`tracked`) and a source that only says how they wrote; one he set or an earlier inquiry brought stays. An AI
    assistant's own host ("chatgpt.com") says more than the answer, and "Other" says less than anything known. */
export function foundSource(now: string | undefined, answer: string, tracked?: string): string | undefined {
  const blank = !now || isPlaceholder(now) || now === "Email" || now === SOURCE_LABEL.site;
  if (blank) return answer;
  return now === tracked && answer !== "Other" && sourceGroup(now) !== answer ? answer : now;
}

/** An enquiry's source from its visit: the referrer host, or ChatGPT's utm tag when the browser sent no referrer.
    `utm` is as visit-trail stores it: the tags without their `utm_` prefix, space-separated (`source=chatgpt.com medium=x`). */
export function enquirySource(context?: { referrer?: string; utm?: string; src?: string }): string {
  // The first touch (an Instagram link or in-app browser, Google, the site itself) names the source before the raw referrer does.
  const named = sourceLabel(context?.src);
  if (named) return named;
  if (context?.referrer) return context.referrer;
  return /(^|\s)source=(chatgpt\.com|openai|perplexity)/i.test(context?.utm ?? "") ? AI_SOURCE : "Direct";
}
