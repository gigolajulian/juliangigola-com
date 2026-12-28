/* ── the brand campaign inquiry (/brand-inquiry) ─────────────────
 * The same enquiry as the contact form's, through the same action
 * (`lib/leads/enquiry-action.ts`): this module only reads its extra answers.
 * They are folded into the enquiry's own `detail` and `message`, so the inbox,
 * the mail to hello@, the lead's Conversation and the Sheet need no new field.
 * The company also goes to the lead's `company`, and the lead's source is
 * `BRAND_SOURCE`, set here on the server, never taken from the browser.
 * Pure, so the form's checks can be tested without Cloudflare.
 * ─────────────────────────────────────────────────────────────── */

import { BUDGETS } from "@/lib/booking/call-questions";
import { looksLikeEmail } from "@/lib/utils";
import { MAX } from "@/lib/leads/enquiry";

/** How the lead reads on the desk ("from brand campaign") and in Numbers. */
export const BRAND_SOURCE = "brand campaign";

/** The budgets taken; anything else is dropped. The ranges were this form's buttons until 2026-12-28, still sent by a page
    opened before then. */
const BRAND_BUDGETS = [...BUDGETS, "Under $5k", "$5k to $15k", "$15k to $50k", "$50k and up"];

/** Longest answer kept, per field. `campaign` and `message` share the enquiry's own 5000. */
export const BRAND_MAX = { org: 100, role: 100, timeline: 100, campaign: 3000 } as const;

const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();

/** The inquiry as `submitEnquiry` takes it: a campaign enquiry, its facts in `detail` and `message`. */
export function brandEnquiry(read: (key: string) => string) {
  const org = oneLine(read("org")).slice(0, BRAND_MAX.org);
  const role = oneLine(read("role")).slice(0, BRAND_MAX.role);
  const timeline = oneLine(read("timeline")).slice(0, BRAND_MAX.timeline);
  const budget = BRAND_BUDGETS.includes(read("budget")) ? read("budget") : "";
  const campaign = read("campaign");
  const note = read("message");
  const name = read("name");
  const email = read("email");

  const message = [
    `Campaign: ${campaign}`,
    note ? `Message: ${note}` : null,
    [`Company: ${org}`, role ? `Role: ${role}` : null, `Timeline: ${timeline}`, budget ? `Budget: ${budget}` : null]
      .filter((l) => l !== null)
      .join("\n"),
  ]
    .filter((p) => p !== null)
    .join("\n\n");

  const errors: Record<string, string> = {};
  if (!name) errors.name = "Add your name.";
  else if (name.length > MAX.name) errors.name = "That is longer than the form can send.";
  if (!email) errors.email = "Add an email so I can reply.";
  else if (!looksLikeEmail(email)) errors.email = "That email does not look right.";
  else if (email.length > MAX.email) errors.email = "That is longer than the form can send.";
  if (!org) errors.org = "Add your company.";
  if (!campaign) errors.campaign = "Say what the campaign is.";
  else if (campaign.length > BRAND_MAX.campaign) errors.campaign = "Trim this a little.";
  if (!timeline) errors.timeline = "Add a timeline.";
  if (note.length > MAX.message - BRAND_MAX.campaign - 500) errors.message = "Trim this a little.";

  return {
    values: {
      type: "campaign",
      name,
      email,
      detail: [org, role, timeline && `Timeline: ${timeline}`, budget && `Budget: ${budget}`].filter(Boolean).join(" · "),
      message,
    },
    errors,
    company: org,
  };
}
