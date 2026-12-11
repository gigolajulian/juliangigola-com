/* ── a lead's conversation bodies, from the reply desk's store ─────
 * The lead page builds its conversation from the timeline's "wrote" and
 * "replied" events, whose ref is the Gmail message id. The desk keeps the
 * words under that same id: what they wrote in `mail`, his reply in
 * `examples` (learned when he answers a stored mail, from Gmail or the desk).
 * This opens both for the lead's addresses, so each event can show its body;
 * an event with none here keeps its subject line.
 * ─────────────────────────────────────────────────────────────── */
import type { Seal } from "@/lib/seal";
import type { ExampleBody, MailBody, MailDb } from "./store";

export type Said = { id: string; side: "them" | "me"; at: number; text: string };

/** Every stored body for these people (sealer ids of their addresses), oldest first. */
export async function threadBodies(db: MailDb, s: Seal, persons: string[]): Promise<Said[]> {
  const ids = [...new Set(persons)].filter(Boolean);
  if (!ids.length) return [];
  const marks = ids.map(() => "?").join(", ");
  const [mail, mine] = await Promise.all([
    db.prepare(`SELECT id, received AS at, sealed FROM mail WHERE person IN (${marks})`).bind(...ids).all<{ id: string; at: number; sealed: string }>(),
    db.prepare(`SELECT id, at, sealed FROM examples WHERE person IN (${marks}) AND source != 'icloud'`).bind(...ids).all<{ id: string; at: number; sealed: string }>(),
  ]);
  const said = await Promise.all([
    ...mail.results.map(async (r) => ({ id: r.id, side: "them" as const, at: r.at, text: (await s.open<MailBody>(r.sealed)).text })),
    ...mine.results.map(async (r) => ({ id: r.id, side: "me" as const, at: r.at, text: (await s.open<ExampleBody>(r.sealed)).reply })),
  ]);
  return said.filter((x) => x.text?.trim()).sort((a, b) => a.at - b.at);
}
