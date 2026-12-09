import { getCloudflareContext } from "@opennextjs/cloudflare";
import { refuseAdmin } from "@/lib/admin/vouch";
import { allowed, GITHUB_API, REPO } from "@/lib/admin/github-repo";
import { json } from "@/lib/http";
import { outbound } from "@/lib/net";

/* ── /admin's GitHub calls, with the token on the Worker ──────────
 * The editor reads `content/site.json` and commits drafts through the
 * GitHub API. Signed in through Cloudflare Access, it calls here instead of
 * api.github.com, and this forwards the one call with `GITHUB_TOKEN`, so the
 * browser never holds a token. Access only.
 *
 * Only the calls the editor makes, on this repo: read a file or folder,
 * the branch head, a commit, and write blobs, a tree, a commit and the ref.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const B = REPO.branch;

async function forward(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { env } = await getCloudflareContext({ async: true });
  // refuseAdmin logs the refusal or the write; the 401 is reworded as `message`, as below.
  if (await refuseAdmin(request, env)) return json({ message: "Not authorized." }, 401);
  // `message`, as GitHub words its errors, so the editor shows it.
  if (!env.GITHUB_TOKEN) return json({ message: "This build has no GITHUB_TOKEN. Set it with wrangler versions secret put." }, 503);
  const path = (await params).path.join("/");
  if (!allowed(request.method, path)) return json({ message: "Not a call /admin makes." }, 403);

  const write = request.method !== "GET";
  const res = await outbound(`${GITHUB_API}/repos/${REPO.owner}/${REPO.repo}/${path}${path.startsWith("contents/") ? `?ref=${B}` : ""}`, {
    method: request.method,
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "juliangigola-admin",
      ...(write && { "content-type": "application/json" }),
    },
    body: write ? await request.text() : undefined,
    // A full-size photo blob is megabytes; the 8 s default is for small calls.
    timeoutMs: write ? 60_000 : undefined,
    cache: "no-store",
  });
  return new Response(res.body, { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
