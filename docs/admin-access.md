# /admin sign-in: Cloudflare Access setup

The site code is ready (`lib/admin/access.ts`). These are the dashboard steps. Claude never changes the dashboard.
About 15 minutes. From step 3 on, /admin asks for the Access login. Until step 4 (secrets) is deployed, the site
itself still takes the admin key or a pasted token behind that login.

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

1. Zero Trust, **Access controls**, **Applications**, **Add an application**, **Self-hosted**.
   (Older menus call it **Access**, **Applications**.)
2. Name: `juliangigola admin`. Session duration: `1 week` (or what you like).
3. **Add public hostname** four times:
   - domain `juliangigola.com`, path `admin`
   - domain `juliangigola.com`, path `api/admin`
   - domain `admin.juliangigola.com`, no path (the whole host)
   - domain `leads.juliangigola.com`, no path (the whole host, the Leads phone app)

   A path covers everything under it (`admin` covers `/admin/leads`). Nothing else on juliangigola.com goes in:
   clients, the booking Worker, the Lightroom plugin and scripts with the admin key call the other `/api` routes, and the
   site reads the sign-in cookie there itself.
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

Type the team name from step 1 (`jg`).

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

## 6. Previews (workers.dev), for QA

Step 3 does not cover `juliangigola.<you>.workers.dev` or the preview URLs. Until the follow-up PR, the old admin
key still works there, so QA is not blocked. Set this up before the follow-up:

1. **Workers & Pages**, `juliangigola`, **Settings**, **Domains & Routes**.
2. For **workers.dev** click **Enable Cloudflare Access**, then the same for **Preview URLs**.
3. Click **Manage Cloudflare Access**. In that app: policy **Allow**, Include **Emails** `hello@juliangigola.com`
   (replace whatever it filled in). Cookie settings as in step 3, item 6.
4. **Edit**, **Additional settings**, copy its **AUD Tag**. Put both tags in the secret, comma-separated:

```powershell
npx wrangler versions secret put ACCESS_AUD
```

Paste `<site AUD>,<preview AUD>`.

5. QA's automated browser cannot read the email code, so it gets a service token. Zero Trust, **Access controls**,
   **Service credentials**, **Service Tokens**, **Create Service Token**, name `QA previews`, duration 1 year.
   Copy the **Client ID** and **Client Secret**; the secret is shown once. Keep both in your password manager.
6. Back in the preview Access app, **Add a policy**: name `QA`, action **Service Auth**, Include **Service Token**
   `QA previews`. Save.
7. Tell the site which token is QA's (the Client ID, not the secret):

```powershell
npx wrangler versions secret put ACCESS_SERVICE_ID
```

8. Give the Client ID and Secret to QA's test setup yourself (its environment, as `CF_ACCESS_CLIENT_ID` and
   `CF_ACCESS_CLIENT_SECRET`), never in chat. QA sends them as the `CF-Access-Client-Id` and
   `CF-Access-Client-Secret` headers. The site accepts that token on workers.dev only, never on juliangigola.com.

## Notes

- Leads Desktop and the phone app load the live site: they get the same Access login. The email code works in
  both. Google sign-in can be refused inside an embedded window, so use the code there.
- The Lightroom plugin and `scripts/import-notion.mjs` call the site with a token or the admin key, not a browser.
  The follow-up PR keeps a path for them.
