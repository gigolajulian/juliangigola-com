import { gate } from "@/lib/admin/gate";
import { sendWaitTest } from "@/lib/booking/waitlist";
import { json } from "@/lib/http";

/* POST /api/leads/waitlist-test: the desk's "Send test" for the waitlist email. Behind the /admin gate. The body is
   ignored: the address is fixed to hello@ in `sendWaitTest`, and no waitlist entry is read or changed. */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;
  try {
    if (!(await sendWaitTest(g.env.CLIENT_EMAIL))) return json({ error: "This build has no client mail attached." }, 503);
  } catch (e) {
    console.error("waitlist test mail", String(e));
    return json({ error: "The mail was refused. Check the Worker log." }, 502);
  }
  return json({ ok: true, to: "hello@juliangigola.com" });
}
