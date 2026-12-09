import { sealedGate } from "@/lib/admin/gate";
import { exportFiles } from "@/lib/admin/export";
import { isDataset } from "@/lib/admin/export-sets";
import { json, NO_STORE } from "@/lib/http";

/* GET /api/export?sets=leads,payments[&since=YYYY-MM-DD]: the picked sets as CSV, zipped when more than one.
   Behind the /admin gate: the Access sign-in cookie, nothing in the link. */

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const q = new URL(request.url).searchParams;
  const sets = [...new Set((q.get("sets") ?? "").split(",").filter(isDataset))];
  if (!sets.length) return json({ error: "Pick at least one." }, 400);
  const since = q.get("since") ?? undefined;
  if (since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) return json({ error: "Bad date." }, 400);
  const f = await exportFiles({ kv: g.kv, s: g.s }, sets, since);
  return new Response(f.body, {
    headers: { ...NO_STORE, "content-type": f.type, "content-disposition": `attachment; filename="${f.name}"` },
  });
}
