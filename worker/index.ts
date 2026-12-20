/* ── juliangigola-booking: the Worker that holds the booking lock ──
 * Deployed on its own (`npx wrangler deploy -c worker/wrangler.jsonc`),
 * never by Workers Builds. The site's Worker reaches the lock through its
 * BOOKING_LOCK binding (`script_name`).
 * Hourly, `scheduled` mails the day-before reminders (`remind`). Every ten
 * minutes it asks the site to fold hello@'s new Gmail into leads
 * (`app/api/leads/gmail`), so leads, their key and Gmail stay on the site,
 * then to copy the desk to the Google Sheet (`app/api/leads/sheet`).
 * That ten-minute run also asks for the one follow-up mail to people who left the booking page (`app/api/leads/abandon`, off
 * unless ABANDON_MAIL_ON is "1" on the site).
 * Hourly it also asks the site to push the inquiries he owes a reply (`app/api/leads/owed`).
 * Mondays at 16:00 and 17:00 UTC, whichever is 9 AM Pacific asks the site
 * to mail hello@ the week (`app/api/leads/weekly`). Hourly too, the 9 AM
 * Pacific run asks for the galleries' daily summary (`app/api/proof/daily`),
 * and `health` loads the site's main pages, mailing hello@ from book@ when one
 * fails. It goes through SITE, so it proves the site's Worker answers, not DNS.
 * `googleCheck` asks the site whether hello@'s Google token works, and at
 * 9 AM Pacific whether Gmail's sorting filters are there (`app/api/health/google`).
 * `igTaps` asks Instagram for the profile link's taps once a day, at 3 AM Pacific (secret IG_ACCESS_TOKEN here, numbers in
 * the INBOX KV the site reads for /admin's Traffic tab).
 * Its one route, juliangigola.com/m/*, is email tracking (`mailTrack`): the
 * open pixel and the click redirect of `lib/leads/mail/track.ts`.
 * ─────────────────────────────────────────────────────────────── */

import { type BookingEnv } from "../lib/booking/engine";
import { lockOp } from "../lib/lock/client";
import { logged } from "../lib/utils";
import { manageLinks } from "../lib/booking/manage-link";
import { sendWaitlist } from "../lib/booking/waitlist";
import { confirmOf, sendConfirm } from "../lib/booking/confirm";
import { TZ } from "../lib/time-zone";
import { igTapsJob, type TapsEnv } from "../lib/analytics/ig-taps";
import { scrubConsole } from "../lib/scrub";
import { proxyOf, safeTarget, verifyTrack, type TrackHit } from "../lib/leads/mail/track";

export { BookingLock } from "./booking-lock";

// Logs carry no addresses, phone numbers or keys (`lib/scrub.ts`).
scrubConsole();

type Ctx = { waitUntil(p: Promise<unknown>): void };
type Env = Pick<BookingEnv, "BOOKING_LOCK" | "CLIENT_EMAIL" | "BOOKING_SECRET"> & {
  WORKER_KEY?: string;
  SITE?: CloudflareEnv["ASSETS"];
} & TapsEnv;

/** Mails every reminder and heads-up due now, then marks it, so the next hour skips it. A failed send is marked missed and
    tried once more the next hour; that retry is marked done before it sends, so nobody is ever mailed twice, and if it
    fails too hello@ hears. Returns how many went out. */
export async function remind(env: Env) {
  return (await mailDue(env, "due", "reminded", "reminder")) + (await mailDue(env, "dueHeads", "headed", "headsup"));
}

async function mailDue(env: Env, due: "due" | "dueHeads", mark: "reminded" | "headed", kind: "reminder" | "headsup") {
  const { records } = await lockOp(env, due, null);
  let out = 0;
  for (const r of records) {
    const retry = !!(mark === "reminded" ? r.remindFailed : r.headsFailed);
    if (retry) await lockOp(env, mark, r.id);
    const sent = await sendConfirm(env.CLIENT_EMAIL, { kind, ...confirmOf(r, await manageLinks(env.BOOKING_SECRET, r)) });
    if (!sent) {
      if (!retry) await lockOp(env, "missed", { id: r.id, kind: mark });
      // Booking id, time and kind only: no client address (`lib/scrub.ts`).
      else
        await mailHello(env, `${kind === "reminder" ? "Reminder" : "Heads-up"} not sent: ${r.session}, ${pacific(r.start)}`, [
          `The ${kind === "reminder" ? "day-before reminder" : "refund heads-up"} for the ${r.session} booking at ${pacific(r.start)} failed twice and will not be tried again.`,
          `Booking ${r.id}: https://juliangigola.com/admin/leads`,
        ]);
      continue;
    }
    if (!retry) await lockOp(env, mark, r.id);
    out++;
    await logSent(env, r.email, sent, r.id, kind);
  }
  return out;
}

/** A start time as hello@ reads it, in Pacific time. */
const pacific = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/** Mails hello@ from book@, the Worker's alerts. Never throws. */
const mailHello = async (env: Env, subject: string, lines: string[]) =>
  env.CLIENT_EMAIL
    ?.send({
      to: "hello@juliangigola.com",
      from: { name: "Julian Gigola website", email: "book@juliangigola.com" },
      subject,
      text: [...lines, "", "Checked by the booking Worker's hourly run. Logs: npx wrangler tail juliangigola"].join("\n"),
    })
    .catch(logged("health mail"));

/** POSTs to the site's `path` with the Worker's key, a JSON `body` when given. Logs a failure under `label`, never throws. */
async function askSite(env: Env, path: string, label: string, body?: unknown) {
  if (!env.SITE || !env.WORKER_KEY) return;
  const json = body === undefined ? {} : { "content-type": "application/json" };
  const res = await env.SITE.fetch(`https://juliangigola.com${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.WORKER_KEY}`, ...json },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch((e: unknown) => (console.error(label, String(e)), null));
  if (res && !res.ok) console.error(label, res.status);
}

const pacificHour = (now: Date) =>
  Number(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(now));

/** Whether it is the 9 o'clock hour in Pacific time: the cron fires at both UTC hours DST can put it on. */
export const isNineAmPacific = (now: Date) => pacificHour(now) === 9;

/** Once a day, at 3 AM Pacific, asks Instagram how often the profile link was tapped and keeps it in KV (`lib/analytics/ig-taps.ts`,
    read by /api/traffic). The job never throws; the catch is for anything unforeseen, and prints no detail, as the token is in play. */
export async function igTaps(env: Env, now = new Date()) {
  if (pacificHour(now) === 3) await igTapsJob(env, now).catch(() => console.error("ig taps failed"));
}

/** Tells the site's lead desk a reminder went out (the lead key lives there). Never throws. */
const logSent = (env: Env, email: string, subject: string, booking: string, kind: string) =>
  askSite(env, "/api/leads/mail", "lead log", { email, subject, kind, booking });

/** Asks the site to read hello@'s new mail into leads. Logs Google's failure, never throws. */
export const syncMail = (env: Env) => askSite(env, "/api/leads/gmail", "gmail sync");

/** Asks the site to copy the lead desk to the Sheet; it skips when nothing changed. Never throws. */
export const copySheet = (env: Env) => askSite(env, "/api/leads/sheet", "sheet sync");

/** Asks the site to index a few more past replies for the reply desk; it answers off when REPLY_DESK is unset. Never throws. */
export const replyBackfill = (env: Env) => askSite(env, "/api/leads/reply", "reply backfill");

/** Asks the site to push the inquiries he owes a reply (`lib/leads/reply-owed.ts`); it pings each at most daily. Never throws. */
export const replyOwed = (env: Env) => askSite(env, "/api/leads/owed", "reply owed");
/** Asks the site to send the one follow-up to people who left the booking page; it answers off unless ABANDON_MAIL_ON is set. Never throws. */
export const abandonFollowUp = (env: Env) => askSite(env, "/api/leads/abandon", "abandon mail");

/** Asks the site to mail hello@ the week, at 9 AM Pacific only. Never throws. */
export async function weekly(env: Env, now = new Date()) {
  if (isNineAmPacific(now)) await askSite(env, "/api/leads/weekly", "weekly mail");
}

/** Asks the site for the galleries' daily summary, at 9 AM Pacific only. Never throws, so the reminders beside it always run. */
export async function daily(env: Env, now = new Date()) {
  if (isNineAmPacific(now)) await askSite(env, "/api/proof/daily", "gallery summary");
}

/** Pages the hourly check loads: the home page, booking and the work. */
export const HEALTH_PATHS = ["/", "/book", "/portfolio"];

/** Loads each page through SITE; a throw, a 5xx or a 4xx mails hello@ from book@ (at most hourly while it lasts). Never throws. */
export async function health(env: Env) {
  if (!env.SITE) return [];
  const bad: string[] = [];
  for (const path of HEALTH_PATHS) {
    const res = await env.SITE.fetch(`https://juliangigola.com${path}`, { redirect: "manual" }).catch((e: unknown) => String(e));
    if (typeof res === "string") bad.push(`${path}: ${res.slice(0, 200)}`);
    else if (res.status >= 400) bad.push(`${path}: ${res.status}`);
  }
  if (bad.length) await mailHello(env, `Site check failed: ${bad.length} of ${HEALTH_PATHS.length} pages`, bad);
  return bad;
}

/** Asks the site whether hello@'s Google token still works, and at 9 AM Pacific whether the Gmail filters that sort the site's
    mail are still there (`lib/google-health.ts`). Problems mail hello@ from book@, so at most hourly while they last. A site
    that does not answer is `health`'s to report, so that is only logged. Never throws. */
export async function googleCheck(env: Env, now = new Date()) {
  if (!env.SITE || !env.WORKER_KEY) return [];
  const res = await env.SITE.fetch("https://juliangigola.com/api/health/google", {
    method: "POST",
    headers: { authorization: `Bearer ${env.WORKER_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ filters: isNineAmPacific(now) }),
  }).catch((e: unknown) => (console.error("google check", String(e)), null));
  if (!res) return [];
  if (!res.ok) return (console.error("google check", res.status), []);
  const { problems = [] } = (await res.json().catch(() => ({}))) as { problems?: string[] };
  if (problems.length) await mailHello(env, `Google check failed: ${problems.length} problem${problems.length > 1 ? "s" : ""}`, problems);
  return problems;
}

const GIF = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (c) => c.charCodeAt(0));
const NO_STORE = { "cache-control": "no-store, no-cache, must-revalidate, private", "x-robots-tag": "noindex" };

/** Keeps one open or click in the lock, after the answer has gone. Never throws. */
function keepHit(env: Env, ctx: Ctx, track: string, req: Request, kind: TrackHit["kind"], url?: string) {
  const ua = req.headers.get("user-agent") ?? "";
  const asn = (req as Request & { cf?: { asn?: number } }).cf?.asn;
  const hit: TrackHit = { kind, at: new Date().toISOString(), proxy: proxyOf(ua, asn), ua: ua.slice(0, 200), ...(url ? { url } : {}) };
  ctx.waitUntil(lockOp(env, "mailHit", { track, hit }).catch(logged("mail hit")));
}

type Build = { BUILD_SHA?: string; BUILD_VERSION?: string };

/**
 * /m/build answers the deployed commit and version.
 * /m/o/<id>.gif answers the 1x1 gif and /m/c/<id>?u= redirects to `u` when it
 * is on juliangigola.com (400 otherwise, so it is never an open redirect).
 * A hit is kept only when the id is one we signed; either way the reader gets
 * the image or the page. Everything else here is a 404.
 */
export async function mailTrack(req: Request, env: Env & Build, ctx: Ctx) {
  const url = new URL(req.url);
  // The release stamps these at deploy (`scripts/release.sh`); live-check reads them.
  if (url.pathname === "/m/build")
    return Response.json({ sha: env.BUILD_SHA ?? null, version: env.BUILD_VERSION ?? null }, { headers: NO_STORE });
  let m = /^\/m\/o\/([^/]+)\.gif$/.exec(url.pathname);
  if (m) {
    const track = await verifyTrack(env.BOOKING_SECRET, m[1]);
    if (track) keepHit(env, ctx, track, req, "open");
    return new Response(GIF, { headers: { "content-type": "image/gif", ...NO_STORE } });
  }
  m = /^\/m\/c\/([^/]+)$/.exec(url.pathname);
  if (m) {
    const target = safeTarget(url.searchParams.get("u"));
    if (!target) return new Response("Bad link.", { status: 400, headers: NO_STORE });
    const track = await verifyTrack(env.BOOKING_SECRET, m[1]);
    if (track) keepHit(env, ctx, track, req, "click", target);
    return new Response(null, { status: 302, headers: { location: target, ...NO_STORE } });
  }
  return new Response("Not found.", { status: 404 });
}

export const HOURLY = "0 * * * *";
export const WEEKLY = "0 16,17 * * 1";

const worker = {
  fetch: mailTrack,
  scheduled: (event: { cron: string }, env: Env, ctx: Ctx) =>
    ctx.waitUntil(
      event.cron === HOURLY
        ? Promise.all([remind(env), sendWaitlist(env), daily(env), health(env), googleCheck(env), replyOwed(env), igTaps(env)])
        : event.cron === WEEKLY
          ? weekly(env)
          : syncMail(env).then(() => Promise.all([copySheet(env), replyBackfill(env), abandonFollowUp(env)])),
    ),
};

export default worker;
