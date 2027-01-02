import { getCloudflareContext } from "@opennextjs/cloudflare";
import { answer, mcpWho } from "@/lib/admin/mcp";
import { sealerFor } from "@/lib/seal";
import { bodyOf, json, SMALL_BODY } from "@/lib/http";

/* The JG Desk connector's one endpoint (`lib/admin/mcp.ts`): POST a JSON-RPC message, get its JSON answer.
   Refused without the connector's own sign-in. A page's Origin is refused too: only Claude's servers call it. */

export const dynamic = "force-dynamic";

const ORIGINS = ["https://claude.ai", "https://claude.com"];

export async function POST(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  if (!(await mcpWho(request, env))) return json({ error: "Sign in through the connector." }, 401);
  const origin = request.headers.get("origin");
  if (origin && !ORIGINS.includes(origin)) return json({ error: "Not from here." }, 403);
  const s = await sealerFor(env);
  if (!env.INBOX || !s) return json({ error: "The desk isn't set up on this build." }, 503);
  const m = await bodyOf(request, SMALL_BODY);
  if (!m || Array.isArray(m)) return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "One JSON-RPC message." } }, 400);
  // The site's own files, through the binding: a paper's photo (`/work/...`), never a fetch out.
  const asset = async (src: string) => {
    const r = await env.ASSETS.fetch(new URL(src, request.url));
    return r.ok ? r.arrayBuffer() : null;
  };
  const out = await answer(m, { kv: env.INBOX, s, now: Date.now(), asset });
  return out ? json(out) : new Response(null, { status: 202 });
}

// Stateless: no stream to open, no session to end. Sign-in first, as on every route.
export async function GET(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  if (!(await mcpWho(request, env))) return json({ error: "Sign in through the connector." }, 401);
  return new Response(null, { status: 405, headers: { allow: "POST" } });
}
export const DELETE = GET;
