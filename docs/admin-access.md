# /admin sign-in: Cloudflare Access setup

The site code is ready (`lib/admin/access.ts`). These are the dashboard steps. Claude never changes the dashboard.
About 15 minutes. From step 3 on, /admin asks for the Access login. Until step 4 (secrets) is deployed, the site
itself still takes the admin key or a pasted token behind that login.

## 1. Turn on Zero Trust (once)

1. dash.cloudflare.com, signed in to the account that owns juliangigola.com.
2. Left menu: **Zero Trust**.
3. Already done: the team is `shy-unit-1216` (`shy-unit-1216.cloudflareaccess.com`).
4. Pick the **Free** plan ($0, up to 50 users). It may ask for a card; nothing is charged on Free.

## 2. Login methods

1. Zero Trust, **Settings**, **Authentication**, **Login methods**.
2. **One-time PIN** is there by default. Leave it on: a code is mailed to hello@.
3. Optional, Google: **Add new**, **Google**. It asks for a Client ID and Secret from Google Cloud on hello@
   (APIs & Services, Credentials, OAuth client ID, Web application, redirect URI
   `https://<team>.cloudflareaccess.com/cdn-cgi/access/callback`). Skip this if the code is enough.

## 3. The Access app

1. Zero Trust, **Access controls**, **Applications**, **Add an application**, **Self-hosted**.
   (Older menus call it **Access**, **Applications**.)
2. Name: `juliangigola admin`. Session duration: `1 week` (or what you like).
3. **Add public hostname** five times:
   - domain `juliangigola.com`, path `admin`
   - domain `juliangigola.com`, path `api/admin`
   - domain `juliangigola.com`, path `api/leads/draft` (so Access checks Claude's drafts pass at the edge, section 7; its leads read is under `api/admin`)
   - domain `admin.juliangigola.com`, no path (the whole host)
   - domain `leads.juliangigola.com`, no path (the whole host, the Leads phone app)

   A path covers everything under it (`admin` covers `/admin/leads`). Nothing else on juliangigola.com goes in:
   clients and the booking Worker call the other `/api` routes, and the site reads the sign-in cookie there itself.
4. Login methods: tick **One-time PIN** (and **Google** if you added it).
5. **Policies**, **Add a policy**: name `Julian only`, action **Allow**, Include, **Emails**, `hello@juliangigola.com`. Save.
6. **Cookie settings**: SameSite **Lax**, HTTP Only **on**, **Cookie Path Attribute off** (the site reads the
   cookie on `/api/leads` and the other routes outside the app; with the path attribute on, it would not be sent there).
7. Save. Then **Edit** the app, **Additional settings**, copy the **Application Audience (AUD) Tag**.

### 3b. Let the phone app install

A browser fetches an app's manifest without cookies, so Access would answer it with its login page. A second app
lets those files through:

1. **Add an application**, **Self-hosted**, name `juliangigola leads app files`.
2. Public hostnames: `leads.juliangigola.com` path `admin/leads/manifest.webmanifest`, `leads.juliangigola.com`
   path `leads-app`, and `juliangigola.com` path `admin/leads/manifest.webmanifest`.
3. Policy: name `Public files`, action **Bypass**, Include **Everyone**. Save. The more specific path wins over step 3.

## 4. Worker secrets

GitHub token first: github.com, Settings, Developer settings, **Fine-grained tokens**, Generate new token.
Name `juliangigola Worker`, expiry 1 year, Repository access **Only select repositories**: `gigolajulian/juliangigola-com`,
Permissions: **Contents: Read and write**. Copy it straight into the prompt below, nowhere else.

In PowerShell, in the JG WEBSITE NEW folder (each one prompts for the value, nothing is printed):

```powershell
npx wrangler versions secret put ACCESS_TEAM
```

Type `shy-unit-1216`.

```powershell
npx wrangler versions secret put ACCESS_AUD
```

Paste the AUD tag from step 3, item 7. Several tags go comma-separated (see Previews below).

```powershell
npx wrangler versions secret put GITHUB_TOKEN
```

Paste the GitHub token.

Then the secrets need a deploy to go live: tell JG - DEPLOY to ship an empty commit, or the next release carries them.

## 5. Check

1. A private window: `juliangigola.com/admin`. Access asks for your email, mails a code to hello@.
2. After the code: the editor opens connected, with no token box. Inbox and Traffic open.
3. Open `/admin/leads` and change one thing (mark a lead read). This proves the cookie reaches `/api/leads`
   and a write from the page is accepted. Do the same once on `leads.juliangigola.com`.
4. Tell the thread "Access is live" and whether step 3 worked. The follow-up PR, which removes the pasted key and
   token from /admin, waits on that check.

## 6. Previews (workers.dev), for QA: done 2026-11-29

Set up in the dashboard on 2026-11-29. Team: `shy-unit-1216` (`shy-unit-1216.cloudflareaccess.com`).

- Access app `juliangigola.jg-website-new.workers.dev/admin` covers `juliangigola.jg-website-new.workers.dev/admin`
  and `*-juliangigola.jg-website-new.workers.dev/admin` (the preview URLs). Only `/admin` is behind the login:
  public preview pages stay open for QA's normal checks.
- Policies: `Julian only` (Allow, hello@) and `QA` (Service Auth, service token `QA previews`).
- Cookies: HTTP Only on, SameSite Lax, cookie path attribute off.
- Its AUD tag goes into `ACCESS_AUD` after the site's own tag from step 3, comma-separated:
  `6b038307d8b5692da369c76c494121e615ca77b4d673d78ec6368769ed17df53`.

Left for Julian (credential values, never in chat):

```powershell
npx wrangler versions secret put ACCESS_SERVICE_ID
```

Paste the `QA previews` Client ID. Put the Client ID and Secret in QA's environment as `CF_ACCESS_CLIENT_ID` and
`CF_ACCESS_CLIENT_SECRET`. QA sends them as the `CF-Access-Client-Id` and `CF-Access-Client-Secret` headers. The
site accepts that token on workers.dev only, never on juliangigola.com.

## 7. Claude's drafts pass

Claude sessions save lead emails as Gmail drafts on hello@ with their own Access service token. The site accepts it
for five requests and nothing else (`lib/admin/access.ts`, tests in `tests/lib/admin/access.test.ts`):

- `POST /api/leads/draft`: save a draft.
- `POST /api/admin/dm-suggest`: hold Muse's Instagram file as suggestions (`scripts/muse-leads-sync.mjs`, `lib/leads/dm-suggest.ts`). It makes no lead: Julian ticks the ones to import on the desk. Inside the `api/admin` path too, so no dashboard change.
- `POST /api/admin/dm-deal`: set paid or collab on leads that already exist, from Muse's deal file. Creates nothing.
- `POST /api/admin/deposit-ask`: make a deposit link on a lead that exists, when Julian asks Claude for one
  (Julian, 2026-12-31). It only creates: taking a link back, refunds and charges stay on the desk and in Stripe.
  An open link of the same amount comes back as it is, so a retry makes no second one.
- `GET /api/admin/leads`: read the leads, the list or one lead with `?id=` (Julian, 2026-12-08). It is the same read
  as `GET /api/leads`, at a path the Access app already covers (`api/admin`, step 3), so no dashboard change was
  needed. `/api/leads` itself stays outside the app: a path covers everything under it, and `/api/leads/track` and
  the other routes there are called without a sign-in. This read deletes nothing: the 30-day trash empties on the
  desk's own read.

Besides adding a deposit link, it cannot change, delete or send anything: no PATCH, POST or DELETE on the leads, no send, refund, cancel, push,
mail, invoices, contracts, money, export, inbox, or listing or discarding drafts. It is never accepted as a cookie.
Cancel it any time by deleting the token: every session loses drafting at once, nothing else changes.

1. Zero Trust, **Access controls**, **Service credentials**, **Service Tokens** (older menus: **Access**, **Service
   Auth**), **Create Service Token**. Name `Claude drafts`, duration `1 year` (or Non-expiring). Copy the
   **Client ID** and **Client Secret** now: the secret is shown once.
2. **Applications**, `juliangigola admin`, **Edit**, **Overview**: add the public hostname `juliangigola.com`, path
   `api/leads/draft` (step 3 above). Save.
3. Same app, **Policies**, **Add a policy**: name `Claude drafts`, action **Service Auth**, Include, **Service
   Token**, `Claude drafts`. Save. Keep `Julian only` as it is.
4. The Worker learns which token is Claude's (prompts for the value, prints nothing), in the JG WEBSITE NEW folder:

   ```powershell
   npx wrangler versions secret put ACCESS_DRAFT_ID
   ```

   Paste the Client ID. Then a deploy (the next release carries it).
5. Give Claude sessions the pair as Windows user variables (prompts, nothing echoed or saved in history):

   ```powershell
   [Environment]::SetEnvironmentVariable("JG_DRAFT_CLIENT_ID", (Read-Host "Client ID"), "User")
   ```

   ```powershell
   [Environment]::SetEnvironmentVariable("JG_DRAFT_CLIENT_SECRET", [Net.NetworkCredential]::new("", (Read-Host "Client Secret" -AsSecureString)).Password, "User")
   ```

   New sessions see them. A session drafts with `node scripts/draft.mjs draft.json` (`{ to, subject, text, replyTo?, id? }`),
   which reads the pair from the environment and prints only the site's answer. Never print either value.

Local checks (QA): there is no sign-in bypass. Point `ACCESS_TEAM` and `ACCESS_AUD` in `.dev.vars` at a local test
team (its own JWKS) and send tokens signed with that key as `cf-access-jwt-assertion`, the way the unit tests do.

## 8. The JG Desk connector (Claude app), its own sign-in

Julian's Claude (phone, desktop, web) reaches the leads desk through an MCP connector at
`https://mcp.juliangigola.com/api/admin/mcp` (`lib/admin/mcp.ts`). Its sign-in is its own Access app with Managed
OAuth, so the /admin app and its AUD stay as they are (Julian, 2027-01-01).

1. **Domain.** Workers & Pages > the site Worker > Settings > Domains & Routes > Add > Custom domain:
   `mcp.juliangigola.com`.
2. **Access app.** Zero Trust > Access > Applications > Add > Self-hosted. Name `JG Desk connector`. Domain
   `mcp.juliangigola.com`, no path (the whole host). Login method Google. Policy: Allow, Emails, `hello@juliangigola.com`
   (and any address in ADMIN_EMAILS). No service token policy.
3. **Managed OAuth.** In the same app's settings, turn on Managed OAuth. Allowed redirect URIs:
   `https://claude.ai/api/mcp/auth_callback` and `https://claude.com/api/mcp/auth_callback`.
4. **Secret.** Copy the app's Application Audience (AUD) tag, then
   `npx wrangler versions secret put MCP_ACCESS_AUD` and paste it. Never add it to ACCESS_AUD: that would let the
   connector's token into /admin.
5. **Claude.** claude.ai > Settings > Connectors > Add custom connector. URL
   `https://mcp.juliangigola.com/api/admin/mcp`, client ID and secret empty. Sign in with Google when asked.

What it opens: four tools (`TOOLS` in `lib/admin/mcp.ts`). Three read the leads; one makes a deposit link (create only,
never above the quote, 3 open links a lead at most). It cannot send mail, charge, refund, take a link back, delete or
merge. On that host the Worker serves only the connector (`lib/edge/mcp-host.ts`); the public static files still load
there, which is why the Access app must cover the whole host, never a path. In Claude's connector settings, set
`make_deposit_link` to ask every time: a lead's own text could try to talk Claude into one. Tests:
`tests/lib/admin/mcp.test.ts`, `tests/backend/leads/api-mcp.test.ts` (bedrock AUTHZ-2).

Cancel it any time: delete the Access app, or the MCP_ACCESS_AUD secret. Every connector session stops at once.

## Notes

- Leads Desktop and the phone app load the live site: they get the same Access login. The email code works in
  both. Google sign-in can be refused inside an embedded window, so use the code there.
- The admin key and pasted GitHub tokens no longer open anything. Claude sessions draft through section 7. The Lightroom plugin's Client Gallery calls `/api/proof`
  with the GitHub token, so it is refused too until it gets its own pass.
