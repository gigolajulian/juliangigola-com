"use client";

/* ── the top of Today, in color (lib/flags/deskcolor.ts) ──────────
 * Who is waiting on him, the most urgent first: `yourMove`'s own list and reasons. The picked one shows their last words with what
 * he can do about it; writing happens on the lead's page. Then the jobs as cards.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { Face, LeadCard } from "@/components/leads/color";
import type { DeskMail } from "@/components/leads/reply";
import { draftFor } from "@/components/leads/reply";
import type { PutOff } from "@/components/leads/triage";
import { RefreshButton, RefreshNote } from "@/components/leads/pull-refresh";
import { EmptyLine, LoadingRows } from "@/components/leads/states";
import { nextStep, now, shootDay, stageWord, ymdPT } from "@/lib/leads/lead-desk";
import { type LeadSummary, type TaskRow } from "@/lib/leads/leads";
import type { InvoiceRow } from "@/components/leads/invoices";
import { carded, lateLeads } from "@/lib/leads/stage-color";
import { yourMove, type MoveRow } from "@/lib/leads/your-move";
import { TZ } from "@/lib/time-zone";
import { balance, dueOf, shortDate, usd } from "@/lib/leads/invoice";

const hello = () => {
  const h = +new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(now());
  return h < 5 || h >= 18 ? "Good evening" : h < 12 ? "Good morning" : "Good afternoon";
};
const WORDS = ["No one", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const waitingLine = (n: number) => `${WORDS[n] ?? n} ${n === 1 ? "person is" : n ? "people are" : "is"} waiting on you`;

export type ColorTop = {
  mail: DeskMail[] | null;
  putOff: Pick<PutOff, "done" | "snooze">;
  add: () => void;
  find: () => void;
};
type Due = { bills: InvoiceRow[]; tasks: (TaskRow & { late: boolean })[] };

export function ColorHero({ leads, due, open, loading, mail, putOff, add, find }: ColorTop & { leads: LeadSummary[]; due: Due; open: (l: LeadSummary) => void; loading?: boolean }) {
  const [pick, setPick] = React.useState<string | null>(null);
  const groups = yourMove(leads, { bills: due.bills, tasks: due.tasks }, now());
  const rows: (MoveRow & { late: boolean })[] = groups.flatMap(([g, rs]) => rs.map((r) => ({ ...r, late: g === "Late" })));
  const first = rows[0];
  const on = rows.find((r) => r.l.id === pick) ?? first;
  const name = (l: LeadSummary) => l.name || l.email;
  const draft = on && draftFor(mail, on.l.email);
  // An unpaid bill is what makes them late, so it is what the pane is about: not their last mail, and not the stage's own step.
  const bills = on ? due.bills.filter((b) => b.lead === on.l.id) : [];
  return (
    <>
      <div className="jgc-hi">
        <div>
          <p>{hello()}, Julian</p>
          <h1>{loading ? "Today" : waitingLine(rows.length)}</h1>
          <RefreshNote />
        </div>
        <div>
          <Button label="Search" variant="secondary" onClick={find} />
          <Button label="New lead" variant="primary" onClick={add} />
          <RefreshButton />
        </div>
      </div>
      {loading ? (
        <div className="jgc-pan" style={{ padding: 16 }}>
          <LoadingRows rows={4} />
        </div>
      ) : on ? (
        <>
          <div className="jgc-pan jgc-start">
            <p>
              <b>Start here</b>
              <span data-late={first.late ? "" : undefined}>
                {name(first.l)}: {first.reason}
              </span>
            </p>
            {on === first ? null : <Button label="Show" variant="secondary" onClick={() => setPick(first.l.id!)} />}
          </div>
          <section className="jgc-pan jgc-comp" aria-label="Waiting on you">
            <div className="jgc-who" role="group" aria-label="People">
              {rows.map((r) => (
                <button key={r.l.id} type="button" aria-pressed={r === on} onClick={() => setPick(r.l.id!)}>
                  <Face />
                  <span>
                    <b title={name(r.l)}>{name(r.l)}</b>
                    <small data-late={r.late ? "" : undefined} title={r.reason}>
                      {r.reason}
                    </small>
                  </span>
                </button>
              ))}
            </div>
            <div className="jgc-said">
              <p>
                <b>{name(on.l)}</b>, {stageWord(on.l).toLowerCase()}, {on.age === "today" ? "today" : `${on.age} ${bills.length ? "late" : "ago"}`}
              </p>
              {bills.length ? (
                bills.map((b) => (
                  <blockquote key={b.no}>
                    Invoice {b.no}: {usd(balance(b))} was due {shortDate(dueOf(b), true)}
                    {b.sentAt ? "" : ", not sent"}.
                  </blockquote>
                ))
              ) : on.l.snippet ? <blockquote>{on.l.snippet}</blockquote> : <p>{on.reason}</p>}
              {draft ? <p>A reply is drafted. Open it to read and send.</p> : null}
              <div className="jgc-act">
                <Button label={draft ? "Open the draft" : ((bills.length ? null : nextStep(on.l)) ?? "Open lead")} variant="primary" onClick={() => open(on.l)} />
                <Button label="Tomorrow" variant="secondary" onClick={() => void putOff.snooze(on.l, 1)} />
                <Button label="Done" variant="ghost" onClick={() => void putOff.done(on.l)} />
              </div>
            </div>
          </section>
        </>
      ) : (
        <div className="jgc-pan" style={{ padding: 18, marginBottom: 14 }}>
          <EmptyLine rows={1}>You have answered everyone.</EmptyLine>
        </div>
      )}
    </>
  );
}

/** Shoots by day, the next one first, then the ones already shot, newest first. */
export function ColorJobs({ leads, due, open, all }: { leads: LeadSummary[]; due: Due; open: (l: LeadSummary) => void; all: () => void }) {
  const today = ymdPT(now());
  const lateIds = lateLeads(due.bills, due.tasks, today);
  const jobs = leads
    .filter((l) => carded(l, now()) && shootDay(l))
    .map((l) => ({ l, d: ymdPT(Date.parse(shootDay(l)!)) }))
    .sort((a, b) => (a.d >= today && b.d >= today ? a.d.localeCompare(b.d) : b.d.localeCompare(a.d)))
    .slice(0, 4);
  if (!jobs.length) return null;
  return (
    <section>
      <div className="jgc-hd">
        <h2>Jobs</h2>
        <Button label="All leads" variant="ghost" size="sm" onClick={all} />
      </div>
      <div className="jgc-jobs">
        {jobs.map(({ l }, i) => (
          <LeadCard key={l.id} l={l} at={i + 3} open={open} late={lateIds.has(l.id!)} />
        ))}
      </div>
    </section>
  );
}
