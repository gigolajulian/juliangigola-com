/**
 * Worker secrets, which `wrangler types` cannot know about.
 *
 * A secret is set with `wrangler secret put` and deliberately does not appear
 * in `wrangler.jsonc` — so the generated `cloudflare-env.d.ts` has no way to
 * see it. Declared here by hand, merged into the same interface.
 *
 * Optional, every one of them: the type has to admit that a secret may not be
 * set, because that is exactly the case the code has to handle.
 *
 * Run `wrangler types` without a local `.dev.vars`: it reads that file and
 * writes its secrets into `cloudflare-env.d.ts` as required strings.
 */
interface CloudflareEnv {
  /**
   * The old admin key. Nothing reads it since /admin went Access-only (`refuseAdmin` in `lib/admin/vouch.ts`):
   * delete it from the Worker, then drop this line.
   */
  INBOX_KEY?: string;

  /** Seals leads, proofs and contracts (`lib/seal.ts`). Set with `wrangler secret put LEADS_KEY`. */
  LEADS_KEY?: string;

  /** The previous LEADS_KEY, only while a rotation is under way: rows sealed under it still open until
   *  POST /api/leads/reseal has sealed them again. Delete it once that answers done (`lib/seal.ts` SealKeys). */
  LEADS_KEY_OLD?: string;

  /** The key lead ids (HMACs of addresses, in KV key names) are made from. Unset: LEADS_KEY. Set it to the first
   *  LEADS_KEY before the first rotation and keep it, so `lead:<id>` and `gone:<id>` rows keep their names. */
  LEADS_ID_KEY?: string;

  /** Signs Web Push for /admin's lead alerts (`app/api/leads/push/route.ts`). Set with `wrangler secret put VAPID_KEY`. */
  VAPID_KEY?: string;

  /**
   * Reads the site's own Cloudflare analytics for /admin's Traffic tab
   * (`app/api/traffic/route.ts`). A Cloudflare API token with Account
   * Analytics Read and Zone Analytics Read, nothing else. Set with:
   *
   *   wrangler secret put CF_ANALYTICS_TOKEN
   */
  CF_ANALYTICS_TOKEN?: string;

  /**
   * Google Search Console, read-only, for the same tab: JSON
   * `{client_id, client_secret, refresh_token}` for hello@. Made and set by
   * `node scripts/gsc-auth.mjs <client.json>`.
   */
  GSC_OAUTH?: string;

  /**
   * The Instagram User token (Instagram API with Instagram Login, 60 days) for the profile link's tap counts on the same tab.
   * Only the booking Worker reads it (`igTaps` in `worker/index.ts`). Set with:
   *
   *   npx wrangler secret put IG_ACCESS_TOKEN -c worker/wrangler.jsonc
   */
  IG_ACCESS_TOKEN?: string;

  /** Bing Webmaster Tools API key (Settings > API access), for the same tab. */
  BING_API_KEY?: string;

  /**
   * Stripe's secret key for the $100 deposit (`lib/booking/deposit.ts`). Test mode
   * (`sk_test_`) until Julian says live. Unset, deposits are off. Set with:
   *
   *   wrangler versions secret put STRIPE_SECRET_KEY
   */
  STRIPE_SECRET_KEY?: string;

  /**
   * Signs Stripe's webhook (`app/api/stripe/route.ts`): the endpoint's
   * `whsec_` secret from Stripe > Developers > Webhooks. Set with:
   *
   *   wrangler versions secret put STRIPE_WEBHOOK_SECRET
   */
  STRIPE_WEBHOOK_SECRET?: string;

  /**
   * hello@'s Google Calendar for the site's own booking engine
   * (`lib/google.ts`): JSON `{client_id, client_secret, refresh_token}` of an
   * Internal OAuth client, scopes calendar.events, calendar.freebusy and
   * gmail.readonly (his own replies on the lead desk, `lib/leads/sync/gmail-sync.ts`).
   * Made and set by `node scripts/gsc-auth.mjs <client.json> cal`.
   */
  GCAL_OAUTH?: string;

  /**
   * Signs the client's reschedule and cancel links (`lib/booking/manage-link.ts`).
   * Any long random string. Unset, the mail carries no links. Set with:
   *
   *   wrangler versions secret put BOOKING_SECRET
   */
  BOOKING_SECRET?: string;

  /**
   * The booking Worker's bearer on its calls to the site (`worker/index.ts` over SITE; `refuseWorker` in
   * `lib/admin/vouch.ts` checks it). Its own value, set on both Workers, never BOOKING_SECRET's:
   *
   *   wrangler secret put WORKER_KEY
   *   wrangler secret put WORKER_KEY -c worker/wrangler.jsonc
   */
  WORKER_KEY?: string;

  /**
   * The only addresses a campaign batch may draft to (`app/api/leads/campaign`), comma separated: Julian's own
   * test addresses while client mail is on hold (MAIL PROTO PLAN-campaigns.md). Unset, the batch drafts nothing.
   *
   *   wrangler versions secret put MAIL_PROTO_TO
   */
  MAIL_PROTO_TO?: string;
  /**
   * The Lightroom plugin's own key: the bearer it publishes client galleries with, on /api/proof only
   * (`lib/proofs/desk-api.ts`). Rotate with `wrangler versions secret put LIGHTROOM_KEY` and paste the new one in the plugin.
   */
  LIGHTROOM_KEY?: string;
  /**
   * The Claude API key for the lead page's Ask Claude (`lib/leads/ask.ts`). Each press is one paid call. Unset, the
   * button answers that it is not set up and calls nothing.
   *
   *   wrangler versions secret put ANTHROPIC_API_KEY
   */
  ANTHROPIC_API_KEY?: string;
  /**
   * Cloudflare Access for /admin (`lib/admin/access.ts`). Not secret, but set the same way so a deploy keeps them:
   *
   *   wrangler versions secret put ACCESS_TEAM   (the team name, e.g. `jg` for jg.cloudflareaccess.com)
   *   wrangler versions secret put ACCESS_AUD    (the Access app's AUD tag; several comma-separated)
   *
   * Unset, nothing gets into /admin: Access is its only sign-in.
   */
  ACCESS_TEAM?: string;
  ACCESS_AUD?: string;
  /** The Client ID of QA's Access service token: it opens /admin on workers.dev previews only. */
  ACCESS_SERVICE_ID?: string;
  /** The Client ID of Claude's drafts-only Access service token: POST /api/leads/draft and GET /api/admin/leads (the leads, read only), nothing else. */
  ACCESS_DRAFT_ID?: string;
  /** The AUD tag of the JG Desk connector's own Access app (mcp.juliangigola.com, Managed OAuth): opens /api/admin/mcp there and nothing else (`lib/admin/mcp.ts`). */
  MCP_ACCESS_AUD?: string;
  /**
   * Julian's other sign-in addresses, comma-separated: Access may sign him in under one of these instead of hello@
   * (`lib/admin/access.ts`). A secret so the public repo never names them: `wrangler versions secret put ADMIN_EMAILS`.
   */
  ADMIN_EMAILS?: string;

  /**
   * The GitHub token /admin publishes with, server-side (`app/api/admin/github`): fine-grained, this repo only,
   * Contents read and write. The browser never holds it. Set with `wrangler versions secret put GITHUB_TOKEN`.
   */
  GITHUB_TOKEN?: string;

  /**
   * The reply desk (`lib/leads/reply/ingest.ts`): "1" turns it on. Unset, the Gmail sync reads no bodies and nothing
   * reaches D1 `jg-mail` or Workers AI. Set with `wrangler versions secret put REPLY_DESK` only after the privacy page
   * names the desk (BASELINE.md PRIV-4).
   */
  REPLY_DESK?: string;

  /**
   * "Give a session" (`lib/booking/gift.ts`): "1" turns gift sales and codes on, and only with a Stripe TEST key. Unset: the
   * gift routes answer 503 and the deposit step refuses a code. Live money for gifts waits for Julian.
   */
  GIFTS_ON?: string;

  /** "1" lets the Worker's ten-minute run send the one follow-up mail to people who left the booking page (`lib/leads/abandon.ts`). Unset: no mail. */
  ABANDON_MAIL_ON?: string;

  /** Turnstile's secret for the real widget (lib/turnstile.ts). Unset: Cloudflare's always-pass test secret. */
  TURNSTILE_SECRET?: string;
}
