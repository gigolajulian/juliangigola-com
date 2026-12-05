# juliangigola.com

Portfolio and booking site for Julian Gigola — photographer and creative director,
San Francisco Bay Area. Replaces a stock Format template.

Next.js 16 (App Router) · Tailwind v4 · TypeScript · Cloudflare Workers.

## Running it

```bash
npm install
npm run dev
```

`npm run build` prerenders every page, including one per project.

## Checks

```bash
npm run perf                              # the perf suite, on a local production build
node scripts/perf/safari.mjs <url>        # one page swiped in real Safari
```

`npm run perf` builds with `JG_LOCAL=1` (or reuses such a build), serves it,
and runs `tests/perf`: swipe landing and frame timing, splash timing, layout
and first-screen image weight, on every page at eight sizes. It ends with a
table per measurement. The budgets are in `tests/perf/budgets.json`.

`.github/workflows/ci.yml` runs on every pull request and every push to
`main`: the backend and frontend gate suites (`scripts/test/gate.mjs`: Vitest,
the `scripts/check-*` self-checks, route types, tsc, eslint), the component
tests, and gitleaks over the history. On a pull request into `next` the
frontend job also builds and runs the browser UI tests. The perf suite runs
only by hand: Actions > CI > Run workflow.

## Browser support

The last two major versions of each browser: Safari on the Mac, iPhone and
iPad, Chrome (desktop and Android), Edge and Firefox. It is written down once,
as `browserslist` in `package.json`, which is also what the build compiles
for. The perf suite runs in the three engines behind them: WebKit, Chromium
and Firefox (`playwright.config.ts`). Anything older may work; it is not
tested.

## How it is put together

**The work is the interface.** The theme follows the system (light or dark). Inter Tight
for display and the wordmark, IBM Plex Mono for labels and buttons, Archivo Expanded for
the booking card's figures only (all loaded in `app/layout.tsx`). Hairline rules instead of boxes, and motion only
where it does a job. The site is judged on bookings, not looks — every page a visitor can
finish ends in a single clear ask.

### Content

All 74 projects and 1,131 frames were migrated off the old Format site.

| File | What it is |
| --- | --- |
| `lib/work/work-data.ts` | The archive: every migrated project, its credits, categories and frames. First written by `scripts/harvest.mjs`; the harvester no longer runs, so this file is now edited by hand. |
| `lib/work/work.ts` | The only module the app reads work from. Holds the editorial decisions: what is featured, what leads the homepage, how categories group. |
| `lib/work/work-types.ts` | Shapes for the above. |
| `lib/booking/catalog.ts` | The session list the /book stepper, the homepage and the service pages read. |
| `lib/leads/deposit-terms.ts` | Which sessions take a deposit and how much. Client-safe; booking, the invoices and the Stripe import read it. |
| `lib/photos.ts` | Photo picks for the hero, the doors, the call card and About. |
| `lib/site.ts` | Reply-time promise and the booking-calendar URL. |

### Front end

| Folder | What it is |
| --- | --- |
| `components/home/` + `lib/home/` | The homepage (the v4 home). |
| `components/site/` | Site chrome: header, foot, page transitions, smooth scroll, the legal pages. |
| `components/portfolio/` | /portfolio, the project pages and the motion page. |
| `components/booking/` | The /book stepper, session pages and booking management. |
| `components/booking/picker/` | The date and time picker inside the stepper. |
| `components/enquiry/` | The enquiry stepper and its submit. |
| `components/about/`, `contact/`, `cover/`, `bts/`, `splash/` | The inner pages and the intro splash. |
| `components/effects/`, `components/vendor/` | Shared effects (tilt, liquid, photo fade) and vendored components. |
| `components/admin/`, `leads/`, `proofs/`, `contracts/` | /admin, the Leads desk, client proof galleries and signed contracts. |
| `components/desk/` | Chrome the private desks share: icons, sign-in, references. |
| `components/dev/` | The `?debug` overlay. Dev only. |
| `lib/motion/` | Shared motion: the lazy GSAP loader, springs, throws, wheel and rubberband. |
| `lib/flags/` | Query-string and session flags for features on trial. |
| `lib/og/` | Share cards, share metadata and search metadata with the JSON-LD graph (`lib/og/seo.ts`). |
| `lib/admin/` | The /admin gate (`lib/admin/gate.ts`, `lib/admin/vouch.ts`), the GitHub calls the editor makes and the admin fetch. |
| `lib/analytics/` | The Cloudflare and Search Console reads for /admin, and the click-and-scroll beacon. |
| `lib/email/` | Mail to the studio inbox, with the logo and signature. Imports no domain code; the proof mails are in `lib/proofs/proof-mail.ts`. |
| `lib/seal.ts` | AES-GCM sealing for leads, proofs, contracts and the activity log in KV, and `canonical()`, the one spelling of an address the sealed id is made from. |
| `lib/storage.ts` | Browser storage that never throws. |
| `lib/token.ts` | SHA-256 and random ids from Web Crypto. |
| `lib/later.ts` | Work that runs after the response (`waitUntil` in the Worker). |
| `lib/time-zone.ts` | The studio time zone (`TZ`), `whenPT`, `DAY_MS` and `WEEK_MS`. |

### The migration (finished)

A one-off harvest from the retired Format site. Kept for the record; the Format source is gone, so it does not run again.

```bash
node scripts/harvest.mjs
```

Format serves every page as JSON at `?format=json`, which carries full-resolution image
URLs, per-frame dominant colours and the credits block — so the script reads that API
rather than scraping markup. Page responses are cached under `.harvest-cache/`, and images
already on disk are skipped, so re-runs are cheap. `--refresh` clears the cache.

Frames are stored at 2500px wide, mozjpeg q82 — Format's largest render, and enough to
stay sharp in the lightbox, which asks for `sizes="100vw"` and so wants ~2900 device
pixels on a 1440px retina screen. Cloudflare cuts each one down per device at request
time, so a larger source costs a visitor nothing.

**The archive is in this repo.** `public/work/` is tracked in git and served from this
origin, like `public/hero/` and `public/covers/`. `lib/work/work-data.ts` is the manifest that
lists it. `scripts/sync-r2.mjs` is from an earlier R2 setup and is not used.

### Adding a cover image

Drop the full-resolution original in `PICS/` (untracked), resize it to 2500px wide at
q82 into `public/hero/`, then add an entry to `COVER_OVERRIDES` in `lib/work/work.ts`. The
`color` field is the image's **mean**, not its dominant — it is the mat drawn behind an
`object-contain` frame, and on a sunset image the dominant bucket comes back near-black.
Measure the mean from the **written file**, not the pipeline before it: the JPEG encode
shifts it enough to matter.

An override that names a frame already in the archive uses `archiveFrame()` instead, which
reads the dimensions from the manifest — hardcoding them there is how they went stale when
the archive moved from 1600px to 2500px.

### Animation: GSAP

Site code animates with GSAP (`gsap`, plus `gsap/Flip` loaded on demand for layout
changes). The one vendored component, the lightbox tilt in `components/vendor/`, runs on it
too, so there is no second animation library.

## Hosting

Cloudflare Workers, via `@opennextjs/cloudflare`. Push to `main` deploys —
through **Workers Builds**, which is connected to this repository from the
Cloudflare dashboard rather than driven by a workflow file. No workflow in
`.github/workflows` deploys: the previous GitHub Actions deploy needed a
Cloudflare API token kept as a repository secret, and this needs no token
at all. The one workflow there, `ci.yml`, only checks (see "Checks").

Build command `npx opennextjs-cloudflare build`, deploy command
`npx opennextjs-cloudflare deploy`. Change those in the dashboard under the
Worker's **Settings → Builds**, not here.

That is also what makes `/admin` useful: it commits `content/site.json`, the
push starts a build, and the edit is live in a couple of minutes.

### Adding a project from /admin

New shoots go in `content/projects.json`, **not** `lib/work/work-data.ts`: that
file is the migrated archive, and `/admin` writes only `content/projects.json`
and its override tables. `lib/work/work.ts` merges the two, added work first, so a shoot uploaded today leads its
discipline.

The photographs are resized in the browser to the same 2500px/q82 the
harvester uses (`lib/admin/admin-image.ts`) and committed under
`public/work/<slug>/` **in the same commit as the manifest**, via the Git Data
API (`lib/admin/admin-github.ts`). One commit, one build, and the manifest is never
in the repo describing files that are not.

`content/projects.json` is validated as strictly as `content/site.json`: a frame that
points anywhere but `/work/`, an unknown discipline, or a duplicate slug fails
the build rather than shipping. Failing the deploy leaves the last good build
serving, which is the safe direction.

### Taking work down

**Hide** removes a project from the site — every index, the discipline pages,
`sitemap.xml`, and its own route — and is reversible. It is the only kind of
removal a harvested project can have from `/admin`, which never edits
`lib/work/work-data.ts`.
The list lives in `hidden` in `content/projects.json`, and `lib/work/work.ts`
filters once, where every consumer reads, rather than at each index.

**Delete** is offered only for projects added through `/admin`, because only
those have files that are ours to remove. It takes the manifest entry and
every file under `public/work/<slug>/` in one commit — listed from the repo
rather than derived from the manifest, so a half-finished upload does not
leave orphans behind.

### Where enquiries go

`lib/leads/enquiry-action.ts` stores each enquiry in the `INBOX` KV namespace,
mails it to hello@ through Cloudflare Email Sending
(`notifications.juliangigola.com`), files it as a lead (`lib/leads/lead-store.ts`,
sealed with `LEADS_KEY`) and adds a row in Notion when `NOTION_TOKEN` is set.
The store comes first: a failed mail or Notion call never loses the enquiry.

`/admin` reads it with either credential in `lib/admin/vouch.ts`: the admin key
(the `x-admin-key` header, checked against the `INBOX_KEY` Worker secret) or a
GitHub token that can push. With neither, every read is refused.

Cloudflare Access in front of `/admin` is still worth having, but it is not
what protects this.

#### What stops it being spammed

A Server Action is a public endpoint, and this one writes to a store with a
quota. Three things stand in front of it, in `lib/leads/enquiry.ts`:

- **A five-minute cooldown per sender.** Read before anything is written, so a
  sender inside the window costs one read and no writes. Keyed on a hash of
  the address salted with the day, never the address itself.
- **A ceiling of 200 a day**, across everybody — because the cooldown is per
  sender and a spammer has more than one. KV allows a thousand writes a day
  and each enquiry costs two, so the cap cannot exhaust the quota. Past it the
  form says so and offers the `mailto:`; refusing a message is fine, pretending
  to accept one is not.
- **A honeypot field**, answered with the same success a real enquiry gets.
  Telling a bot it was caught is telling whoever wrote it what to change.
  Nothing is stored, so neither the inbox nor the quota pays for it.

`scripts/check-inbox.mjs` covers all of that — 46 cases, including the
cooldown's boundaries and a clock that runs backwards.

A Cloudflare **Rate Limiting** rule on `/contact` is still the right thing to
add on top, since the cooldown is enforced by a store the request can reach
and a rule is enforced before it gets there.

### Where bookings go

The site books its own sessions: `lib/booking/engine.ts`, with Google
Calendar holding the time.

- `/api/slots` lists the open starts for a session (`lib/booking/slots.ts`,
  hello@'s free/busy and the hours set in `/admin`).
- `/api/book` books a free call; `/api/deposit` opens a Stripe payment for a
  paid session, and the Stripe webhook (`/api/stripe`) books the time once the
  payment is signed as paid, or refunds it.
- `/api/booking/[id]` takes a client's reschedule or cancel from the link in
  their mail; a cancel 48 hours or more out refunds 90% of the deposit, 24 hours or more 70% of it.
- Every booking runs through one Durable Object, the booking lock in
  `worker/`, so two tabs on one slot cannot both win. It is a Worker of its
  own; deploy it with `npx wrangler deploy -c worker/wrangler.jsonc`. It also
  sends the day-before reminders.

### Security headers

Declared twice, in `next.config.ts` and in `public/_headers`, because both can
serve a response: the Worker renders some, and Cloudflare serves prerendered
pages straight off the edge without invoking it. Keep the two in step.

`script-src` allows `'unsafe-inline'`, deliberately. Next inlines its
hydration payload into every prerendered page and the theme script has to run
before first paint; nonces need a dynamic render. So the CSP is not an XSS
backstop here — it is a boundary on where script, frames and connections may
come from. `connect-src` is the one that earns its keep: the `/admin` GitHub
token lives in `localStorage`, and restricting connections to this origin and
`api.github.com` means script that did somehow run has nowhere to send it.

### /admin is behind Cloudflare Access — on one hostname only

> **Open right now.** The Access application covers
> `juliangigola.jg-website-new.workers.dev/admin`, which challenges correctly.
> It does **not** cover the custom domain, and that is the hostname anybody
> actually reaches:
>
> | URL | |
> | --- | --- |
> | `juliangigola.jg-website-new.workers.dev/admin` | 302 to the Access login |
> | `juliangigola.com/admin` | **200, the whole page** |
> | `www.juliangigola.com/admin` | 301 to the apex (a Redirect Rule on the zone), then the same |
>
> Fix: Zero Trust → Access → Applications → this application → add
> `juliangigola.com` and `www.juliangigola.com`, both path-scoped to `/admin`.
> Three clicks, no code. A self-hosted Access application is scoped per
> hostname, so adding a custom domain to the Worker does not extend a policy
> written against `workers.dev` — which is exactly what happened here.
>
> What is and is not exposed meanwhile: the page renders the editor UI and the
> content the last build published, all of which is already public on the
> site. It cannot write anything. Every write is authorised by a GitHub
> fine-grained token that lives in one browser's `localStorage` and is never
> served with the page, so a stranger reaching `/admin` gets a form that
> cannot commit. The hole is an unlisted UI left open, not a data leak or a
> write path.

The editor is a public page that a GitHub token is pasted into, so it is
gated by a Zero Trust policy rather than by anything in this codebase — no
login code, no password, and no session handling to get wrong.

Application: self-hosted, **path-scoped** to `/admin` so the rest of the site
stays public, with every hostname the site answers on listed. Policy "Julian
only": Allow where email is Julian's. Note that the Worker-level Access
option protects *every* hostname on the Worker and would put the whole
portfolio behind a login — it is the wrong tool here.

| | |
| --- | --- |
| `wrangler.jsonc` | Worker name, `nodejs_compat`, and the static asset directory. |
| `open-next.config.ts` | Deliberately bare — the defaults cover this site. |
| `book/` | `book.juliangigola.com`, the old booking address, as a Worker of its own (`juliangigola-book`). `book/worker.js` 302s every page to `juliangigola.com/book` (the old session paths to their `/book/<slug>` page) and serves only the images in `book/public/` that old link cards point at. Not built with the site: deploy it by hand with `npx wrangler deploy -c book/wrangler.jsonc`. |
| `image-loader.ts` | Rewrites every frame onto Cloudflare Image Transformations. Off unless `NEXT_PUBLIC_IMAGE_CDN=1`, because `/cdn-cgi/` exists only on a real zone. |
| `.env.example` | Every variable by name, which are secrets, and where each is set. No values. |

```bash
npx opennextjs-cloudflare build     # bundle the Worker
npx wrangler dev --local            # serve it on :8787
npx wrangler tail                   # live production logs
```

Two things only work on the custom domain, never on `*.workers.dev`: image
transformations, and anything else behind `/cdn-cgi/`. A branch preview asks
`juliangigola.com` for its resized photographs (`NEXT_PUBLIC_IMAGE_CDN_ORIGIN`,
set in `next.config.ts` for any Workers Builds branch but `main`), so speed can
be judged there. A photograph that exists only on the branch falls back to its
original, and one replaced in place shows the live copy until it ships.

It was on GitHub Pages before this, as a static export. That had no image optimizer — the
loader ignored `width` and every device downloaded the same file — and no redirects, and a
build step that overwrote the contact form's Server Action with a stub so it could never
send mail. All three are fixed by having a server.

## Still to wire up

- **Alt text**: 1,084 frames came across without any. The ones that appear in indexes
  and covers are worth a pass by hand.

## Notes

- `AGENTS.md` is written by `next dev`, not by hand.
- Old Format URLs (`/wired-magazine`, `/about`, `/rates`, …) are redirected in
  `next.config.ts`, generated from the manifest so they cannot drift.
