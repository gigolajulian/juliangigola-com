import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";
import { replyDesk } from "@/lib/leads/reply/ingest";
import { listContacts, setContact } from "@/lib/leads/reply/contacts-store";

/* ── /api/leads/contacts: the Contacts tab ────────────────────────
 * GET: everyone on the desk (leads, the people on them, whoever wrote to
 * hello@), opened, newest sign of them first. Hidden ones are in the list
 * with `hidden` set, for the screen to filter.
 * POST `{ person, role?, city?, notes?, tags?, hidden? }`: Julian's edits to
 * one contact, answered with `{ contact }`. A role he picks is his for good:
 * the sync never changes it. 404 for a person the desk does not hold, 400 for
 * a value out of its limits (`setContact`). Nothing here sends or drafts.
 * Same gate as the reply screen: off with REPLY_DESK, every verb answers 404.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

async function gate(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g;
  const desk = replyDesk(g.env);
  return desk ? { ...g, desk } : { error: json({ error: "The reply desk is off." }, 404) };
}

export async function GET(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;
  return json({ contacts: await listContacts(g.desk.db, g.s) });
}

export async function POST(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;
  const b = await bodyOf(request);
  const person = typeof b?.person === "string" && b.person.length <= 200 ? b.person : "";
  if (!person) return json({ error: "Which contact?" }, 400);
  const { role, city, notes, tags, hidden } = b ?? {};
  const done = await setContact(g.desk.db, g.s, person, { role, city, notes, tags, hidden });
  if (done === "unknown") return json({ error: "No such contact." }, 404);
  if (done === "invalid") return json({ error: "That does not fit: check the role, city, notes and tags." }, 400);
  return json({ contact: done });
}
