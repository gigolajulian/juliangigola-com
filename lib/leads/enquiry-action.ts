"use server";

import { formFacts } from "@/lib/leads/form-facts";
import { enquirySource, formSource } from "@/lib/leads/source";
import { briefLines, takeBrief, type ShootBrief } from "@/lib/leads/shoot-brief";
import { briefPlan } from "@/lib/leads/brief-plan";
import { BRAND_SOURCE, brandEnquiry } from "@/lib/leads/brand-inquiry";
import { headers } from "next/headers";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { ContactState } from "@/lib/leads/enquiry";
import { recordLead } from "@/lib/leads/lead-store";
import { draftInquiry, readInquiry, suggestFor } from "@/lib/leads/reply/inquiry";
import { replyDesk } from "@/lib/leads/reply/ingest";
import { putEnquiry } from "@/lib/leads/inbox-store";
import { sealerFor, type Seal } from "@/lib/seal";
import { sendGotIt } from "@/lib/leads/got-it";
import { later } from "@/lib/later";
import { alertLater } from "@/lib/email/error-alert";
import imageLoader from "@/image-loader";
import LOOKS from "@/lib/leads/looks.json";
import { sha256Hex } from "@/lib/token";
import { logged } from "@/lib/utils";
import { TURNSTILE_FIELD, secretFor, stops, verifyTurnstile } from "@/lib/turnstile";
import {
  COOLDOWN_MS,
  DAILY_CAP,
  MAX,
  SHOOT_TYPES,
  cooldown,
  cooldownKey,
  dayKey,
  emailCopy,
  enquiry,
  enquiryKey,
  problems,
  waitPhrase,
  MAX_REFS,
  takePicks,
  takeUploads,
  visitContext,
} from "@/lib/leads/enquiry";
import { outbound } from "@/lib/net";
import { lockOp, type LockEnv } from "@/lib/lock/client";

/**
 * Handles a contact submission.
 *
 * The one rule here is that an enquiry must never disappear quietly. A form
 * that accepts a message and drops it is worse than no form at all — the
 * sender believes they have been in touch and waits. So:
 *
 *   - Validation happens on the server, not only in the browser.
 *   - The enquiry is written to the inbox /admin reads. The stored enquiry is
 *     the record; nothing is left for the sender to do afterwards.
 *   - If that write cannot happen — no binding in development, or the daily
 *     ceiling reached — the action says so plainly and hands back a `mailto:`
 *     the visitor can send themselves, instead of pretending it worked.
 *
 * A best-effort mail copy goes to Julian after the store (below). A mail
 * failure never turns a stored enquiry into an error.
 */

const TO = "contact@juliangigola.com";
/** The sending subdomain onboarded to Cloudflare Email Sending. See wrangler.jsonc. */
const FROM = "enquiries@notifications.juliangigola.com";

/**
 * A sender's identity for the cooldown, as a hash.
 *
 * Never the address itself: an IP is personal data, and "has this sender just
 * written?" is answered exactly as well by a hash. Salted with the day so the
 * keys cannot be matched against tomorrow's and fall out of use on their own.
 *
 * Falls back to the user agent where Cloudflare gives no address, which is
 * only ever development — a shared bucket there is the right failure, since
 * the alternative is no cooldown at all.
 */
async function senderHash(headers: Headers, day: string): Promise<string> {
  const ip = headers.get("cf-connecting-ip") ?? headers.get("x-real-ip") ?? headers.get("user-agent") ?? "unknown";
  return (await sha256Hex(`${day}:${ip}`)).slice(0, 32);
}

const SENT = "Thanks. Your note came in.";

type Values = { type: string; name: string; email: string; detail: string; message: string };
type Inbox = CloudflareEnv["INBOX"];
type Stored = ReturnType<typeof enquiry> & { context?: ReturnType<typeof visitContext>; picks?: string[]; files?: string[] };

export async function submitEnquiry(_prev: ContactState, formData: FormData): Promise<ContactState> {
  const read = (key: string) => String(formData.get(key) ?? "").trim();

  /* The honeypot.
   *
   * A field no person can see or tab to, so anything in it was put there by
   * something filling every input on the page. Answered with the same success
   * the form gives a real enquiry (telling a bot it was caught is telling
   * whoever wrote it what to change), and nothing is stored, so the inbox
   * stays clean and the write quota is not spent on it.
   */
  if (read("company") !== "") return { status: "sent", message: SENT };

  // /brand-inquiry posts `form=brand`: its extra answers are read and checked in lib/leads/brand-inquiry.ts, the rest is this pipeline.
  const brand = read("form") === "brand" ? brandEnquiry(read) : null;
  const values = brand?.values ?? readValues(read);
  // The planner's answers (lib/leads/shoot-brief.ts) join the message, so an answered brief may go with no words of its own.
  const plan = brand ? undefined : takeBrief(read("brief"));
  if (plan) values.message = [values.message, briefLines(plan)].filter(Boolean).join("\n\n");
  // Turnstile (lib/turnstile.ts): on the live site a post with no token, or a refused one, stops here, with the email
  // link so a person whose browser blocks the check can still reach me.
  const h = await headers();
  {
    const ip = h.get("cf-connecting-ip");
    const { env } = await getCloudflareContext({ async: true }).catch(() => ({ env: {} as Partial<CloudflareEnv> }));
    const secret = secretFor(env, h.get("host"));
    const v = await verifyTurnstile(read(TURNSTILE_FIELD), ip, secret);
    if (stops(v, secret))
      return {
        status: "error",
        values,
        message:
          v === "none"
            ? "The bot check did not finish. Try again, or use the email link below."
            : "That did not pass the bot check. Try again, or use the email link below.",
        mailto: mailtoFor((SHOOT_TYPES as readonly string[]).includes(values.type) ? values.type : "other", values),
      };
  }
  const errors = brand?.errors ?? problems(values);
  if (Object.keys(errors).length) {
    return {
      status: "error",
      errors,
      values,
      message: "Check the fields marked below.",
    };
  }

  const type = (SHOOT_TYPES as readonly string[]).includes(values.type) ? values.type : "other";
  const mailto = mailtoFor(type, values);

  try {
    const { env, cf } = await getCloudflareContext({ async: true });
    const inbox = env.INBOX;

    if (!inbox) {
      // No binding: `next dev` without the Cloudflare context, or a preview
      // built before the namespace existed. The form still behaves, and says
      // why.
      return {
        status: "unconfigured",
        values,
        message:
          "This build has no inbox attached, so nothing was stored. Your message is ready below. Open it and it will reach me directly.",
        mailto,
      };
    }

    // The stored copy is sealed (lib/leads/inbox-store.ts), never written plain. Without LEADS_KEY the form
    // refuses as recordLead does, before the cooldown or the day's count is spent, and hello@ hears of it.
    const seal = await sealerFor(env);
    if (!seal) {
      console.error("contact", "LEADS_KEY unset or malformed, enquiry not stored");
      await alertLater("contact: LEADS_KEY unset, enquiry not stored", new Error("LEADS_KEY unset or malformed"));
      return {
        status: "unconfigured",
        values,
        message: "Something went wrong storing that. Nothing was stored. Use the email link below and it will reach me directly.",
        mailto,
      };
    }

    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    const hash = await senderHash(h, day);

    const gate = await rateLimit(inbox, hash, now, values, mailto, env);
    if ("refused" in gate) return gate.refused;

    const country = typeof cf?.country === "string" ? cf.country : undefined;
    // The city Cloudflare places them in, never the address.
    const place = [cf?.city, cf?.region, country].filter((v) => typeof v === "string" && v).join(", ");
    const { stored, picks, uploads, lead } = await storeEnquiry(
      env,
      seal,
      formData,
      values,
      now,
      country,
      visitContext(read("context"), place),
      brand?.company,
      plan,
    );
    await countSend(inbox, hash, now, gate.today);
    const copied = await sendNotices(env, stored, picks, uploads);
    // The visitor's own "got it" note, once per stored inquiry. Never throws: a failed send is logged and the inquiry stands.
    const gotIt = await sendGotIt(env.CLIENT_EMAIL, stored);
    // Both mails in one lead write, after the answer: two writes to one key each waited out KV's second (LEAD_RETRY_MS).
    const at = new Date().toISOString();
    const mails = [
      ...(copied ? [{ event: { at, kind: "mail" as const, note: copied, mail: { to: "hello@" as const, kind: "inquiry" } } }] : []),
      ...(gotIt ? [{ event: { at, kind: "mail" as const, note: gotIt, mail: { to: "client" as const, kind: "got-it" } } }] : []),
    ];
    // With the reply desk on, a reply is drafted into hello@'s Gmail next (never sent), and that sends the one ping.
    // One chain: the lead is read, folded and written whole, so writes side by side would lose one.
    const told = !!formSource(formData.get("source"));
    await later(
      lead.then(async (r) => {
        const desk = replyDesk(env);
        const read = desk ? await readInquiry(desk, stored) : null;
        // The sorter read what the form did not say: its suggestion goes in with the mail lines, in the same write.
        const changes = mails.map((c, i) => (i === 0 && read?.sorted ? { ...c, suggest: read.suggest } : c));
        if (changes.length) await recordLead(env, stored.email, changes);
        if (read) await draftInquiry(env, seal, stored, read, r.status === "written" ? r : null, told);
      }),
    );

    return { status: "sent", message: SENT };
  } catch (err) {
    // Never swallow this: hand back a route that definitely works.
    console.error("contact: could not store the enquiry", String(err));
    await alertLater("contact: could not store the enquiry", err);
    return {
      status: "unconfigured",
      values,
      message: "Something went wrong storing that. Nothing was lost. Use the email link below and it will reach me directly.",
      mailto,
    };
  }
}

function readValues(read: (key: string) => string): Values {
  return {
    type: read("type"),
    name: read("name"),
    email: read("email"),
    // A booking's session chip, ahead of its date and place.
    detail: [read("session"), read("detail")].filter(Boolean).join(" · "),
    message: read("message"),
  };
}

/** The hand-written route, for every path that cannot store the enquiry. */
function mailtoFor(type: string, values: Values): string {
  const subject = `${type} inquiry from ${values.name}`;
  const body = [
    `Type: ${type}`,
    values.detail ? `Details: ${values.detail.slice(0, MAX.detail)}` : null,
    `From: ${values.name} <${values.email}>`,
    "",
    values.message,
  ]
    .filter((line) => line !== null)
    .join("\n");
  return `mailto:${TO}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** The day's count from the booking lock, taken and counted in one step so two sends at once cannot both pass the
    last place. Null when there is no lock or it cannot answer (a Worker not yet deployed with `take`): the KV count,
    racy but still a ceiling, stands in, so the form never opens wider than before. */
async function quotaFromLock(lock: LockEnv | undefined, now: number) {
  if (!lock?.BOOKING_LOCK) return null;
  try {
    return await lockOp(lock, "take", { key: "contact", day: new Date(now).toISOString().slice(0, 10), cap: DAILY_CAP });
  } catch (e) {
    console.error("contact: quota from KV", String(e));
    return null;
  }
}

/** The cooldown, then the daily ceiling. Either refuses, or hands back today's count. */
async function rateLimit(
  inbox: Inbox,
  hash: string,
  now: number,
  values: Values,
  mailto: string,
  lock?: LockEnv,
): Promise<{ refused: ContactState } | { today: number }> {
  /* The cooldown. One enquiry per sender every five minutes.
   *
   * Read before anything is written, so a sender inside the window costs a
   * single read and no writes at all. That is the point of the ceiling
   * below it: whatever gets through the cooldown is what the quota has to
   * survive. */
  const wrote = await inbox.get(cooldownKey(hash));
  const gate = cooldown(wrote ? Number(wrote) : null, now);
  if (!gate.ok) {
    return {
      refused: {
        status: "error",
        values,
        message: `That has been sent. If you have something to add, you can write again in ${waitPhrase(gate.waitSeconds)}, or use the email link below any time.`,
        mailto,
      },
    };
  }

  /* The ceiling. The cooldown is per sender and a spammer has more than one
   * address; this is what stands behind it. Counted rather than measured
   * because KV cannot be asked how many keys it holds without listing them
   * all, which is the expensive thing being avoided. */
  const held = await quotaFromLock(lock, now);
  const today = held ? held.count : Number((await inbox.get(dayKey(now))) ?? 0);
  if (held ? !held.ok : today >= DAILY_CAP) {
    // hello@ hears of it (once an hour while it stays shut): a flood and a busy day both look like this from outside.
    await alertLater(
      "contact form shut for today",
      `The contact form reached its ${DAILY_CAP} a day ceiling and now hands visitors the email link instead.`,
    );
    return {
      refused: {
        status: "unconfigured",
        values,
        message:
          "The form has taken an unusual number of messages today and has stopped accepting more. Nothing is lost. Use the email link below and it will reach me directly.",
        mailto,
      },
    };
  }
  return { today };
}

/** Writes the enquiry (the record), queues the lead, then stores the visitor's images beside it. */
async function storeEnquiry(
  env: CloudflareEnv,
  seal: Seal,
  formData: FormData,
  values: Values,
  now: number,
  country: string | undefined,
  context: ReturnType<typeof visitContext>,
  /** The brand inquiry's company: set on that form only. */
  company?: string,
  /** The planner's answers: they start the lead's Shoot plan. */
  brief?: ShootBrief,
) {
  const inbox = env.INBOX;
  const id = crypto.randomUUID();

  /* References (`components/reference-picks.tsx`): Julian's frames by
     path, and the visitor's own images, already shrunk in their browser.
     Checked here all the same: paths of the site's shape only, images
     only, and a ceiling on count and size. */
  const picks = takePicks(String(formData.get("picks") ?? ""));
  const uploads = await takeUploads(formData.getAll("refs"), MAX_REFS - picks.length);

  const stored: Stored = {
    ...enquiry(values, now, id, country),
    ...(context ? { context } : {}),
    ...(picks.length ? { picks } : {}),
    ...(uploads.length ? { files: uploads.map((f) => f.name.slice(0, 80)) } : {}),
  };
  // Sealed, with the summary sealed in its metadata so /admin can draw the whole inbox
  // from one request. See `lib/leads/inbox-store.ts`.
  const key = enquiryKey(now, id.slice(0, 8));
  await putEnquiry(inbox, seal, key, stored);
  // Held, so the mail logged below folds in after it, not over it.
  // The reply desk's draft sends the ping, once it is in Gmail (`draftInquiry`).
  const lead = recordLead(replyDesk(env) ? { ...env, VAPID_KEY: undefined } : env, stored.email, {
    event: { at: stored.at, kind: "inquiry", ref: key, note: stored.type },
    name: stored.name,
    // A service page's Inquire posts "session" with the shoot in `detail` (lib/leads/form-facts.ts).
    kind: formFacts(stored).shoot ?? stored.type,
    snippet: stored.message,
    refs: uploads.length,
    // The brand form names its own source; the rest take the visitor's answer, else where the visit came from.
    source: company ? BRAND_SOURCE : (formSource(formData.get("source")) ?? enquirySource(context)),
    ...(company ? { company } : {}),
    ...(brief ? { plan: briefPlan(brief, picks) } : {}),
    suggest: suggestFor(stored).suggest,
  });
  await later(lead);
  /* Their images beside it, for /admin's Inbox (`ref:<key>:<n>`, read
     and deleted with the message by `app/api/inbox/route.ts`). Best
     effort like the email: the enquiry is already stored. */
  try {
    await Promise.all(
      uploads.map(async (f, n) =>
        inbox.put(`ref:${key}:${n}`, await f.arrayBuffer(), {
          metadata: { type: f.type },
        }),
      ),
    );
  } catch (err) {
    console.error("contact: stored the enquiry but not its images", String(err));
  }
  return { stored, picks, uploads, lead };
}

/* The cooldown expires itself, so nothing has to clean it up. The counter
   is given two days so a message near midnight cannot be double-counted
   against a bucket that has already gone. Both are spam limits, not the
   record: KV refuses a second write to the day's key within a second, and
   that must not turn a stored enquiry into an error or skip the mail. */
async function countSend(inbox: Inbox, hash: string, now: number, today: number) {
  await inbox
    .put(cooldownKey(hash), String(now), {
      expirationTtl: Math.ceil(COOLDOWN_MS / 1000),
    })
    .catch(logged("contact: cooldown not written"));
  await inbox
    .put(dayKey(now), String(today + 1), {
      expirationTtl: 2 * 24 * 60 * 60,
    })
    .catch(logged("contact: day count not written"));
}

/* A copy to Julian's mail, so an enquiry reaches him where he already
   looks. Strictly after the store and strictly best-effort: the stored
   copy is the record, and a mail failure (the destination not yet
   verified, a quota, an outage) must never turn a sent enquiry into an
   error for the person who sent it. Logged so it shows in the Worker's
   observability, not surfaced. `replyTo` is hello@: the copy's Reply
   link writes to the enquirer with nothing quoted. No binding in `next dev`; the optional
   chain covers it. */
async function sendNotices(
  env: CloudflareEnv,
  stored: Stored,
  picks: string[],
  uploads: Awaited<ReturnType<typeof takeUploads>>,
): Promise<string | null> {
  try {
    const inline = await pickAttachments(picks, env.ASSETS);
    const files = [
      ...(await Promise.all(
        uploads.map(async (f) => ({
          content: await f.arrayBuffer(),
          filename: f.name.slice(0, 80),
          type: f.type,
          disposition: "attachment" as const,
        })),
      )),
      ...inline.map((a) => a.file),
    ];
    /* `to` although the binding already fixes the destination: the docs
       call it optional there, and the runtime threw "Email must have at
       least one recipient" on every enquiry until it was set. */
    const mail = (copy: ReturnType<typeof emailCopy>, attachments: typeof files) =>
      env.EMAIL?.send({
        to: TO,
        from: { name: "Julian Gigola website", email: FROM },
        ...copy,
        // hello@, never the client: see `replyLines` in lib/email/hello-mail.ts.
        replyTo: "hello@juliangigola.com",
        attachments,
      });
    const { subject, ...copy } = emailCopy(
      stored,
      LOOKS,
      inline.map((a) => a.src),
    );
    try {
      await mail({ subject, ...copy }, files);
    } catch (err) {
      // Images can push a mail past the size limit: the mail matters more, so it goes again without them, as `alertHello` does.
      if (!files.length) throw err;
      console.error("contact: mail with images failed, sending without them", String(err));
      const plain = emailCopy(stored, LOOKS);
      const note = `${files.length} image(s) were too large to attach. They are in the Inbox, or ask the client to email them.`;
      await mail({ ...plain, text: `${plain.text}\n\n${note}`, html: `${plain.html}<p>${note}</p>` }, []);
    }
    // The subject, for the lead log; null when nothing went out.
    return env.EMAIL ? subject : null;
  } catch (err) {
    console.error("contact: stored the enquiry but could not mail a copy", String(err));
    return null;
  }
}

/* The frames they picked from the work, attached and shown under their
   links. One that will not fetch is left out, not fatal: its link is
   still in the text.

   Not through the site's own `/cdn-cgi/image/` address: asked from inside
   the Worker it never answers, so nothing was attached. The file is read from the static assets instead, the 1080px
   copy where there is one so the mail stays small, or resized with
   `cf.image` (the Workers way) when the archive is on R2. */
async function pickAttachments(picks: string[], assets?: { fetch: typeof fetch }) {
  const got = await Promise.all(
    picks.map(async (src, i) => {
      try {
        const sized = imageLoader({ src, width: 1080, quality: 82 });
        const path = sized.replace(/^(?:https?:\/\/[^/]+)?\/cdn-cgi\/image\/[^/]+\//, "");
        const signal = AbortSignal.timeout(8000);
        const res = /^https?:/.test(path)
          ? await outbound(path, {
              signal,
              cf: { image: { width: 1600, quality: 82 } },
            } as RequestInit)
          : await assets?.fetch(new URL(path.replace(/^\/?/, "/"), "https://juliangigola.com"), { signal });
        if (!res?.ok) {
          console.error("contact: pick not attached", src, res?.status);
          return null;
        }
        return {
          src,
          file: {
            content: await res.arrayBuffer(),
            filename: src.split("/").slice(-2).join("-"),
            type: res.headers.get("content-type") ?? "image/jpeg",
            disposition: "inline" as const,
            contentId: `pick-${i}`,
          },
        };
      } catch (err) {
        console.error("contact: pick not attached", src, String(err));
        return null;
      }
    }),
  );
  return got.filter((a) => a !== null);
}
