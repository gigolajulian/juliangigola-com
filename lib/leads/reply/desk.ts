/* ── the reply screen's reads: one email with its draft, and what a draft learned from ──
 * Kept apart from store.ts so step 4 adds a file instead of editing step 2's.
 * ─────────────────────────────────────────────────────────────── */
import type { Seal } from "@/lib/seal";
import type { Draft } from "./draft";
import type { Category } from "./sort";
import type { Mail, MailBody, MailDb, Source } from "./store";

/** A draft as the desk keeps it: once he taps Send, the Gmail draft it went into, so a retry reuses it and never sends twice. */
export type HeldDraft = Draft & { gmail?: { id: string; messageId: string } };
export type OpenMail = Mail & { body: MailBody; draft: HeldDraft | null };

/** One email, opened, with its draft. Null when there is no such row. */
export async function openMail(db: MailDb, s: Seal, id: string): Promise<OpenMail | null> {
  const r = await db
    .prepare("SELECT id, thread, person, category, state, received, sealed, draft FROM mail WHERE id = ?")
    .bind(id)
    .first<Mail & { sealed: string; draft: string | null }>();
  if (!r) return null;
  const { sealed, draft, ...m } = r;
  return { ...m, body: await s.open<MailBody>(sealed), draft: draft ? await s.open<HeldDraft>(draft) : null };
}

/** The past exchanges a draft was written from, as the desk lists them: what he replied, and where it came from. */
export async function examplesById(db: MailDb, s: Seal, ids: string[]) {
  const out = [];
  for (const id of ids.slice(0, 6)) {
    const r = await db.prepare("SELECT id, source, category, at, sealed FROM examples WHERE id = ?").bind(id).first<{
      id: string;
      source: Source;
      category: Category;
      at: number;
      sealed: string;
    }>();
    if (!r) continue;
    const { reply, subject } = await s.open<{ reply: string; subject?: string }>(r.sealed);
    out.push({ id: r.id, source: r.source, category: r.category, at: r.at, subject: subject ?? "", reply: reply.slice(0, 400) });
  }
  return out;
}
