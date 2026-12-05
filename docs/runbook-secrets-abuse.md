# Runbook: secrets and abuse

What to do when a key leaks, a secret needs rotating, or someone is hammering the site. Written 2026-12-05 against
`next` at f34960b, from the code, not from BASELINE.md. Closes the gaps BASELINE names as SEC-2 (what each secret
unlocks and how to rotate it) and ABU-12 (no runbook for blocking, raising limits and rotating secrets).

Claude never changes the Cloudflare, Stripe, Google or GitHub dashboards, and never sets a production secret. Every
step below that touches one is Julian's.

## 1. Setting a secret

Two Workers hold secrets:

| Worker | Config | Secrets |
| --- | --- | --- |
| `juliangigola` (the site) | `wrangler.jsonc` | every secret in section 2 |
| `juliangigola-booking` (lock, reminders, mail sync, `/m/*` tracking) | `worker/wrangler.jsonc` | `GCAL_OAUTH`, `BOOKING_SECRET`, `WORKER_KEY`, each the **same value** as on the site |

Each command prompts for the value, so nothing lands in shell history. Run them in the repo folder.

- **Routine** (the repo's usual way): `npx wrangler versions secret put <NAME>` makes a new version with the secret but
  does not deploy it. The next deploy carries it (a release, or ask JG - DEPLOY for an empty commit).
- **Emergency** (a leak): `npx wrangler secret put <NAME>` makes a new version and deploys it at once, with the code
  that is live now. Use this when the old value must stop working within minutes.
- **The booking Worker**: always `npx wrangler secret put <NAME> -c worker/wrangler.jsonc`. It is deployed by hand, so
  this is the only way a new value reaches it.
- **See what is set** (names only): `npx wrangler secret list` and `npx wrangler secret list -c worker/wrangler.jsonc`.
- **Local**: `.dev.vars` (git-ignored). Never commit a value; CI's gitleaks job scans the whole history on every push
  and would fail the build.

After any change, run the check in the row's last column.

## 2. Inventory: what each secret unlocks and how to rotate it

"Cost of rotating" is what breaks for people other than Julian when the value changes.

| Secret | Unlocks | Rotate | Cost of rotating | Check after |
| --- | --- | --- | --- | --- |
| `INBOX_KEY` | /admin and every desk, as `x-admin-key` (`lib/admin/vouch.ts`). Also what `scripts/import-notion.mjs` sends | New random value (`openssl rand -base64 32`), `secret put` | Every browser and script holding the old key is signed out: re-enter it in /admin and in your shell's `$env:INBOX_KEY`. Signing in with Access or a GitHub token is unaffected | /admin opens with the new key; a call with the old one gets 401 |
| `LEADS_KEY` | Decrypts every sealed KV row: leads, contracts, proofs, the activity log (`lib/seal.ts`). AES-GCM plus the HMAC behind each lead's id | **Do not rotate as routine.** See 3.2 | Every sealed row stops opening: leads drop out of the list, contracts and proof pages show "not available", logs answer 500. There is no re-seal script | The Leads desk lists leads |
| `BOOKING_SECRET` | Signs clients' reschedule and cancel links (`lib/booking/manage-link.ts`) and the mail open/click tracking links (`lib/leads/mail/track.ts`). On both Workers | New random value, `secret put` on **both** Workers, booking Worker first | Every manage link in a confirmation already sent stops opening; tracking on mail already sent stops counting. Clients can reply to their confirmation instead | Book a test free call, open its manage link |
| `WORKER_KEY` | The booking Worker's bearer when it calls the site: Gmail sync, mail, Sheet, the weekly mail, proof daily | New random value, `secret put` on **both** Workers within a minute of each other | Until both match, the 10-minute Gmail sync and the hourly jobs get 401 and skip a round. No client sees it | Next `*/10` cron: `npx wrangler tail juliangigola-booking` shows no 401 |
| `GCAL_OAUTH` | hello@'s Calendar, Gmail (read, drafts, signature) and the site's own Sheet. JSON `{client_id, client_secret, refresh_token}` (`lib/google.ts`) | `node scripts/gsc-auth.mjs <client.json> cal` (saves to both Workers; deploy the booking Worker first). If leaked: revoke the old grant at myaccount.google.com, Security, Third-party access, and reset the client secret in Google Cloud | Booking and the desk's mail stop for the minutes between revoke and the new value. Free calls answer an error, not a wrong slot | /book shows open slots |
| `GSC_OAUTH` | Search Console, read only, for /admin SEO and Traffic | `node scripts/gsc-auth.mjs <client.json>` | /admin's search numbers are blank until set | /admin Traffic shows Search Console |
| `BING_API_KEY` | Bing Webmaster data for /admin Traffic | Bing Webmaster Tools, Settings, API access, regenerate; `secret put` | Bing numbers blank until set | /admin Traffic shows Bing |
| `CF_ANALYTICS_TOKEN` | Cloudflare analytics reads (Traffic, the beacon). Should be a read-only API token | Cloudflare, My Profile, API Tokens, Roll; `secret put` | Traffic and SEO tabs blank until set | /admin Traffic loads |
| `NOTION_TOKEN` | The Notion Business Hub: leads, bookings, contracts are copied there | notion.so/my-integrations, the integration, refresh the secret; `secret put` | New leads and bookings miss Notion until set; nothing is lost on the site | Send a test enquiry; it shows in Notion |
| `STRIPE_SECRET_KEY` | Creating, reading and refunding deposits and gallery payments | Stripe, Developers, API keys, roll the key (Stripe can keep the old one alive for a set time: pick a short one if leaked); `secret put` | Deposits fail (503) while the site holds a dead key, so set the new one first, then expire the old | A test-mode deposit, or /admin Money loads |
| `STRIPE_WEBHOOK_SECRET` | Checking that `/api/stripe` calls really come from Stripe | Stripe, Developers, Webhooks, the endpoint, roll the signing secret; `secret put` | Paid deposits are not marked paid while the values differ. Stripe retries for days, so nothing is lost once they match | Stripe's endpoint page shows 2xx after the next event |
| `VAPID_KEY` | Web push to the Leads app (`lib/leads/web-push.ts`) | `node scripts/vapid-setup.mjs` | Every subscribed device stops getting pushes: turn notifications on again on the desk on each device | A test enquiry pings the phone |
| `TURNSTILE_SECRET` | Verifying the bot check on contact, free calls and gallery passwords (`lib/turnstile.ts`) | Cloudflare, Turnstile, widget "juliangigola.com forms", rotate the secret key; `secret put` | **Never leave it unset on the live site.** The code then verifies real tokens with Cloudflare's test secret, which is not meant for real tokens. Unverified here: whether that passes everyone or refuses everyone. Either is wrong, so set the new value straight away | Send the contact form from a normal browser |
| `GITHUB_TOKEN` | Lets /admin publish to the repo (`app/api/admin/github`). Fine-grained, this repo only, Contents read and write, **expires after 1 year** | github.com, Settings, Developer settings, Fine-grained tokens, regenerate; `secret put` | /admin can't publish until set (503) | Publish a no-op edit from /admin |
| `ACCESS_TEAM`, `ACCESS_AUD`, `ACCESS_SERVICE_ID` | Which Cloudflare Access sign-ins /admin trusts (`lib/admin/access.ts`). Config more than secrets: none signs anything | Only when the Access app is recreated: see `docs/admin-access.md` step 4 | Wrong values: /admin falls back to the admin key or a GitHub token | /admin opens after the Access login |

Public, not secret: `NEXT_PUBLIC_STRIPE_PK`, the Turnstile site key in `lib/turnstile.ts`, the `NEXT_PUBLIC_IMAGE_CDN*`
values.

Calendar reminders worth setting: `GITHUB_TOKEN` expiry (a year from when it was made), and `/.well-known/security.txt`
Expires (2027-11-25, BASELINE SEC-12).

## 3. A secret leaked

A secret counts as leaked once it has been anywhere outside its store: pasted in a chat, an agent transcript, a
screenshot, a ticket, a commit. Rotate it the same day.

### 3.1 Any secret but `LEADS_KEY`

1. Make the new value at the provider (or `openssl rand -base64 32` for the site's own keys).
2. `npx wrangler secret put <NAME>` (and `-c worker/wrangler.jsonc` where section 1 says both Workers).
3. Revoke or expire the old value at the provider, where there is one (Stripe, Google, GitHub, Notion, Cloudflare).
4. Run the row's check.
5. If it was in a commit: rotating is the fix. Rewriting history does not un-leak it, and GitHub's secret scanning and
   CI's gitleaks will keep flagging the old commit; mark that alert as revoked in GitHub.
6. Write the date and the secret's name (never the value) in `docs/decisions.md`.

### 3.2 `LEADS_KEY`

Changing it locks every sealed lead, contract, proof and log away for good, because nothing in the code re-seals rows
under a new key. So:

1. **Judge the exposure.** The key alone opens nothing: a reader also needs the KV data, which takes a Cloudflare
   account login or an API token that can read KV. If neither leaked, first rotate any Cloudflare API token that can
   read KV, and check Cloudflare's audit log for logins you don't recognise.
2. **If the KV data could have been read too**, rotating now protects only future rows. Before rotating, have a
   re-seal script written and reviewed (read every sealed row with the old key, write it with the new one, keep the
   old key in a second secret until it finishes). That is a code change for a PR, not a dashboard step.

## 4. Someone is abusing the site

### 4.1 What already stops it (no action needed)

| Where | Limit | Code |
| --- | --- | --- |
| Every public write (free call, deposit start and its polls, contract signature, gallery password, picks) | 5 a minute per address per kind, and 5 a minute per target (a link, a gallery, an email typed in), counted per Cloudflare location | `PUBLIC_WRITE_LIMIT` in `wrangler.jsonc`, `limited` and `limitedFor` in `lib/http.ts` |
| Contact form | Turnstile, a honeypot, one enquiry per sender per 5 minutes, 200 a day site-wide, then the form offers a mailto | `lib/leads/enquiry.ts` (`COOLDOWN_MS`, `DAILY_CAP`), `lib/leads/enquiry-action.ts` |
| Free calls | Turnstile, 2 a day per email, 5 a day per network address | `CALLS_PER_EMAIL`, `CALLS_PER_IP` in `app/api/book/route.ts` |
| Gallery password | 5 wrong tries a minute per gallery shuts the gate for a minute; with the gallery's Bot check switch on, Turnstile from the third wrong try | `lib/proofs/gallery-api.ts` |
| Delivery downloads | 120 a minute per address, 1,200 a minute per delivery | `DOWNLOAD_LIMIT`, `DOWNLOAD_LIMIT_GALLERY` |
| Request bodies | 64 KB on public booking and gallery routes, 8 KB on the beacon | `bodyOf`, `textOf` in `lib/http.ts` |

Every limit answers 429 with `Retry-After: 60`. When Cloudflare's Turnstile check is down, forms go through anyway (a
lost lead costs more than one bot) and the limits above still apply.

### 4.2 Find out who and where

- `npx wrangler tail juliangigola --format pretty`: live requests and errors. Add `--search <text>` to narrow it.
- Cloudflare, juliangigola.com, Security, Events / Analytics: top IPs, ASNs, countries and paths for the last day.
- Look for: many 429s from one place (the limits are working, maybe nothing to do), many 403 "bot check" answers, or
  one path (a 404 scanner) eating Worker time. Every HTML request runs the Worker, so scanners cost Worker time even
  when they get a 404.

### 4.3 Block it

There is no in-app block list. Blocking is a WAF custom rule on the zone, in the dashboard (the zone used 2 of its 5
free custom rules as of 2026-12-01; check before adding).

1. Cloudflare, juliangigola.com, Security, WAF, Custom rules, Create rule.
2. Match the narrowest thing that catches it: `ip.src eq <ip>`, `ip.src in {<cidr>}`, `ip.src.asnum eq <asn>`, or a
   path plus a country. Prefer **Managed Challenge** over **Block** for anything wider than one IP: real people pass a
   challenge, so a wrong guess costs little.
3. Name it with the date and why (`2026-12-05 contact spam from AS12345`), so it can be taken off later.
4. Watch Security Events for ten minutes to see it match.
5. Take it off once the burst is over; a rule kept forever is the next false positive.

Wider switches, same dashboard: Security, Bots (Bot Fight Mode, off as of 2026-12-01), and Security, Settings, Under
Attack mode for a flood. Under Attack challenges every visitor, Julian included: turn it off once the flood stops.

For a gallery under password guessing, also turn on that gallery's **Bot check** switch on the Proofs desk.

### 4.4 Raise or lower a limit

All of these are code changes: edit, PR to `next`, release. None is a dashboard toggle.

| Limit | Where to change it |
| --- | --- |
| The per-minute bindings | `ratelimits` in `wrangler.jsonc` (`limit`, `period`; the period can only be 10 or 60 seconds). Keep each `namespace_id` so counts carry over |
| Contact cooldown and daily ceiling | `COOLDOWN_MS`, `DAILY_CAP` in `lib/leads/enquiry.ts`. The ceiling guards KV's 1,000 free writes a day (an enquiry costs two), so don't raise it past about 400 on the free plan |
| Free calls a day | `CALLS_PER_EMAIL`, `CALLS_PER_IP` in `app/api/book/route.ts` |
| Gallery wrong-password lock | `passlock` and `passmiss` in `lib/proofs/gallery-api.ts` |

If a real client hits a limit, most clear in a minute; the contact ceiling clears at midnight UTC. The mailto fallback
is there so nobody is stuck in the meantime.

## 5. Known gaps (not fixed here)

From BASELINE.md, still true in the code on 2026-12-05:

- Nothing alerts Julian when a limit trips: contact's 200-a-day ceiling refuses everyone silently (ABU-6), and nothing
  caps a day except contact's and free calls' KV counters (ABU-2).
- `x-admin-key` has no rate limit, and gallery passwords have no growing lock-out (ABU-8).
- No per-day byte budget for enquiry uploads (ABU-7).
- No re-seal path for `LEADS_KEY` (3.2 above).
