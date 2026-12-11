import { json } from "@/lib/http";
import { accessToken, isAdminEmail, ownWrite, verifyAccess, viaAccess, type AccessEnv } from "@/lib/admin/access";

/* ── who the site lets in ─────────────────────────────────────────
 * Two gates, one copy each, so a change to how the site trusts a request is
 * a change in one place:
 * - `isAdmin`: every /admin data route checks it, directly or through `gate()`
 *   in `lib/admin/gate.ts`. Cloudflare Access only (`lib/admin/access.ts`):
 *   the old admin key (INBOX_KEY) and GitHub token ways in are gone.
 *   `refuseAdmin` is the same gate as the 401 every one of those routes answers.
 * - `fromWorker`: the booking Worker calling the site (leads/gmail,
 *   leads/mail, leads/sheet, leads/weekly, proof/daily, health/google), with `WORKER_KEY` as the bearer.
 * ─────────────────────────────────────────────────────────────── */

const sha256Bytes = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

/** The bearer token on a request, when it carries one. */
export const bearer = (request: Request): string | undefined => /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];

/**
 * Whether two secrets match, in constant time. Both sides are hashed first,
 * which fixes the length, so neither the key nor its length leaks.
 */
async function sameSecret(given?: string | null, expected?: string) {
  if (!expected || !given) return false;
  const [a, b] = await Promise.all([sha256Bytes(given), sha256Bytes(expected)]);

  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** The booking Worker, calling with `WORKER_KEY` as its bearer. */
export const fromWorker = (request: Request, secret?: string) => sameSecret(bearer(request), secret);

/** The booking Worker's gate as a route answers it: null when let in, else the 401. */
export async function refuseWorker(request: Request, secret?: string): Promise<Response | null> {
  if (await fromWorker(request, secret)) return null;
  return json({ error: "Not authorized." }, 401);
}

/** The admin gate: a Cloudflare Access sign-in, nothing else. */
export const isAdmin = (request: Request, access: AccessEnv = {}) => viaAccess(request, access);

/**
 * The admin gate as a route answers it: null when let in, else the 401.
 *
 * Every refusal and every write that gets through leaves one line in the Worker's logs (Observability): method
 * and path. No token, address or body, so the console scrub (PRIV-2) has nothing to catch.
 */
export async function refuseAdmin(request: Request, access: AccessEnv = {}): Promise<Response | null> {
  const what = `${request.method.toUpperCase()} ${new URL(request.url).pathname}`;
  if (await isAdmin(request, access)) {
    if (!["GET", "HEAD"].includes(request.method.toUpperCase())) console.info("admin write", what);
    return null;
  }
  console.warn("admin refused", what);
  return json({ error: "Not authorized." }, 401);
}

/**
 * `refuseAdmin` for what only Julian's own sign-in may do (send a mail): hello@ or ADMIN_EMAILS, from this site's own
 * page. QA's service token and the drafter are refused. Same log lines; the 403 carries `message` for the desk.
 */
export async function refuseHuman(request: Request, access: AccessEnv, message: string): Promise<Response | null> {
  const what = `${request.method.toUpperCase()} ${new URL(request.url).pathname}`;
  if (isAdminEmail(await verifyAccess(accessToken(request), access), access) && ownWrite(request)) {
    console.info("admin write", what);
    return null;
  }
  console.warn("admin refused", what);
  return json({ error: message }, 403);
}
