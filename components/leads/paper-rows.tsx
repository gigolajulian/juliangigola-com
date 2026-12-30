"use client";

/* ── every quote and invoice on a lead, and what each can still do ─
 * One row each, newest first: its number, state and amount, a line saying where it stands, and only the buttons that work on it.
 * The rules are `lib/leads/paper.ts`. An earlier shoot's papers sit under their own line: a new quote leaves them alone.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Deliver, makePdf, StateChip } from "@/components/leads/invoice";
import { PAPER_CSS } from "@/components/leads/paper-css";
import { balance, dueOf, isOpen, isQuote, isSettled, paidIn, stateChip, subtotal, usd, type Quote } from "@/lib/leads/invoice";
import { jobOf } from "@/lib/leads/job";
import { mailable } from "@/lib/leads/lead-crm";
import { dayLabel, ymdPT } from "@/lib/leads/lead-desk";
import type { Lead, LeadEvent, LeadPatch, LeadSummary } from "@/lib/leads/leads";
import { canCancel, isOut, locked, mustTell, paperName, type Doc } from "@/lib/leads/paper";
import { errorText } from "@/lib/utils";

const day = (iso: string) => dayLabel(iso.length === 10 ? `${iso}T12:00:00` : iso);

export function PaperRows({
  l,
  full,
  log,
  act,
  open,
  write,
  paying,
}: {
  l: LeadSummary;
  full: Lead;
  log?: LeadEvent[] | null;
  /** One change to the lead, and what it says when done. */
  act: (body: LeadPatch, say: string) => void;
  /** The full form on this paper, to send or to change. */
  open: (d: Doc, how: "send" | "edit") => void;
  /** A mail to the client about a canceled invoice. */
  write: (d: Doc) => void;
  /** Its payment form, when open, and what opens it. */
  paying: { no?: string; form: React.ReactNode; open: (no: string) => void };
}) {
  const { ours } = jobOf(full, log ?? []);
  const all: Doc[] = [...(full.invoices ?? []), ...(full.quotes ?? [])].sort((a, b) => b.at.localeCompare(a.at));
  const now = all.filter((d) => ours(d.at));
  const before = all.filter((d) => !ours(d.at));
  if (!all.length) return null;
  const list = (ds: Doc[], early = false) => (
    <ul>
      {ds.map((d) => (
        <Row key={d.no} d={d} early={early} {...{ l, full, act, open, write, paying }} />
      ))}
    </ul>
  );
  return (
    <div className="pp" role="group" aria-label="Quotes and invoices">
      <style>{PAPER_CSS}</style>
      {now.length ? list(now) : null}
      {before.length ? (
        <div>
          <p className="pp-sep">From an earlier shoot</p>
          {list(before, true)}
        </div>
      ) : null}
    </div>
  );
}

/** The money taken on an invoice, and what is left. */
const payLine = (inv: Doc) =>
  [
    ...(inv.paid ? [`Deposit ${usd(inv.paid)}`] : []),
    ...(inv.payments ?? []).map((p) => `${p.how.split(",")[0]} ${usd(p.amount)} ${dayLabel(p.at)}`),
    `${usd(Math.max(0, balance(inv)))} left`,
  ].join(" · ");

/** Where it stands, in one line, and what to do about a locked one. */
function standing(full: Lead, d: Doc, early: boolean): string {
  const sent = d.sentAt ? `, was sent ${day(d.sentAt)}` : isOut(full, d) ? ", was sent" : "";
  if (d.canceledAt) return `Canceled ${day(d.canceledAt)}${sent}. Not counted in what is left to pay.`;
  const q = d as Quote;
  if (isQuote(d)) {
    if (q.invoicedAs) return `Made into invoice ${q.invoicedAs}.`;
    if (q.replacedBy) return `Replaced by ${q.replacedBy}${sent || ", never sent"}.`;
    if (!isOut(full, d)) return "Not sent.";
    return early ? "Sent. A new quote leaves it alone." : "Sent, so it is locked. A new quote replaces it.";
  }
  if (isSettled(d)) return "Nothing left to pay.";
  const due = `Due ${day(dueOf(d))}.`;
  if (d.payments?.length) return `${due} ${usd(paidIn(d))} paid, so it can't be canceled.`;
  return isOut(full, d) ? `${due} Sent, so it is locked. To change it, cancel it and make a new one.` : `Not sent. ${due}`;
}

function Row({ d, l, full, act, open, write, paying, early }: { d: Doc; early: boolean } & Omit<React.ComponentProps<typeof PaperRows>, "log">) {
  const [file, setFile] = React.useState<File | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const id = React.useId();
  const q = d as Quote;
  const quote = isQuote(d);
  const chip = stateChip(d, ymdPT(), dayLabel);
  const off = !!d.canceledAt || (!q.invoicedAs && !!q.replacedBy);
  const name = paperName(d);
  const first = l.name.split(" ")[0] || "They";
  // One from before design B has no page to change or preview: its PDF is all it gives.
  const draft = !!d.b && !locked(full, d);
  const paidByHand = !quote && isSettled(d) && !!(d.paidAt || !d.payments?.length);
  const b = (label: string, go: () => void, main = false) => (
    <button type="button" className="pp-b" data-main={main ? "" : undefined} aria-describedby={id} onClick={go}>
      {label}
    </button>
  );
  return (
    <li className="pp-row" data-off={off ? "" : undefined}>
      <div className="pp-t">
        <b id={id}>{name}</b>
        <StateChip {...chip} />
        <span className="pp-amt">{usd(isOpen(d) && !quote ? balance(d) : subtotal(d.lines))}</span>
      </div>
      <div className="pp-why">
        <p>{standing(full, d, early)}</p>
        {!quote && !d.canceledAt && !isSettled(d) && (d.paid || d.payments?.length) ? <p>{payLine(d)}</p> : null}
      </div>
      <div className="pp-do">
        {draft && mailable(l.email) ? b("Send…", () => open(d, "send"), true) : null}
        {draft ? b("Edit", () => open(d, "edit")) : null}
        {quote && !q.invoicedAs && !q.replacedBy ? b("Make invoice", () => act({ quoteToInvoice: d.no }, "Invoice made, not sent.")) : null}
        {!quote && isOpen(d) ? (
          <>
            {b("Add payment", () => paying.open(d.no))}
            {b("Mark paid", () => act({ invoicePaid: { no: d.no, paid: true } }, "Marked paid."))}
          </>
        ) : null}
        {paidByHand && !d.canceledAt ? b("Mark unpaid", () => act({ invoicePaid: { no: d.no, paid: false } }, "Unpaid again.")) : null}
        {d.canceledAt || (!quote && canCancel(d)) ? (
          // One button that turns, so the focus stays on it.
          <button
            type="button"
            className="pp-b"
            aria-describedby={id}
            onClick={() =>
              d.canceledAt
                ? act({ invoiceCancel: { no: d.no, what: "restore" } }, `${name} is back as it was.`)
                : act({ invoiceCancel: { no: d.no, what: "cancel" } }, `${name} canceled. Nobody was mailed. Restore brings it back.`)
            }
          >
            {d.canceledAt ? "Restore" : "Cancel"}
          </button>
        ) : null}
        {file ? (
          <Deliver file={file} focus />
        ) : (
          b("PDF", () => {
            setErr(null);
            makePdf(d, l, full).then(setFile, (e: unknown) => setErr(errorText(e)));
          })
        )}
      </div>
      {err ? (
        <p role="alert" className="pp-err">
          {err}
        </p>
      ) : null}
      {paying.no === d.no ? <div className="pp-tell">{paying.form}</div> : null}
      {mustTell(full, d) ? (
        <div className="pp-tell">
          <p>
            <b>{first} still has this invoice.</b> Nobody was told it is canceled.
          </p>
          <div className="pp-act">
            {mailable(l.email) ? b(`Write to ${first}`, () => write(d)) : null}
            {b("I told them", () => act({ invoiceCancel: { no: d.no, what: "told" } }, "Reminder cleared."))}
          </div>
        </div>
      ) : null}
    </li>
  );
}
