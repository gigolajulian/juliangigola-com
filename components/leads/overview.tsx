"use client";

/* ── the lead page's overview, on the desk in color ───────────────
 * From the mock Julian picked 2026-12-29 ("Overview"): who it is, the job's seven steps with their days, then the step to do now
 * beside money, papers, tasks, and dates, with the conversation and the history under it. The panels here only read; each one's
 * Edit opens the full section from `lead.tsx`, which is laid out there.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { eventSentence } from "@/components/leads/shared";
import { turnOf } from "@/components/leads/conversation";
import { balance, isQuote, paidIn, stateChip, usdTrim } from "@/lib/leads/invoice";
import { dayLabel, now, stageWord, ymdPT } from "@/lib/leads/lead-desk";
import { jobDays, monthOf, roadOf } from "@/lib/leads/lead-road";
import type { LeadView } from "@/lib/leads/lead-view";
import { depositOfLead } from "@/lib/leads/invoice";
import { handPayments, shootTag, type Lead, type LeadEvent, type LeadSummary } from "@/lib/leads/leads";

export function Panel({ title, end, className = "", show = false, children }: { title?: string; end?: React.ReactNode; className?: string; /** Opened by a press further down: it scrolls to itself and takes the focus. */ show?: boolean; children: React.ReactNode }) {
  const box = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (!show) return;
    box.current?.scrollIntoView?.({ block: "start" });
    box.current?.focus({ preventScroll: true });
  }, [show]);
  return (
    <section ref={box} tabIndex={show ? -1 : undefined} className={`jgo-p ${className}`} aria-label={title}>
      {title ? (
        <div className="jgo-h">
          <h2>{title}</h2>
          {end}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Facts as rows. One with nothing on record is left out. */
export function Rows({ rows }: { rows: [string, string | null | undefined][] }) {
  return (
    <dl className="jgo-dl">
      {rows.map(([a, b]) =>
        b ? (
          <div key={a}>
            <dt>{a}</dt>
            <dd data-tone={/^(Signed|Paid)\b/.test(b) ? "good" : /^Overdue/.test(b) ? "late" : undefined}>{b}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

export function Who({ l, lead, mail, phone, ig, shoot }: { l: LeadSummary; lead: Lead | null; mail: string | null; phone?: string; ig?: string; shoot?: string }) {
  const name = l.name || l.email;
  const turn = lead ? turnOf(lead.events) : null;
  const [mine, since] = turn ? turn.text.split(" · ") : [];
  return (
    <header className="jgo-who">
      <div className="jgo-pic" data-lead-card-top="" aria-hidden="true">
        {initials(name)}
      </div>
      <h1>{name}</h1>
      <p className="jgo-ln">
        <span>{[stageWord(l), shootTag(l.kind === "session" && shoot ? shoot : l.kind)].filter(Boolean).join(", ")}</span>
        {mail ? <span>{mail}</span> : null}
        {phone ? <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a> : null}
        {ig ? (
          <a href={`https://instagram.com/${ig.replace(/^@/, "")}`} target="_blank" rel="noreferrer">
            {ig}
          </a>
        ) : null}
        {lead?.source ? <span>Found you: {lead.source}</span> : null}
      </p>
      {turn ? (
        <p className="jgo-turn">
          <b>{mine}</b> {since === "now" ? "since now" : `for ${since}`}
        </p>
      ) : null}
    </header>
  );
}

export function Road({ lead, log }: { lead: Lead; log: LeadEvent[] }) {
  const list = React.useRef<HTMLOListElement>(null);
  const steps = roadOf(lead, log);
  const at = steps.findIndex((s) => s.state === "at");
  // On a phone the road scrolls sideways: the step he is on starts in view.
  React.useLayoutEffect(() => {
    const el = list.current;
    const on = el?.children[at] as HTMLElement | undefined;
    if (el && on) el.scrollLeft = on.offsetLeft - el.offsetLeft - 110;
  }, [at]);
  return (
    <ol className="jgo-road" ref={list} aria-label="Where the job stands">
      {steps.map((s) => (
        <li key={s.name} data-state={s.state} aria-current={s.state === "at" ? "step" : undefined}>
          <b>{s.name}</b>
          {s.note}
        </li>
      ))}
    </ol>
  );
}

/** What is left, how much of it is in, and each paper with its state. */
export function MoneyFacts({ lead, view }: { lead: Lead; view: LeadView }) {
  const { owed, invoiced, paidAt, giftFull } = view;
  const total = invoiced ?? lead.quote;
  const inn = total !== undefined && owed !== undefined ? Math.max(0, total - owed) : 0;
  const papers = [...(lead.invoices ?? []), ...(lead.quotes ?? [])].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <>
      {total !== undefined && owed !== undefined ? (
        <>
          <p className="jgo-bal">
            <b>{usdTrim(owed > 0 ? owed : total)}</b> {owed > 0 ? (inn ? `left, ${usdTrim(inn)} of ${usdTrim(total)} in` : invoiced === undefined ? "quoted" : "to pay") : "paid"}
          </p>
          <div className="jgo-meter" aria-hidden="true">
            {inn ? <i data-in="" style={{ flex: inn }} /> : null}
            {owed > 0 ? <i style={{ flex: owed }} /> : null}
          </div>
        </>
      ) : (
        <p className="jgo-why">No price yet.</p>
      )}
      <Rows
        rows={[
          ["Deposit", lead.deposit ? (giftFull ? "Paid in full by gift" : `${usdTrim(depositOfLead(lead))}${paidAt ? `, ${dayLabel(paidAt)}` : ""}`) : null],
          ...handPayments(lead.events).map((e): [string, string] => [`In ${dayLabel(e.at)}`, `${usdTrim(e.amount ?? 0)}, ${(e.note ?? "").split(",")[0]}`]),
          ...papers.map((p): [string, string] => [
            `${isQuote(p) ? "Quote" : "Invoice"} ${p.no}`,
            `${stateChip(p, ymdPT(), dayLabel).label}${!isQuote(p) && paidIn(p) && balance(p) > 0 ? `, ${usdTrim(balance(p))} left` : ""}`,
          ]),
          ["Licence", lead.licence ? `${lead.licence.use || "Licence"}, ends ${dayLabel(`${lead.licence.end}T12:00:00`)}` : null],
        ]}
      />
    </>
  );
}

/** The month this job is in: a disk on the shoot, a bar under what is due. Every day is written below it too. */
export function Month({ lead }: { lead: Lead }) {
  const today = ymdPT(now());
  const days = jobDays(lead);
  const month = monthOf(days, today);
  if (!month) return null;
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const here = days.filter((d) => d.day.startsWith(month));
  const kind = (n: number) => {
    const on = here.filter((d) => Number(d.day.slice(8)) === n);
    return on.find((d) => d.kind === "shoot")?.kind ?? on[0]?.kind;
  };
  return (
    <Panel title={first.toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })} end={<span>{y}</span>}>
      <div className="jgo-mon" aria-hidden="true">
        {[..."SMTWTFS"].map((d, i) => (
          <small key={i}>{d}</small>
        ))}
        {Array.from({ length: count }, (_, i) => (
          <i key={i} data-kind={kind(i + 1)} style={i ? undefined : { gridColumnStart: first.getUTCDay() + 1 }}>
            {i + 1}
          </i>
        ))}
      </div>
      <ul className="jgo-key">
        {here.map((d, i) => (
          <li key={i}>
            {dayLabel(`${d.day}T12:00:00`)}, {d.what}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const SHOWN = 6;
export function History({ events, loading }: { events: LeadEvent[]; loading: boolean }) {
  const [all, setAll] = React.useState(false);
  const rows = [...events].reverse();
  return (
    <Panel
      title="History"
      end={
        rows.length > SHOWN ? (
          <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show less" : `Show all ${rows.length}`}
          </button>
        ) : null
      }
    >
      {loading ? <p className="jgo-why">Loading</p> : null}
      <ul className="jgo-log">
        {rows.slice(0, all ? undefined : SHOWN).map((e, i) => (
          <li key={i}>
            <time dateTime={e.at}>{dayLabel(e.at)}</time>
            <span>{eventSentence(e)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const FOCUS = "outline:2px solid var(--color-accent);outline-offset:2px";
export const OVERVIEW_CSS = `
.jgo{--acc:oklch(from var(--s) var(--dot) c h);--ok:light-dark(#1d6b3a,#86cf9c);container-type:inline-size;display:grid;gap:12px;max-width:1480px;margin-inline:auto;font:400 14px/1.45 var(--font-family-body);color:var(--color-text-primary);font-variant-numeric:tabular-nums}
.jgo :is(p,ul,ol,dl,dd){margin:0;padding:0;list-style:none}
.jgo-p{min-width:0;padding:14px 16px;border-radius:16px;background:var(--color-background-card)}
.jgo-p:focus{outline:none}
.jgo-h{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:28px;margin-bottom:8px;color:var(--soft)}
.jgo .jgo-p h2{margin:0;font:500 16px/1.3 var(--font-family-body);letter-spacing:-.01em!important;color:var(--color-text-primary)}
.jgo-h button,.jgo-warn button{position:relative;padding:4px 8px;margin:-4px -8px;border:0;border-radius:8px;background:none;color:var(--soft);font:inherit;cursor:pointer}
.jgo-h button::after,.jgo-warn button::after{content:"";position:absolute;inset:-8px 0}
.jgo-h button:hover{color:var(--color-text-primary)}.jgo-warn button{margin:0;color:var(--color-text-primary);text-decoration:underline;text-underline-offset:3px}
.jgo :is(button,input,textarea,a):focus-visible{${FOCUS}}
.jgo-who{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px 14px;align-items:center}
.jgo-pic{grid-row:1/3;width:58px;height:72px;display:grid;place-items:center;border-radius:12px;font-size:18px;font-weight:500;background:linear-gradient(215deg,oklch(from var(--s) var(--s1) calc(c*var(--sc)) h),var(--face))}
.jgo-who h1{margin:0;align-self:end;font:500 28px/1.15 var(--font-family-heading);overflow-wrap:anywhere}
.jgo-ln{grid-column:2;display:flex;flex-wrap:wrap;gap:2px 16px;color:var(--soft)}.jgo-ln a{color:inherit;text-underline-offset:3px}
.jgo-turn{grid-row:1/3;grid-column:3;text-align:right;color:var(--soft)}.jgo-turn b{display:block;font-weight:500;font-size:16px;color:var(--color-text-primary)}
.jgo-road{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}
.jgo-road li{padding-top:7px;border-top:4px solid var(--veil);color:var(--soft);font-size:13px}.jgo-road b{display:block;font-weight:500;font-size:14px}
.jgo-road [data-state=done]{border-color:var(--acc)}.jgo-road [data-state=at]{border-color:var(--color-text-primary)}.jgo-road :is([data-state=done],[data-state=at]) b{color:var(--color-text-primary)}
.jgo-notes{display:grid;gap:10px}.jgo-notes:empty{display:none}
.jgo-shut{display:flex;justify-content:flex-end;margin-bottom:-4px}.jgo-full{display:grid;gap:18px}
.jgo-g{display:grid;grid-template-columns:minmax(0,2.1fr) minmax(0,1fr) minmax(0,1fr);gap:12px;align-items:stretch}
.jgo-g>div,.jgo-row>div{display:grid;gap:12px;align-content:start;min-width:0}
.jgo-g>div>:last-child{align-self:stretch}.jgo-g>div:first-child:has(>:only-child){grid-template-rows:1fr}
.jgo-g>.jgo-row{grid-column:1/-1;grid-template-columns:minmax(0,2.1fr) minmax(0,2fr);align-items:start}
.jgo-g>.jgo-more{grid-template-columns:repeat(2,minmax(0,1fr))}
.jgo-talk{display:grid;gap:14px}.jgo-talk .jgo-h{margin-bottom:-6px}
.jgo-dl>div{display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-top:1px solid var(--veil)}.jgo-dl>div:first-child{border:0;padding-top:0}
.jgo-dl dt{color:var(--soft)}.jgo-dl dd{text-align:right;min-width:0;overflow-wrap:anywhere}.jgo-dl [data-tone=good]{color:var(--ok)}.jgo-dl [data-tone=late]{color:var(--red)}
.jgo-bal{color:var(--soft)}.jgo-bal b{margin-right:4px;font:500 26px/1.1 var(--font-family-heading);letter-spacing:-.025em;color:var(--color-text-primary)}
.jgo-meter{display:flex;gap:3px;height:8px;margin:10px 0 12px}.jgo-meter i{border-radius:3px;background:var(--veil)}.jgo-meter [data-in]{background:var(--ok)}
.jgo-log li{display:grid;grid-template-columns:52px minmax(0,1fr);gap:10px;padding:4px 0;overflow-wrap:anywhere}.jgo-log time{color:var(--soft)}
.jgo-mon{display:grid;grid-template-columns:repeat(7,1fr);row-gap:1px;text-align:center;isolation:isolate}.jgo-mon small{font-size:12px;color:var(--soft)}
.jgo-mon i{position:relative;height:29px;display:grid;place-items:center;font-style:normal;color:var(--soft)}
.jgo-mon [data-kind]{color:var(--color-text-primary);font-weight:500}.jgo-mon [data-kind=shoot]{color:light-dark(#fff,#111)}
.jgo-mon [data-kind=shoot]::before{content:"";position:absolute;z-index:-1;width:28px;height:28px;border-radius:50%;background:var(--color-text-primary)}
.jgo-mon [data-kind=due]::after{content:"";position:absolute;bottom:0;width:14px;height:3px;border-radius:2px;background:var(--acc)}
.jgo-key{color:var(--soft);font-size:13px}.jgo .jgo-key{margin-top:8px}

.jgo-step{padding:18px;background:linear-gradient(215deg,oklch(from var(--s) var(--s1) calc(c*var(--sc)) h),var(--face) 66%)}
.jgo .jgo-step h2{font-size:22px;line-height:1.2;letter-spacing:-.015em!important}
.jgo-why{color:var(--soft)}.jgo-step>.jgo-why{margin:3px 0 14px}
.jgo-do{display:grid;grid-template-columns:minmax(0,1fr) 250px;gap:18px}
.jgo-fs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:8px;font-size:13px;color:var(--soft)}
.jgo-fs :is(input,output){display:flex;align-items:center;width:100%;height:44px;margin-top:3px;padding:0 11px;border:0;border-radius:10px;font:400 16px/1.3 var(--font-family-body);color:var(--color-text-primary)}
.jgo-fs input,.jgo-step textarea{background:var(--veil)}.jgo-fs output{padding-inline:2px;overflow-wrap:anywhere}
.jgo-step textarea{display:block;width:100%;min-height:196px;padding:12px;border:0;border-radius:12px;font:400 16px/1.45 var(--font-family-body);color:var(--color-text-primary);resize:vertical;field-sizing:content}
.jgo-step :is(input,textarea):disabled{opacity:.7}
.jgo-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.jgo-act button{min-height:48px;padding:0 18px;border:0;border-radius:12px;background:var(--veil);color:var(--color-text-primary);font:500 15px/1.2 var(--font-family-body);cursor:pointer}
.jgo-act [data-main]{flex:1 1 170px;background:var(--color-text-primary);color:light-dark(#fff,#111)}.jgo-act [aria-disabled=true]{cursor:default;opacity:.75}
.jgo .jgo-then{margin-top:10px;color:var(--soft);min-height:20px}.jgo .jgo-warn{margin-top:8px}
.jgo-paper{border-radius:6px;overflow:hidden}.jgo-doc{align-self:start}.jgo-doc>div+div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 10px;margin-top:8px;font-size:13px;color:var(--soft)}
.jgo-pick{position:relative;color:var(--color-text-primary);text-decoration:underline;text-underline-offset:3px;cursor:pointer}.jgo-pick::after{content:"";position:absolute;inset:-12px -4px}
.jgo-pick input{position:absolute;opacity:0;width:1px;height:1px}.jgo-pick:focus-within{${FOCUS}}
@container(max-width:1120px){.jgo-g{grid-template-columns:repeat(2,minmax(0,1fr))}.jgo-g>div:first-child{grid-column:1/-1}}
@container(max-width:760px){
.jgo-g{grid-template-columns:minmax(0,1fr);gap:10px}.jgo-g>div,.jgo-row>div{display:contents}
.jgo-step{order:-3;padding:14px}.jgo-talk{order:-2}.jgo-money{order:-1}
.jgo-do{grid-template-columns:minmax(0,1fr)}.jgo-doc{display:grid;grid-template-columns:104px minmax(0,1fr);gap:12px;align-items:end}.jgo-doc>div+div{flex-direction:column;margin:0}
.jgo-who{grid-template-columns:auto minmax(0,1fr)}.jgo-who h1{font-size:24px}.jgo-turn{grid-row:3;grid-column:1/-1;text-align:left}.jgo-turn b{display:inline}
.jgo-act button{padding:0 13px}
.jgo-road{display:flex;overflow-x:auto;scrollbar-width:none;margin-inline:-16px!important;padding-inline:16px!important}.jgo-road li{flex:0 0 96px}}
@media (pointer:coarse){.jgo-h button::after,.jgo-warn button::after{inset:-10px 0}}
@media (hover:hover) and (prefers-reduced-motion:no-preference){.jgo :is(button,a){transition:color .16s,opacity .16s}}
`;
