# Reply desk runbook

The reply desk keeps hello@'s mail sorted and sealed in D1 `jg-mail` and, from step 3, drafts replies in Julian's voice with Workers AI.

## Off by default
Nothing runs until the Worker secret `REPLY_DESK` is `1`. Unset, the Gmail sync reads headers only (as before), no body is read, nothing reaches D1 or Workers AI, and `POST /api/leads/reply` answers `{ off: true }`.

## Turning it on (Julian's call, in this order)
1. The privacy page names the desk (the paragraph under "If you email me directly", Cloudflare's line in the provider list, and the one-year line under how long things are kept). That change ships first.
2. `npx wrangler d1 migrations apply jg-mail --remote` (applies 0002, the backfill cursor), then `npx wrangler versions secret put REPLY_DESK` with the value `1`, then deploy.
3. The 10-minute cron starts: new mail is sorted and stored; `POST /api/leads/reply` indexes his sent replies from the last 3 years, 5 threads a run, until D1 `cursor` row `backfill` reads `done`. The backfill stops 2,000 neurons short of the cap so live mail always has its share.

## Site inquiries
With the desk on, an inquiry from the contact form (`lib/leads/reply/inquiry.ts`) is also drafted: the lead gets `suggest` (kind of shoot, session, price from content/site.json and content/rates.json), a tracked Gmail draft goes into hello@'s Drafts (never sent, no thread: the form is not a Gmail mail), the lead logs it as `drafted` with `by: "claude"`, and one ping says "Draft ready" (or "New inquiry" when no draft was made). Nothing is stored in D1 for it. With the desk off, the inquiry pings "New inquiry" as before and only `suggest` is kept.

## The iCloud tone import (once, after it is on)
`MAIL PROTO\reply-desk\examples-icloud.json` (his own older replies, never committed). From his signed-in browser on juliangigola.com/admin, in the console, 40 rows per call:
```js
const rows = /* paste the file's array */;
for (let i = 0; i < rows.length; i += 40)
  console.log(await (await fetch("/api/leads/reply/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rows: rows.slice(i, i + 40) }) })).json());
```
A repeat adds nothing (ids are hashes of the text).

## Cost
Free only. `NEURON_CAP` stops AI at 9,000 of the free 10,000 neurons a day (UTC). Past it, mail is stored as "other" and the backfill waits for the next day. D1 free tier: 5 GB, 5M row reads a day.

## Privacy
- Every person's words are sealed with LEADS_KEY; rows show ids, categories, states and times only.
- Mail is deleted after a year (the sweep runs with each sync). Examples stay until the client is deleted.
- Deleting a lead for good (empty trash, or 30 days in the trash) deletes their desk rows and those of the people on their lead.
- Export their data (lead menu) includes their desk mail and examples under `replyDesk`.
- Tone examples from iCloud carry no person: they hold only Julian's own words.
- Opened only behind the /admin gate: in the reply screen, and on a lead (`GET /api/leads?id=` adds `said`, the bodies for the lead and its people, so the lead's conversation shows the words, not just subjects).

## Turning it off
With the flag off, deletes and exports no longer reach D1, so clear it first. To clear everything: `npx wrangler d1 execute jg-mail --remote --command "DELETE FROM mail; DELETE FROM examples; DELETE FROM meter"` (Julian's yes first: it cannot be undone), then `npx wrangler versions secret delete REPLY_DESK` and deploy.
