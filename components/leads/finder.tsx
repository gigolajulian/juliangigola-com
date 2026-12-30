"use client";

/* ── the desk's search over everything (lib/flags/leadkeys.ts) ────
 * The Ctrl K palette with filters: typed or as chips under the field, over leads, mail, quotes, invoices, contracts and
 * galleries. Invoices, quotes and galleries are read when it opens, from the routes their own pages use; the rest is
 * already in the desk. What did not load is said, never left out quietly.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { CommandPaletteInput, useCommandPaletteContext } from "@astryxdesign/core/CommandPalette";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { Text } from "@astryxdesign/core/Text";
import type { Found, View } from "@/components/leads/desk-nav";
import type { InvoiceRow } from "@/components/leads/invoices";
import { waiting, type DeskMail } from "@/components/leads/reply";
import { answers, CHIPS, chipOn, factsOf, parseFind, toggleChip, type Facts } from "@/lib/leads/find";
import { balance, dueOf, invoiceState, overdue, shortDate, subtotal, usd } from "@/lib/leads/invoice";
import { deskCall, now, ymdPT } from "@/lib/leads/lead-desk";
import { isLate, leadIdOf, paperDue, type LeadSummary } from "@/lib/leads/leads";
import { pastCloseDate, proofApi, proofStatus, type ProofRow } from "@/lib/proofs/proof-desk";
import { canonicalEmail } from "@/lib/seal";

/** Where a row that is not a lead or a page goes. */
type To = { lead: string } | { view: View; pick: string };
type Doc = Found & { to: To; facts: Facts };
type Docs = { invoices?: InvoiceRow[]; quotes?: InvoiceRow[]; proofs?: ProofRow[] };

/** Every paper, mail and gallery as a row, each with its lead's stage and source. */
export function docRows(leads: LeadSummary[], mail: DeskMail[] | null, docs: Docs): Doc[] {
  const live = leads.filter((l) => !l.trashedAt && l.id);
  const byId = new Map(live.map((l) => [l.id, l]));
  const byMail = new Map(live.map((l) => [canonicalEmail(l.email), l]));
  const today = ymdPT();
  // A trashed lead's papers and galleries go with it.
  const trashed = new Set(leads.filter((l) => l.trashedAt).flatMap((l) => [l.id, canonicalEmail(l.email)]));
  const doc = (id: string, group: string, label: string, note: string, to: To, l: LeadSummary | undefined, late: boolean): Doc => ({
    id,
    label,
    auxiliaryData: { group, words: [note, l?.email ?? "", l?.kind ?? ""], note },
    to,
    facts: { ...(l ? factsOf(l) : {}), late },
  });
  const paper = (r: InvoiceRow): To => (byId.has(r.lead) ? { lead: r.lead } : { view: "invoices", pick: r.no });
  return [
    ...(mail ?? []).map((m) => {
      const l = byMail.get(canonicalEmail(m.body.from));
      return doc(`mail:${m.id}`, "Mail", m.body.subject || "No subject", m.body.name || m.body.from, { view: "mail", pick: m.id }, l, waiting(m) && !!l && isLate(l, now()));
    }),
    ...(docs.quotes ?? []).filter((q) => !trashed.has(q.lead)).map((q) => {
      const l = byId.get(q.lead);
      const late = !q.invoicedAs && !q.replacedBy && l?.stage === "Quoted" && isLate(l, now());
      return doc(`quote:${q.no}`, "Quotes", `Quote ${q.no}, ${q.name}`, `${usd(subtotal(q.lines))}, ${q.invoicedAs ? "invoiced" : q.replacedBy ? "replaced" : q.sentAt ? "sent" : "not sent"}`, paper(q), l, late);
    }),
    ...(docs.invoices ?? []).filter((i) => !trashed.has(i.lead)).map((i) => {
      const late = overdue(i, today);
      const state = late ? `late, was due ${shortDate(dueOf(i))}` : invoiceState(i, today).toLowerCase();
      return doc(`invoice:${i.no}`, "Invoices", `Invoice ${i.no}, ${i.name}`, `${usd(state === "paid" || state === "canceled" ? subtotal(i.lines) : balance(i))}, ${state}`, paper(i), byId.get(i.lead), late);
    }),
    ...live
      .filter((l) => l.contract === "Sent" || l.contract === "Signed")
      .map((l) =>
        doc(`contract:${l.id}`, "Contracts", `Contract, ${l.name || l.email}`, l.contract === "Sent" ? "Sent, not signed" : "Signed", { lead: l.id! }, l, paperDue(l, now()) === "contract"),
      ),
    ...(docs.proofs ?? []).filter((p) => !p.email || !trashed.has(canonicalEmail(p.email))).map((p) =>
      doc(`gallery:${p.token}`, "Galleries", p.name, proofStatus(p), { view: "proofs", pick: p.token }, p.email ? byMail.get(canonicalEmail(p.email)) : undefined, pastCloseDate(p) && !p.submittedAt && !p.deliveredAt),
    ),
  ];
}

/** The palette's source with filters, and where its rows go. `items`: what the palette offers without them. */
export function useFinder({
  on,
  isOpen,
  items,
  leads,
  mail,
}: {
  on: boolean;
  isOpen: boolean;
  items: Found[];
  leads: LeadSummary[] | null;
  mail: DeskMail[] | null;
}) {
  const [docs, setDocs] = React.useState<Docs>({});
  const [missed, setMissed] = React.useState<string[]>([]);
  React.useEffect(() => {
    if (!on || !isOpen) return;
    let live = true;
    const take = (what: string, p: Promise<Docs>) =>
      p.then(
        (d) => live && (setDocs((o) => ({ ...o, ...d })), setMissed((m) => m.filter((x) => x !== what))),
        () => live && setMissed((m) => (m.includes(what) ? m : [...m, what])),
      );
    void take("Invoices and quotes", deskCall<Docs>({ path: "/invoices" }).then((o) => ({ invoices: o.invoices ?? [], quotes: o.quotes ?? [] })));
    void take("Galleries", proofApi<{ proofs: ProofRow[] }>({ path: "/list" }).then((o) => ({ proofs: o.proofs ?? [] })));
    return () => {
      live = false;
    };
  }, [on, isOpen]);

  const rows = React.useMemo(() => (on ? docRows(leads ?? [], mail, docs) : []), [on, leads, mail, docs]);
  const all = React.useMemo(() => {
    const byId = new Map((leads ?? []).map((l) => [l.id, l]));
    const out: { row: Found; facts?: Facts }[] = [];
    for (const row of items) {
      const l = row.auxiliaryData?.group === "Leads" ? byId.get(leadIdOf(row.id)) : undefined;
      out.push({ row, facts: l && { ...factsOf(l), late: isLate(l, now()) } });
    }
    // The papers sit under the leads, before the actions and pages.
    out.splice(out.findLastIndex((x) => x.facts) + 1, 0, ...rows.map((row) => ({ row, facts: row.facts })));
    return out;
  }, [items, leads, rows]);
  // One source for the palette's whole life: a new one while a search is on its way drops the words just typed.
  // `FindInput` searches again when what it reads (`all`) changes.
  const read = React.useRef({ items, all });
  React.useLayoutEffect(() => {
    read.current = { items, all };
  }, [items, all]);
  const [source] = React.useState(() => ({
    bootstrap: () => read.current.items,
    search: (query: string) => {
      const q = parseFind(query);
      return read.current.all
        .filter(({ row, facts }) => answers(q, [row.label, ...(row.auxiliaryData?.words ?? [])].join("\n"), facts))
        .map(({ row }) => row);
    },
  }));

  const loading = !missed.length && (!docs.invoices || !docs.proofs);
  return {
    source,
    all,
    missed,
    empty: loading ? "Still loading invoices and galleries." : "Nothing matches. Take a filter or a word off.",
    to: (id: string) => rows.find((r) => r.id === id)?.to,
  };
}

/** The palette's field with the filter chips under it. */
export function FindInput({ phone, missed, all }: { phone: boolean; missed: string[]; /** Everything searched: a new list searches again. */ all: unknown }) {
  const palette = useCommandPaletteContext();
  const query = palette?.search ?? "";
  // Layout effects: a later one would run after a key typed in between, and put the old words back.
  const again = React.useRef(() => {});
  React.useLayoutEffect(() => {
    again.current = () => palette?.isOpen && palette.setSearch(query);
  });
  const shown = React.useRef(all);
  React.useLayoutEffect(() => {
    if (shown.current !== all) again.current();
    shown.current = all;
  }, [all]);
  return (
    <>
      <CommandPaletteInput placeholder="Name, invoice, or a filter" />
      <div
        role="group"
        aria-label="Filters"
        // A press on a chip leaves the field its focus, so typing and the arrows go on (and a phone keeps its keyboard).
        onMouseDown={(e) => e.preventDefault()}
        style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "0 12px 12px" }}
      >
        {CHIPS.map((c) => (
          <ToggleButton
            key={c}
            label={c}
            size={phone ? "lg" : "sm"}
            isPressed={chipOn(query, c)}
            onPressedChange={() => palette?.setSearch(toggleChip(query, c))}
            style={chipOn(query, c) ? { background: "var(--color-accent)", color: "var(--color-on-accent)" } : { background: "var(--color-background-muted)" }}
          />
        ))}
      </div>
      {missed.length ? (
        <div role="status" style={{ padding: "0 12px 12px" }}>
          <Text type="supporting" color="secondary">
            {missed.join(". ")} did not load. Close the search and open it again to retry.
          </Text>
        </div>
      ) : null}
    </>
  );
}
