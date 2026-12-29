"use client";

/* ── one person waiting: the preview on Today and the card he clears them with ──
 * What they asked, the session that fits with its price today, and the reply. The two show the same things from the same place,
 * and every case has words: no message, no draft, a draft that did not load, a late bill, a step that is not mail.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { Face } from "@/components/leads/color";
import type { InvoiceRow } from "@/components/leads/invoices";
import { splitMarks, waiting, type DeskMail } from "@/components/leads/reply";
import { lastFrom, type Waiting } from "@/components/leads/waiting";
import { fitOf, type ClearRow } from "@/lib/leads/clear-order";
import { balance, dueOf, usdTrim } from "@/lib/leads/invoice";
import { dayLabel, dollarsLabel, isCall, nextStep, shootDay, stageWord } from "@/lib/leads/lead-desk";
import { mailable } from "@/lib/leads/lead-crm";
import { WON, type LeadSummary } from "@/lib/leads/leads";
import { unmark } from "@/lib/leads/reply/rules";

export const nameOf = (l: LeadSummary) => l.name || l.email;
export const firstOf = (l: LeadSummary) => l.name?.trim().split(/\s+/)[0] || "them";

export type Told = {
  row: ClearRow;
  mail: DeskMail | null;
  bills: InvoiceRow[];
  heading: string;
  said: string;
  /** The draft with its marks, null for none. */
  draft: string | null;
  /** What the draft's place says without one. */
  none: string;
  loading: boolean;
  failed: boolean;
  subject: string;
  /** The first button: write to them, or open the lead when the step is not a mail. */
  act: { label: string; writes: boolean };
};

const longDay = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
/** A reminder for a bill he sent, from its own numbers. He reads it before it goes, like every reply. */
const reminder = (l: LeadSummary, b: InvoiceRow) =>
  `Hi ${firstOf(l)},\n\nA quick reminder that invoice ${b.no} for ${usdTrim(balance(b))} was due on ${longDay(dueOf(b))}.\n\nIf something is off with it, tell me and I will fix it.\n\nJulian`;

/** Everything the view says about one person. */
export function tell(row: ClearRow, mails: DeskMail[] | null, due: InvoiceRow[], drafts: Waiting["drafts"]): Told {
  const { l } = row;
  const bills = due.filter((b) => b.lead === l.id);
  const mail = bills.length ? null : lastFrom(mails, l);
  const step = nextStep(l);
  const can = mailable(l.email);
  // Mail, a follow-up or a question to them; the other steps are done on the lead (a paper, an invoice, a refund, a call).
  const writes = can && (bills.length ? !!bills[0].sentAt : !step || !!l.mail?.in || /^(Reply|Follow up|Ask )/.test(step));
  const got = mail ? drafts[mail.id] : undefined;
  const loading = !!mail && waiting(mail) && !got;
  const draft = !writes ? null : bills.length ? reminder(l, bills[0]) : (got?.text ?? null);
  const said = bills.length
    ? bills.map((b) => `Invoice ${b.no}: ${usdTrim(balance(b))} was due on ${longDay(dueOf(b))}${b.sentAt ? "" : ", not sent"}.`).join("\n")
    : (mail?.body.text.trim() || (l.mail?.in && l.snippet) || (l.abandoned ? "Left the booking page. Wrote nothing." : l.mail?.in ? "Their message is in Gmail." : row.reason));
  const re = mail?.body.subject.trim();
  return {
    row,
    mail,
    bills,
    heading: bills.length ? "Late invoice" : l.mail?.in ? "They asked" : l.abandoned ? "No message" : "Your move",
    said,
    draft,
    none: !can
      ? "No email address. Text or call from the lead."
      : !writes
        ? "Nothing to write. This one is done on the lead."
        : got?.failed
          ? "The draft did not load."
          : mail
            ? "No draft for this one. It is yours to write."
            : "No draft yet.",
    loading: writes && loading,
    failed: writes && !!got?.failed,
    subject: bills.length ? `Invoice ${bills[0].no}` : re ? (/^re:/i.test(re) ? re : `Re: ${re}`) : `Re: your ${l.kind ?? "shoot"} inquiry`,
    act: writes
      ? { label: bills.length ? "Reminder" : draft || loading ? "Reply" : "Write a reply", writes }
      : { label: step && !bills.length && step !== "Reply" && step.length <= 24 ? step : "Open lead", writes },
  };
}
/** What the reply box opens with: his own words if he began, else the draft, its marks taken out. */
export const startOf = (t: Told, texts: Waiting["texts"]) => texts[t.row.l.id!] ?? (t.draft ? unmark(t.draft) : "");

function When({ row, billed }: { row: ClearRow; billed: boolean }) {
  return (
    <p data-late={row.late ? "" : undefined}>
      {stageWord(row.l)}, {row.age === "today" ? "today" : `${row.age} ${billed ? "late" : "ago"}`}
    </p>
  );
}

function Fit({ l }: { l: LeadSummary }) {
  const fit = fitOf(l);
  const day = shootDay(l) ?? (isCall(l) ? l.when : undefined);
  if (!fit && !day) return null;
  return (
    <dl className="jgt-fit">
      {fit ? (
        <div>
          <dt>{WON.includes(l.stage) ? "Booked" : l.quote ? "Quoted" : "Fits"}</dt>
          <dd>{[fit.name, fit.price === null ? "by quote" : dollarsLabel(fit.price), fit.photos].filter(Boolean).join(", ")}</dd>
        </div>
      ) : null}
      {day ? (
        <div>
          <dt>{isCall(l) ? "Call" : "Date"}</dt>
          <dd>{dayLabel(day)}</dd>
        </div>
      ) : null}
    </dl>
  );
}

function Marked({ text }: { text: string }) {
  return splitMarks(text).map((r, i) => (r.mark ? <mark key={i}>{r.text}</mark> : r.text));
}

/** `card`: the whole draft, or the box he writes in. Without it, the draft's first lines. */
export function Person({ t, w, card, id }: { t: Told; w: Waiting; card?: boolean; id?: string }) {
  const { l } = t.row;
  const box = React.useId();
  const writing = card && w.write === l.id;
  const own = w.texts[l.id!];
  const text = own ?? t.draft;
  const marks = !own && !!t.draft && splitMarks(t.draft).some((r) => r.mark);
  return (
    <div className="jgt-p" data-write={writing ? "" : undefined}>
      <div>
        <div className="jgt-top">
          <Face />
          <div>
            <h2 id={id}>{nameOf(l)}</h2>
            <When row={t.row} billed={!!t.bills.length} />
          </div>
        </div>
        <section className="jgt-sec jgt-asked">
          <h3>{t.heading}</h3>
          <blockquote>{t.said}</blockquote>
        </section>
        <Fit l={l} />
      </div>
      <section className="jgt-sec">
        {writing ? (
          <>
            <h3>
              <label htmlFor={box}>Your reply to {firstOf(l)}</label>
            </h3>
            <textarea id={box} value={startOf(t, w.texts)} placeholder={t.loading ? "Writing a draft" : `Write to ${firstOf(l)}`} onChange={(e) => w.type(l.id!, e.target.value)} />
          </>
        ) : (
          <>
            <h3>{text ? "Your draft" : "Draft"}</h3>
            {t.loading && !own ? (
              <p className="jgt-dr" role="status">
                Writing a draft
              </p>
            ) : (
              <div className="jgt-dr" data-none={text ? undefined : ""}>
                {text ? <Marked text={card ? text : text.replace(/\n{2,}/g, "\n")} /> : t.none}
                {t.failed && !text ? <Button label="Try again" size="sm" variant="secondary" onClick={() => w.again(t.mail!.id)} /> : null}
              </div>
            )}
          </>
        )}
        {marks ? <p className="jgt-note">{writing ? "Check the dates and prices in it." : "Marked words are facts. Check them."}</p> : null}
      </section>
    </div>
  );
}
