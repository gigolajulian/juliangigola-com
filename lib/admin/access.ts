/* ── Cloudflare Access: the /admin sign-in ───────────────────────
 * Cloudflare Access (Zero Trust) puts a login in front of /admin: Google on
 * hello@ or a one-time email code. Every request it lets through carries a
 * signed JWT, as the `Cf-Access-Jwt-Assertion` header on paths inside the
 * Access app and as the `CF_Authorization` cookie on the whole hostname. The
 * Worker checks it here, so a request that went around Access (workers.dev,
 * a path outside the app) is not trusted for having the header's name.
 *
 * Checked: RS256 only, signed by a key from the team's certs endpoint, `iss`
 * the team domain, `aud` one of ACCESS_AUD (comma-separated: the site and the
 * workers.dev previews are separate Access apps with their own tags), not
 * expired, and the email is hello@ or one listed in ADMIN_EMAILS (Access can
 * sign Julian in under another address of his). ACCESS_TEAM or ACCESS_AUD unset: nothing
 * passes this way. QA's automated browser signs in with an Access service
 * token instead (`common_name` = ACCESS_SERVICE_ID), on workers.dev only and
 * for reads only, so that token never opens the live site or writes anything. Claude sessions draft lead emails with a second service
 * token (`common_name` = ACCESS_DRAFT_ID) that opens five things: POST
 * /api/leads/draft, POST /api/admin/dm-suggest (suggestions only), POST /api/admin/dm-deal (deal on existing leads), POST
 * /api/admin/deposit-ask (a new deposit link, 2026-12-31) and a read of the leads at GET /api/admin/leads (Julian,
 * 2026-12-08). Besides a new deposit link it can't change, delete or send anything, take a link back, refund,
 * read contracts or money, or list drafts. Steps: `docs/admin-access.md`, "Claude's drafts pass".
 * ─────────────────────────────────────────────────────────────── */
import { outbound } from "@/lib/net";
import { fromB64url } from "@/lib/utils";

export type AccessEnv = {
  ACCESS_TEAM?: string;
  ACCESS_AUD?: string;
  ACCESS_SERVICE_ID?: string;
  ACCESS_DRAFT_ID?: string;
  ADMIN_EMAILS?: string;
};

/** What `verifyAccess` returns for QA's service token, in place of an email. */
export const SERVICE = "service";
/** What `verifyAccess` returns for Claude's drafts-only service token. */
export const DRAFTER = "drafter";
/** The one write the drafts token may make. */
export const DRAFT_PATH = "/api/leads/draft";
/** The second write the drafts token may make: the local script that posts Muse's Instagram files (held as suggestions, never leads). */
export const DM_SUGGEST_PATH = "/api/admin/dm-suggest";
/** The third: Muse's deal file, which only sets paid or collab on leads that exist. */
export const DM_DEAL_PATH = "/api/admin/dm-deal";
/** The fourth: a deposit link on a lead, made when Julian asks Claude for one. Creates only: no take back, no refund (Julian, 2026-12-31). */
export const DEPOSIT_ASK_PATH = "/api/admin/deposit-ask";
/**
 * The leads, read only, for the drafts token: GET /api/leads under a path the Access app already covers
 * (`api/admin`), so Access swaps the token's headers for a signed JWT at the edge. /api/leads itself is outside
 * the app on purpose: putting it inside would cover /api/leads/track and the other routes called without a sign-in.
 */
export const LEADS_READ = "/api/admin/leads";

/** The address Access lets into /admin, besides any in the ADMIN_EMAILS secret. */
export const ADMIN_EMAIL = "hello@juliangigola.com";

/** Whether `email` is Julian's: hello@, or one of ADMIN_EMAILS (comma-separated, a secret so the repo never names it). Case ignored. */
export const isAdminEmail = (email: unknown, env: Pick<AccessEnv, "ADMIN_EMAILS">) =>
  typeof email === "string" &&
  [ADMIN_EMAIL, ...(env.ADMIN_EMAILS ?? "").split(",")].some((a) => !!a.trim() && a.trim().toLowerCase() === email.toLowerCase());

/** `https://<team>.cloudflareaccess.com`, from either `<team>` or the full origin. */
export const teamOrigin = (team: string) =>
  team.startsWith("https://") ? team.replace(/\/+$/, "") : `https://${team}.cloudflareaccess.com`;

type Jwk = JsonWebKey & { kid?: string };
// The team's public keys, per isolate. Refetched when a token names a kid not seen yet (Access rotates its keys).
// At most once a minute, so a made-up kid cannot make every request a call to the certs endpoint.
let keys: { team: string; byKid: Map<string, CryptoKey>; at: number } | null = null;
/** Drops the cached keys (tests). */
export const forgetAccessKeys = () => (keys = null);

async function keyFor(team: string, kid: string): Promise<CryptoKey | undefined> {
  if (keys?.team === team && (keys.byKid.has(kid) || Date.now() - keys.at < 60_000)) return keys.byKid.get(kid);
  const res = await outbound(`${team}/cdn-cgi/access/certs`);
  if (!res.ok) return undefined;
  const { keys: list = [] } = (await res.json()) as { keys?: Jwk[] };
  const byKid = new Map<string, CryptoKey>();
  for (const k of list) {
    if (k.kty !== "RSA" || !k.kid) continue;
    byKid.set(k.kid, await crypto.subtle.importKey("jwk", k, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
  }
  keys = { team, byKid, at: Date.now() };
  return byKid.get(kid);
}

const part = (s: string): Record<string, unknown> | null => {
  try {
    return JSON.parse(new TextDecoder().decode(fromB64url(s)));
  } catch {
    return null;
  }
};

/** The Access token on a request: the header Access adds, else its cookie. */
export function accessToken(request: Request): string | undefined {
  const header = request.headers.get("cf-access-jwt-assertion");
  if (header) return header;
  return /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(request.headers.get("cookie") ?? "")?.[1];
}

/** The signed-in email (or `SERVICE` for QA's service token) when the token is a valid Access token for this site, else null. Never throws. */
export async function verifyAccess(token: string | undefined, env: AccessEnv, now = Date.now()): Promise<string | null> {
  const auds = (env.ACCESS_AUD ?? "")
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);
  if (!token || !env.ACCESS_TEAM || !auds.length) return null;
  try {
    const team = teamOrigin(env.ACCESS_TEAM);
    const [h, p, sig] = token.split(".");
    if (!h || !p || !sig) return null;
    const head = part(h);
    const claims = part(p);
    if (!head || !claims || head.alg !== "RS256" || typeof head.kid !== "string") return null;
    const key = await keyFor(team, head.kid);
    if (!key) return null;
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, fromB64url(sig), new TextEncoder().encode(`${h}.${p}`));
    if (!ok) return null;
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== team || !aud.some((a) => auds.includes(a as string))) return null;
    if (typeof claims.exp !== "number" || claims.exp * 1000 <= now) return null;
    if (typeof claims.nbf === "number" && claims.nbf * 1000 > now + 60_000) return null;
    if (env.ACCESS_SERVICE_ID && claims.common_name === env.ACCESS_SERVICE_ID && !claims.email) return SERVICE;
    if (env.ACCESS_DRAFT_ID && claims.common_name === env.ACCESS_DRAFT_ID && !claims.email) return DRAFTER;
    return isAdminEmail(claims.email, env) ? (claims.email as string) : null;
  } catch {
    return null;
  }
}

/**
 * Whether the request is signed in through Access. A write let in by the cookie alone must also come from
 * this site's own page (`Origin`): a cookie rides along on a cross-site form post, a header does not.
 */
export async function viaAccess(request: Request, env: AccessEnv): Promise<boolean> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const read = ["GET", "HEAD"].includes(method);
  const who = await verifyAccess(accessToken(request), env);
  if (!who) return false;
  // QA's token reads previews, never writes: a preview with GITHUB_TOKEN would otherwise let it publish to main.
  if (who === SERVICE) return url.hostname.endsWith(".workers.dev") && read;
  // Claude's token saves Gmail drafts, makes deposit links and reads the leads, nothing else. Header only: it is never a browser's cookie.
  if (who === DRAFTER)
    return (
      !!request.headers.get("cf-access-jwt-assertion") &&
      ((method === "POST" && (url.pathname === DRAFT_PATH || url.pathname === DM_SUGGEST_PATH || url.pathname === DM_DEAL_PATH || url.pathname === DEPOSIT_ASK_PATH)) || (read && url.pathname === LEADS_READ))
    );
  return ownWrite(request);
}

/**
 * Whether a request signed in by Access may write: a read, a request carrying Access's header, or a cookie-only
 * write from this site's own page (`Origin`). A cookie rides along on a cross-site form post, a header does not.
 */
export function ownWrite(request: Request): boolean {
  if (request.headers.get("cf-access-jwt-assertion") || ["GET", "HEAD"].includes(request.method.toUpperCase())) return true;
  const origin = request.headers.get("origin");
  return !!origin && (origin === new URL(request.url).origin || origin === `https://${request.headers.get("host")}`);
}
