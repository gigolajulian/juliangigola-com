"use client";

/* ── one lead in Daylight (lib/flags/daylight.ts) ─────────────────
 * The job as the same line as Today: what each side wrote, the shoot and its photos, now with the step and the reply under it, and the
 * days still to come. Beside it is what does not move: the seven steps, the facts, money, tasks, and notes. `lead.tsx` owns the record
 * and every form; this only lays them out.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { glyph } from "@/components/desk/chrome";
import { foldLines, type Line } from "@/components/leads/conversation";
import { Band, Shot, useReply, ReplyField, up } from "@/components/leads/daylight";
import type { InvoiceRow } from "@/components/leads/invoices";
import { ChevronGlyph } from "@/components/leads/look";
import { Rows } from "@/components/leads/overview";
import { firstOf, nameOf, tell, type Told } from "@/components/leads/person";
import type { DeskMail } from "@/components/leads/reply";
import { eventSentence } from "@/components/leads/shared";
import { LoadingRows } from "@/components/leads/states";
import { lastFrom, type Waiting } from "@/components/leads/waiting";
import type { Chip } from "@/lib/leads/daylight";
import { dayLabel, isCall, now, shootDay, stageWord, ymdPT } from "@/lib/leads/lead-desk";
import { mailable } from "@/lib/leads/lead-crm";
import { sessionLabel } from "@/lib/leads/shoot-day";
import { jobDays, roadOf } from "@/lib/leads/lead-road";
import { shootTag, type Lead, type LeadEvent, type LeadSummary } from "@/lib/leads/leads";
import { proofImg, type ProofRow } from "@/lib/proofs/proof-desk";

const NextGlyph = glyph(<path d="M9.5 5l7 7-7 7" />);

/** What the desk hands the page: its replies, and who is before and after on the list it was opened from. */
export type DayDesk = { w: Waiting; mail: DeskMail[] | null; prev?: () => void; next?: () => void };

/** Said already by the message itself, or only bookkeeping: behind "Show every step". */
const SAID = new Set(["wrote", "replied"]);
const SMALL = new Set(["stage", "snooze", "archive", "trash", "edit", "merge", "drafted", "added", "inquiry"]);
/** The line opens on the latest of these. */
const SHOWN = 6;

type Entry = { at: number; key: string; small?: boolean; chip: Chip; head?: string; body: React.ReactNode; photos?: boolean };
const dayChip = (ms: number, today: string, sky: boolean): Chip => ({ ...(sky ? { ms } : {}), top: ymdPT(ms) === today ? "Today" : dayLabel(new Date(ms).toISOString()), ...(sky ? {} : { sub: undefined }) });

const bySide = (run: Line[]) =>
  run.reduce<Line[][]>((out, m) => {
    const last = out.at(-1);
    if (last?.[0].side === m.side) last.push(m);
    else out.push([m]);
    return out;
  }, []);

/** Runs of the same subject with no words are one line that opens. */
function Mails({ run }: { run: Line[] }) {
  const [open, setOpen] = React.useState(false);
  if (run.length === 1 || open) return run.map((m, i) => <span key={i}>{m.subjectOnly ? `Subject: ${m.text}` : m.text}</span>);
  return (
    <button type="button" className="jgdl-t" aria-expanded={false} onClick={() => setOpen(true)}>
      Subject: {run[0].text} <small>{run.length} mails</small>
    </button>
  );
}

export type DayLeadProps = {
  day: DayDesk;
  /** The list's own summary: who wrote last is only there. */
  l: LeadSummary;
  lead: Lead | null;
  lines: Line[];
  events: LeadEvent[];
  galleries: ProofRow[];
  toProofs?: (token?: string) => void;
  late: boolean;
  step: string | null;
  /** A quote or an invoice is counting down here, and leaving would stop it. */
  busy: boolean;
  bills: InvoiceRow[];
  /** A quote or an invoice on its way out, in place of the reply. */
  doc: React.ReactNode;
  /** A quote's nudges and its "back on" day. */
  cadence: React.ReactNode;
  /** "Send a quote", when one is the next paper. */
  offers: React.ReactNode;
  /** Gmail, templates, and the sheet. */
  bar: (hide: { send: boolean; write: boolean }) => React.ReactNode;
  ask: React.ReactNode;
  tomorrow: () => void;
  done: () => void;
  back: () => void;
  backTo: string;
  menu: React.ReactNode;
  notices: React.ReactNode;
  /** A full section he opened from its Edit. */
  full: React.ReactNode;
  facts: [string, string | null | undefined][];
  edit: (what: "session" | "money" | "papers", name: string) => React.ReactNode;
  money: React.ReactNode;
  papers: [string, string][] | null;
  /** The rest of the panel, in order: title, body, what is beside the title. */
  rest: [string, React.ReactNode, React.ReactNode?][];
  /** Parts that carry their own title. */
  named: [string, React.ReactNode][];
  hints: React.ReactNode;
};

export function DayLead({ day, l, lead, lines, events, galleries, toProofs, late, step, busy, bills, doc, cadence, offers, bar, ask, tomorrow, done, back, backTo, menu, notices, full, facts, edit, money, papers, rest, named, hints }: DayLeadProps) {
  const { w, mail } = day;
  const at = now();
  const today = ymdPT(at);
  const [all, setAll] = React.useState(false);

  const answered = w.answered(l);
  const leaving = w.leaving(l.id!);
  const top = React.useRef<HTMLHeadingElement>(null);
  const nowAt = React.useRef<HTMLParagraphElement>(null);
  // Opened by a press that left the page with the one before: the keys start at the name.
  React.useEffect(() => {
    if (document.activeElement === document.body) top.current?.focus({ preventScroll: true });
  }, []);
  // Send goes with the reply it sent: the keys stay on the line.
  React.useEffect(() => {
    if (leaving && document.activeElement === document.body) nowAt.current?.focus({ preventScroll: true });
  }, [leaving]);
  const row = { l, reason: step ?? stageWord(l), age: "", group: "Can still book" as const, late, ms: Date.parse(l.lastAt) };
  const said = tell(row, mail, bills, w.drafts);
  // A box only where there is something to say: they wrote, a first answer or a mail is due, or he began one. Else "Write reply" opens the sheet.
  const due = !!said.act.writes && (!!l.mail?.in || (!l.mail && l.stage === "Inquiry") || bills.length > 0 || !!l.abandoned || !!w.texts[l.id!]?.trim());
  const t: Told = { ...said, act: { ...said.act, writes: !!lead && !doc && due } };
  const r = useReply(t, w, answered);
  const open = t.act.writes ? lastFrom(mail, l)?.id : undefined;
  const { load } = w;
  React.useEffect(() => {
    if (open) load(open);
  }, [open, load]);

  const shoot = shootDay(l);
  const call = isCall(l) ? l.when : undefined;
  const gallery = galleries.find((g) => g.deliveredAt && g.finals?.length) ?? galleries.find((g) => g.frames.length);
  const finals = !!gallery?.deliveredAt && !!gallery.finals?.length;
  const frames = gallery ? (finals ? gallery.finals! : gallery.frames).slice(0, 4) : [];
  const shot = shoot && Date.parse(shoot) <= at;
  const who = firstOf(l);
  const entries: Entry[] = [
    // A run is one side's: theirs never reads as his.
    ...foldLines(lines).flatMap(bySide).map((run): Entry => {
      const ms = Date.parse(run[0].at);
      const mine = run[0].side === "me";
      const from = run[0].head.split(" · ")[1];
      return { at: ms, key: `m${run[0].at}${run[0].side}`, chip: dayChip(ms, today, !mine), head: run[0].head === "The site" ? "The site wrote" : mine ? "You wrote" : `${who} wrote${from ? `, on ${from}` : ""}`, body: <Mails run={run} /> };
    }),
    ...events
      .filter((e) => !SAID.has(e.kind) && !(e.kind === "mail" && e.mail?.to === "client"))
      .map((e, i): Entry => ({ at: Date.parse(e.at), key: `e${i}${e.at}`, small: SMALL.has(e.kind), chip: dayChip(Date.parse(e.at), today, false), body: eventSentence(e) })),
    ...(shot
      ? [{ at: Date.parse(shoot), key: "shoot", chip: dayChip(Date.parse(shoot), today, !l.shootOn || l.shootOn.includes("T")), head: `${shootTag(l.kind) ?? "The"} shoot`, body: lead?.plan?.sheet?.place || sessionLabel(l), photos: true }]
      : []),
  ].sort((a, b) => a.at - b.at);
  const main = entries.filter((e) => !e.small);
  const shown = all ? entries : main.slice(-SHOWN);
  const hidden = entries.length - shown.length;
  const ahead = lead ? jobDays(lead).filter((d) => d.day > today || (d.kind === "shoot" && Date.parse(shoot ?? call ?? "") > at)) : [];

  const line = (e: Entry) => (
    <li key={e.key} className="jgd-li">
      <div className="jgd-row" data-small={e.head ? undefined : ""}>
        <Band chip={e.chip} plain />
        <div className="jgd-rt">
          {e.head ? <h3>{e.head}</h3> : null}
          <p>{e.body}</p>
          {e.photos && frames.length && gallery ? (
            <button type="button" className="jgdl-ph" aria-label={`Open the gallery, ${frames.length} photos shown`} onClick={() => toProofs?.(gallery.token)}>
              {frames.map((f) => (
                <Shot key={f.id} src={proofImg(gallery.token, f.id, finals)} />
              ))}
            </button>
          ) : null}
        </div>
      </div>
    </li>
  );
  const part = (title: string, body: React.ReactNode, end?: React.ReactNode) =>
    body ? (
      <section key={title} aria-label={title}>
        <div className="jgdl-h">
          <h2>{title}</h2>
          {end}
        </div>
        {body}
      </section>
    ) : null;

  return (
    <div className="jgd jgdl">
      <div className="jgd-mid">
        <header>
          <IconButton label={`Back to ${backTo}`} tooltip={backTo} variant="secondary" icon={<Icon icon={ChevronGlyph} />} onClick={back} />
          <div className="jgdl-n">
            <h1 data-lead-card-top="" tabIndex={-1} ref={top}>{nameOf(l)}</h1>
            <p data-late={late ? "" : undefined}>{[l.kind && up(shootTag(l.kind) ?? l.kind), stageWord(l).toLowerCase(), late ? "late" : null].filter(Boolean).join(", ")}</p>
          </div>
          <div className="jgd-tools">
            {menu}
            {day.prev || day.next ? (
              <>
                <IconButton label="Previous lead" tooltip="Previous" variant="secondary" icon={<Icon icon={ChevronGlyph} />} isDisabled={busy || !day.prev} onClick={() => day.prev?.()} />
                <IconButton label="Next lead" tooltip="Next" variant="secondary" icon={<Icon icon={NextGlyph} />} isDisabled={busy || !day.next} onClick={() => day.next?.()} />
              </>
            ) : null}
          </div>
        </header>
        <div className="jgo jgo-notes">{notices}</div>
        {full ? <div className="jgo jgdl-full">{full}</div> : null}
        {hidden || all ? (
          <button type="button" className="jgdl-t" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show less" : `Show every step, ${hidden} more`}
          </button>
        ) : null}
        <section aria-label="What happened">
          {lead ? <ul>{shown.map(line)}</ul> : <LoadingRows rows={4} />}
          <p className="jgd-now" tabIndex={-1} ref={nowAt}>
            <b>Now</b>
            <span>{answered ? `You answered ${who}` : r.writes && l.mail?.in ? `${who} waits for your answer` : (step ?? (l.stage === "Quoted" ? "Waiting on them" : "Nothing due"))}</span>
          </p>
        </section>
        <section aria-label="Next step" className="jgdl-do">
          {doc ? (
            <div className="jgo">
              <div className="jgo-step">{doc}</div>
            </div>
          ) : (
            <div className="jgdl-card">
              {bills.length ? <p>{said.said}</p> : null}
              {r.writes ? <ReplyField t={t} w={w} r={r} /> : t.failed ? null : <p>{answered ? `You answered ${who}.` : bills.length || mailable(l.email) ? null : "No email address. Text or call them."}</p>}
              {r.writes && l.mail?.in ? null : cadence}
              <div className="jgd-act">
                {r.writes ? <Button label={`Send to ${who}`} variant="primary" isDisabled={!r.text.trim()} onClick={r.meant(() => w.send(l, t.subject, r.text.trim(), t.mail))} /> : null}
                {l.trashedAt ? null : (
                  <>
                    <Button label="Tomorrow" variant="secondary" onClick={r.meant(tomorrow)} />
                    <Button label="Done" variant="secondary" onClick={r.meant(done)} />
                  </>
                )}
              </div>
            </div>
          )}
          <div className="jgdl-more">
            {offers}
            {bar({ send: r.writes || leaving || (answered && bills.length > 0), write: leaving || (r.writes && !bills.length) })}
            {ask}
          </div>
        </section>
        {ahead.length ? (
          <section aria-label="Coming up">
            <h2>Coming up</h2>
            <ul>
              {ahead.map((d, i) => {
                const iso = d.kind === "shoot" ? (shoot ?? call) : undefined;
                const timed = iso && (isCall(l) || !l.shootOn || l.shootOn.includes("T"));
                return (
                  <li key={i} className="jgd-li">
                    <div className="jgd-row" data-small="">
                      <Band chip={{ ...(timed ? { ms: Date.parse(iso) } : {}), top: dayLabel(`${d.day}T12:00:00`) }} />
                      <div className="jgd-rt">
                        <p>{up(d.what)}</p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
        {hints}
      </div>
      <aside className="jgd-rec jgo" aria-label="About the job">
        {lead ? (
          <ol className="jgdl-road" aria-label="Where the job stands">
            {roadOf(lead, events).map((s) => (
              <li key={s.name} data-state={s.state} aria-current={s.state === "at" ? "step" : undefined}>
                <svg aria-hidden viewBox="0 0 24 24">
                  {s.state === "done" ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <circle cx="12" cy="12" r={s.state === "at" ? 6.5 : 4} />}
                </svg>
                <b>{s.name}</b>
                <span>{s.note}</span>
              </li>
            ))}
          </ol>
        ) : (
          <LoadingRows rows={3} />
        )}
        {part("Session", <Rows rows={facts} />, edit("session", "session"))}
        {part("Money", money, edit("money", "money"))}
        {papers ? part("Papers", <Rows rows={papers} />, edit("papers", "papers")) : null}
        {rest.map(([title, body, end]) => part(title, body, end))}
        {named.map(([label, body]) =>
          body ? (
            <section key={label} aria-label={label}>
              {body}
            </section>
          ) : null,
        )}
      </aside>
    </div>
  );
}
