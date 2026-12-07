/* How a lead found Julian. `source` is free text: picked on the desk, typed in, or the referrer host an enquiry
   came with (`lib/leads/enquiry-action.ts`). Stored rows keep what they say; reading them, AI assistants fold into
   one source, so Numbers and the Sheet count them together. */

export const AI_SOURCE = "ChatGPT / AI";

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

/** An enquiry's source from its visit: the referrer host, or ChatGPT's utm tag when the browser sent no referrer.
    `utm` is as visit-trail stores it: the tags without their `utm_` prefix, space-separated (`source=chatgpt.com medium=x`). */
export function enquirySource(context?: { referrer?: string; utm?: string }): string {
  if (context?.referrer) return context.referrer;
  return /(^|\s)source=(chatgpt\.com|openai|perplexity)/i.test(context?.utm ?? "") ? AI_SOURCE : "Direct";
}
