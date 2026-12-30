/* ── the admin's CSV export ────────────────────────────────────────
 * `/api/export?sets=leads,payments&since=YYYY-MM-DD`: one CSV per set
 * picked, in one zip when there is more than one. Every cell goes through
 * `csvCell` (a leading = + - @ is defused). Money is dollars, times are
 * ISO (UTC), so a sheet sorts them. Rows dated before `since` are left out.
 * ─────────────────────────────────────────────────────────────── */

import { csvCell, paidTotal, readMaster, type MasterEntry } from "@/lib/leads/activity-log";
import { leadsCsv } from "@/lib/leads/lead-crm";
import { everyLead } from "@/lib/leads/lead-store";
import { balance, isSettled, subtotal } from "@/lib/leads/invoice";
import type { Summary } from "@/lib/leads/enquiry";
import { inboxRows } from "@/lib/leads/inbox-store";
import type { InboxKV } from "@/lib/kv";
import { listProofs, readProof } from "@/lib/proofs/proof-store";
import type { Proof } from "@/lib/proofs/proof-model";
import { crc32, zipLayout } from "@/lib/proofs/zip";
import { logged } from "@/lib/utils";
import type { Sealer } from "@/lib/seal";
import { TZ } from "@/lib/time-zone";
import type { Dataset } from "@/lib/admin/export-sets";

const table = (cols: string[], rows: unknown[][]) => [cols.join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n") + "\r\n";
const usd = (cents?: number) => (cents === undefined ? "" : (cents / 100).toFixed(2));
const PAY_KINDS = new Set(["payment", "invoice-paid", "refund"]);

/** What every set is read from, loaded once and only when a picked set needs it. */
type Src = { kv: InboxKV; s: Sealer };
function sources({ kv, s }: Src) {
  const once = <T>(f: () => Promise<T>) => {
    let p: Promise<T> | undefined;
    return () => (p ??= f());
  };
  return {
    leads: once(async () => (await everyLead(kv, s)).filter((l) => !l.trashedAt)),
    master: once(() => readMaster(kv, s)),
    proofs: once(async () =>
      (await Promise.all((await listProofs(kv)).map((x) => readProof(kv, s, x.token).catch(logged("export", x.token))))).filter(
        (p): p is Proof => !!p,
      ),
    ),
    inbox: once(async () => {
      // Rows no key opens are left out, as an unopened metadata row was before.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      return (await inboxRows(kv, s)).filter((r) => !r.sealed).map(({ key, sealed, ...row }): Summary => row);
    }),
  };
}

/** One set as CSV, its rows on or after `since` (an ISO day) when given. */
async function csvOf(set: Dataset, src: ReturnType<typeof sources>, since = ""): Promise<string> {
  const after = (at?: string) => !since || (!!at && at >= since);
  switch (set) {
    case "leads": {
      const leads = (await src.leads()).filter((l) => after(l.lastAt ?? l.firstAt));
      const byLead = new Map<string, MasterEntry["event"][]>();
      for (const m of await src.master()) byLead.set(m.lead, [...(byLead.get(m.lead) ?? []), m.event]);
      return leadsCsv(leads, Object.fromEntries(leads.map((l) => [l.email, l.id ? paidTotal(byLead.get(l.id) ?? []) : 0])));
    }
    case "people":
      return table(
        ["name", "email", "phone", "role", "lead", "lead email", "copied on gallery mail"],
        (await src.leads())
          .filter((l) => after(l.lastAt ?? l.firstAt))
          .flatMap((l) => [
            [l.name, l.email, l.phone, "client", l.name, l.email, "yes"],
            ...(l.people ?? []).map((p) => [p.name, p.email, p.phone, p.role, l.name, l.email, p.cc === false ? "no" : "yes"]),
          ]),
      );
    case "invoices":
    case "quotes":
      return table(
        [
          "number",
          "date",
          "client",
          "email",
          "project",
          "total",
          "deposit taken",
          "left",
          set === "invoices" ? "settled" : "invoiced as",
          "sent",
        ],
        (await src.leads()).flatMap((l) =>
          (set === "invoices" ? (l.invoices ?? []) : (l.quotes ?? []))
            .filter((i) => after(i.date))
            .map((i) => [
              i.no,
              i.date,
              l.name,
              l.email,
              i.b?.project,
              subtotal(i.lines).toFixed(2),
              i.paid.toFixed(2),
              (i.canceledAt ? 0 : balance(i)).toFixed(2),
              set === "invoices" ? (i.canceledAt ? "canceled" : isSettled(i) ? "yes" : "no") : "invoicedAs" in i ? i.invoicedAs : "replacedBy" in i ? `replaced by ${i.replacedBy}` : "",
              i.sentAt,
            ]),
        ),
      );
    case "payments":
      // Stripe and by hand both land on the activity log; an undo is its own negative row, so the column sums right.
      return table(
        ["time", "client", "email", "kind", "amount", "detail", "ref"],
        (await src.master())
          .filter((m) => PAY_KINDS.has(m.event.kind) && after(m.event.at))
          .map((m) => [
            m.event.at,
            m.name,
            m.email,
            m.event.kind,
            m.event.kind === "refund" ? -(m.event.amount ?? 0) : m.event.amount,
            m.event.note,
            m.event.ref,
          ]),
      );
    case "galleries":
      return table(
        [
          "name",
          "client email",
          "made",
          "sent",
          "closes",
          "delivered",
          "archived",
          "files removed",
          "frames",
          "picks",
          "finals",
          "opens",
          "paid",
        ],
        (await src.proofs())
          .filter((p) => after(p.createdAt))
          .map((p) => [
            p.name,
            p.email,
            p.createdAt,
            p.sentAt,
            p.closesAt,
            p.deliveredAt,
            p.archivedAt,
            p.purgedAt,
            p.frames.length,
            p.selects.length,
            p.finals?.length ?? 0,
            p.views,
            usd((p.paid?.amount ?? 0) + (p.handPaid ?? []).reduce((n, h) => n + h.amount, 0)),
          ]),
      );
    case "gallery-activity":
      return table(
        ["time", "gallery", "email", "name", "what", "frame", "device", "place"],
        (await src.proofs()).flatMap((p) =>
          Object.entries(p.viewers ?? {}).flatMap(([email, v]) =>
            v.events.filter((e) => after(e.at)).map((e) => [e.at, p.name, email, v.name, e.kind, e.id, e.device, e.place]),
          ),
        ),
      );
    case "bookings":
    case "enquiries":
      return table(
        set === "bookings" ? ["time", "name", "email", "session", "deposit", "read"] : ["time", "type", "name", "email", "country", "read"],
        (await src.inbox())
          .filter((r) => (set === "bookings" ? !!r.detail : !r.detail) && after(r.at))
          .map((r) =>
            set === "bookings"
              ? [r.at, r.name, r.email, r.detail, r.depositUsd ?? (r.noDeposit ? "none" : ""), r.read ? "yes" : "no"]
              : [r.at, r.type, r.name, r.email, r.country, r.read ? "yes" : "no"],
          ),
      );
    case "tasks":
      return table(
        ["task", "due", "who", "done", "client", "email"],
        (await src.leads()).flatMap((l) =>
          (l.tasks ?? []).filter((t) => after(t.due ?? t.doneAt)).map((t) => [t.text, t.due, t.who, t.doneAt, l.name, l.email]),
        ),
      );
  }
}

/** A stored (uncompressed) zip of small text files, in memory. */
export function zipOf(files: { name: string; text: string }[], when = new Date()): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const bodies = files.map((f) => enc.encode(f.text));
  const { locals, tail, total } = zipLayout(
    files.map((f, i) => ({ name: f.name, size: bodies[i].length, crc: crc32(bodies[i]) })),
    when,
  );
  const out = new Uint8Array(total);
  let at = 0;
  for (let i = 0; i < files.length; i++) {
    out.set(locals[i], at);
    out.set(bodies[i], (at += locals[i].length));
    at += bodies[i].length;
  }
  out.set(tail, at);
  return out;
}

/** The download: one CSV, or a zip of several. */
export async function exportFiles(
  src: Src,
  sets: Dataset[],
  since?: string,
  day = new Date().toLocaleDateString("en-CA", { timeZone: TZ }),
) {
  const s = sources(src);
  const files = await Promise.all(sets.map(async (set) => ({ name: `${set}-${day}.csv`, text: await csvOf(set, s, since) })));
  return files.length === 1
    ? { name: files[0].name, type: "text/csv; charset=utf-8", body: files[0].text as BodyInit }
    : { name: `juliangigola-export-${day}.zip`, type: "application/zip", body: zipOf(files) as BodyInit };
}
