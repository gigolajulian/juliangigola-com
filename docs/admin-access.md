# /admin sign-in: Cloudflare Access setup

The site code is ready (`lib/admin/access.ts`). These are the dashboard steps. Claude never changes the dashboard.
About 15 minutes. Until step 4 is done, /admin works exactly as today.

## 1. Turn on Zero Trust (once)

1. dash.cloudflare.com, signed in to the account that owns juliangigola.com.
2. Left menu: **Zero Trust**.
3. First visit only: pick a **team name**, e.g. `jg`. Your login page becomes `jg.cloudflareaccess.com`. Write the name down.
4. Pick the **Free** plan ($0, up to 50 users). It may ask for a card; nothing is charged on Free.

## 2. Login methods

1. Zero Trust, **Settings**, **Authentication**, **Login methods**.
2. **One-time PIN** is there by default. Leave it on: a code is mailed to hello@.
3. Optional, Google: **Add new**, **Google**. It asks for a Client ID and Secret from Google Cloud on hello@
   (APIs & Services, Credentials, OAuth client ID, Web application, redirect URI
   `https://<team>.cloudflareaccess.com/cdn-cgi/access/callback`). Skip this if the code is enough.

## 3. The Access app

1. Zero Trust, **Access**, **Applications**, **Add an application**, **Self-hosted**.
2. Name: `juliangigola admin`. Session duration: `1 week` (or what you like).
3. **Add public hostname**, domain `juliangigola.com`, path `admin`. Then add the same domain once per path:
   `api/admin`, `api/inbox`, `api/traffic`, `api/money`, `api/seo`.
   A path covers everything under it (`admin` covers `/admin/leads`).
   Leave out `api/leads`, `api/booking`, `api/contract`, `api/proof`: clients, the booking Worker and the Lightroom
   plugin use those. The site reads the sign-in cookie there itself.
4. Login methods: tick **One-time PIN** (and **Google** if you added it).
5. **Policies**, **Add a policy**: name `Julian only`, action **Allow**, Include, **Emails**, `hello@juliangigola.com`. Save.
6. **Settings** (or Advanced), **Cookie settings**: SameSite attribute **Lax**, HTTP Only **on**.
7. Save the app. Open it again and copy the **Application Audience (AUD) Tag** from its Overview.

## 4. Worker secrets

GitHub token first: github.com, Settings, Developer settings, **Fine-grained tokens**, Generate new token.
Name `juliangigola Worker`, expiry 1 year, Repository access **Only select repositories**: `gigolajulian/juliangigola-com`,
Permissions: **Contents: Read and write**. Copy it straight into the prompt below, nowhere else.

In PowerShell, in the JG WEBSITE NEW folder (each one prompts for the value, nothing is printed):

```powershell
npx wrangler versions secret put ACCESS_TEAM
```

Type the team name from step 1 (`jg`).

```powershell
npx wrangler versions secret put ACCESS_AUD
```

Paste the AUD tag from step 3.7. Several tags go comma-separated (see Previews below).

```powershell
npx wrangler versions secret put GITHUB_TOKEN
```

Paste the GitHub token.

Then the secrets need a deploy to go live: tell JG - DEPLOY to ship an empty commit, or the next release carries them.

## 5. Check

1. A private window: `juliangigola.com/admin`. Access asks for your email, mails a code to hello@.
2. After the code: the editor opens connected, with no token box. Inbox, Traffic and the Leads desk open.
3. Tell the thread "Access is live". A follow-up PR then removes the pasted key and token from /admin.

## Previews (workers.dev), for QA

Access in step 3 does not cover `juliangigola.<you>.workers.dev` or the preview URLs. Until the follow-up PR, the
old admin key still works there, so QA is not blocked. For after it, two options:

- **A (recommended): Access on the previews too.** Workers & Pages, `juliangigola`, Settings, Domains & Routes,
  turn on **Cloudflare Access** for workers.dev and Preview URLs. It makes a second Access app: add the same
  `Julian only` policy, copy its AUD and add it to `ACCESS_AUD` after a comma. For QA's automated browser, add a
  **Service Token** (Access, Service credentials) with a Service Auth policy on that app; the site would accept it
  by its client ID (a few lines in the follow-up).
- **B: keep the admin key for `*.workers.dev` only.** No dashboard work; the key keeps opening previews, and the
  live site takes Access only.

## Notes

- Leads Desktop and the phone app load the live site: they get the same Access login. The email code works in
  both. Google sign-in can be refused inside an embedded window, so use the code there.
- The Lightroom plugin and `scripts/import-notion.mjs` call the site with a token or the admin key, not a browser.
  The follow-up PR keeps a path for them.
