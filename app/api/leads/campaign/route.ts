import { sealedGate } from "@/lib/admin/gate";
import { bodyOf, json } from "@/lib/http";
import { lockOp } from "@/lib/lock/client";
import { leadSummaries, openLead } from "@/lib/leads/lead-store";
import { campaignOf, fillCampaign, inAudience, LIMIT, VARS } from "@/lib/leads/mail/campaigns";
import { needsReauth } from "@/lib/leads/mail/drafts";
import { makeDraft } from "@/lib/leads/mail/make";
import { canonicalEmail } from "@/lib/seal";
import { DAY_MS } from "@/lib/time-zone";
import { errorText, looksLikeEmail } from "@/lib/utils";

/* ── POST /api/leads/campaign: one Gmail draft per person ────────
 * Path B of MAIL PROTO PLAN-campaigns.md. `{ campaign, vars?, make? }`:
 * the campaign's audience is read from the desk's stages (`lib/leads/mail/campaigns.ts`).
 * A dry run (the default) answers who would get it, with each filled
 * text, and touches nothing. `make: true` drafts, at most LIMIT a call (the
 * Worker's subrequest cap; `left` says how many wait), and only to addresses
 * in MAIL_PROTO_TO: client mail is on hold, so everyone else is listed as
 * `held`. Per person, in order: do-not-email, the allowlist, the sent-once
 * claim in the booking lock, then the draft. A failed draft gives the claim
 * back. Nothing here sends: Julian sends each draft himself.
 * PUT `{ to, noEmail }` sets or clears the do-not-email flag.
 * Behind the /admin gate.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const allowlist = (v: string | undefined) => new Set((v ?? "").split(",").map((x) => x.trim()).filter(Boolean).map(canonicalEmail));

export async function POST(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const b = await bodyOf(request);
  const c = campaignOf(b?.campaign);
  if (!b || !c) return json({ error: "Which campaign?" }, 404);
  if (c.paused) return json({ error: `${c.name} is paused.` }, 409);
  const given = (b.vars ?? {}) as Record<string, unknown>;
  const vars: Record<string, string> = {};
  for (const k of VARS) if (typeof given[k] === "string" && given[k].length <= 200) vars[k] = given[k];
  const make = b.make === true;
  const allow = allowlist(g.env.MAIL_PROTO_TO);
  if (make && !allow.size) return json({ error: "MAIL_PROTO_TO is not set: no address may get a campaign draft." }, 503);

  // The ledger is read before the batch and claimed per person: a lock that can't answer drafts nothing.
  const ledger = await Promise.all([c.id, ...(c.after ? [c.after.campaign] : [])].map((id) => lockOp(g.env, "campaignLedger", id))).catch(
    (e: unknown) => (console.error("campaign: ledger", String(e)), null),
  );
  if (!ledger) return json({ error: "The campaign ledger can't be read (booking lock down, or not deployed with it yet). Nothing drafted." }, 503);
  const now = Date.now();
  const got = new Set(ledger[0].claims.map((r) => r.to));
  const recent = new Set(ledger[1]?.claims.filter((r) => now - Date.parse(r.at) <= c.after!.days * DAY_MS).map((r) => r.to));
  const noEmail = new Set(ledger[0].noEmail);

  const { leads } = await leadSummaries(g.kv, g.s, now);
  const skipped: { to: string; why: string }[] = [];
  const held: string[] = [];
  const ready: { id: string; to: string; name: string; subject: string; text: string; test: boolean }[] = [];
  const seen = new Set<string>();
  for (const l of leads) {
    if (!inAudience(c, l, now)) continue;
    const to = canonicalEmail(l.email);
    if (seen.has(to)) continue;
    seen.add(to);
    if (noEmail.has(to)) skipped.push({ to: l.email, why: "do not email" });
    else if (got.has(to)) skipped.push({ to: l.email, why: "already got it" });
    else if (recent.has(to)) skipped.push({ to: l.email, why: `got ${c.after!.campaign} in the last ${c.after!.days} days` });
    else {
      const filled = fillCampaign(c, l, vars);
      if ("gap" in filled) return json({ error: `Fill ${filled.gap} first.` }, 400);
      const test = allow.has(to);
      if (!test) held.push(l.email);
      ready.push({ id: l.id!, to: l.email, name: l.name, ...filled, test });
    }
  }
  if (!make) return json({ campaign: c.id, would: ready, skipped });

  const drafted: { to: string; draftId: string }[] = [];
  const failed: { to: string; error: string }[] = [];
  const tests = ready.filter((r) => r.test);
  for (const r of tests.slice(0, LIMIT)) {
    const to = canonicalEmail(r.to);
    const claimed = await lockOp(g.env, "campaignClaim", { campaign: c.id, to }).catch((e: unknown) => (console.error("campaign: claim", String(e)), null));
    if (!claimed) {
      failed.push({ to: r.to, error: "The ledger didn't answer: not drafted." });
      continue;
    }
    if (!claimed.ok) {
      skipped.push({ to: r.to, why: "already got it" });
      continue;
    }
    const give = (draftId: string | null) =>
      lockOp(g.env, "campaignSettle", { campaign: c.id, to, draftId }).catch((e: unknown) => console.error("campaign: settle", String(e)));
    try {
      if (c.exclude) {
        const full = await openLead(g.kv, g.s, r.id);
        if (!full || c.exclude(full)) {
          await give(null);
          skipped.push({ to: r.to, why: full ? "left out (refund or open issue)" : "lead won't open" });
          continue;
        }
      }
      const draft = await makeDraft(g.env, { to: r.to, subject: r.subject, text: r.text }, { note: `${c.name}: ${r.subject}` });
      await give(draft.id);
      drafted.push({ to: r.to, draftId: draft.id });
    } catch (e) {
      await give(null);
      if (needsReauth(e)) return json({ error: "hello@ has to allow Gmail drafts once.", code: "reauth", drafted }, 503);
      console.error("campaign: draft", String(e));
      failed.push({ to: r.to, error: errorText(e) });
    }
  }
  return json({ campaign: c.id, drafted, failed, held, skipped, left: Math.max(0, tests.length - LIMIT) });
}

export async function PUT(request: Request) {
  const g = await sealedGate(request);
  if (g.error) return g.error;
  const b = await bodyOf(request);
  const to = typeof b?.to === "string" ? b.to.trim() : "";
  if (!looksLikeEmail(to) || typeof b?.noEmail !== "boolean") return json({ error: "An address and noEmail true or false." }, 400);
  try {
    return json(await lockOp(g.env, "noEmail", { to: canonicalEmail(to), on: b.noEmail }));
  } catch (e) {
    console.error("campaign: no email", String(e));
    return json({ error: "The booking lock didn't answer. Nothing changed." }, 503);
  }
}
