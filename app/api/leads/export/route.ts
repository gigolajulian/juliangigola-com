import { sealedGate } from "@/lib/admin/gate";
import { json, NO_STORE } from "@/lib/http";
import { exportFileName, isEmpty, subjectExport } from "@/lib/leads/subject-export";

/* GET `?email=` everything the site's own records hold about one address, as a JSON download, for a privacy
   request ("send me a copy of my data", PRIV-3). Read only. Behind the /admin gate. `lib/leads/subject-export.ts`. */

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const email = (new URL(request.url).searchParams.get("email") ?? "").trim();
  if (!email || email.length > 200) return json({ error: "Which address?" }, 400);
  const now = new Date();
  const found = await subjectExport(g.kv, g.s, email, now);
  if (isEmpty(found) && !found.unreadable.length) return json({ error: "Nothing on record for that address." }, 404);
  return new Response(JSON.stringify(found, null, 2), {
    headers: {
      ...NO_STORE,
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${exportFileName(now)}"`,
    },
  });
}
