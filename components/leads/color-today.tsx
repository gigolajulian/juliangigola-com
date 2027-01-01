"use client";

/* ── the top of Today, in color (lib/flags/deskcolor.ts) ──────────
 * Who is waiting on him, in the order he clears them (lib/leads/clear-order.ts). The picked one shows what they asked, the
 * session that fits and the draft; "Clear them one by one" is the same people a card at a time (clear.tsx). Then the jobs.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { ClearView, Hints, Tick, TODAY_CSS } from "@/components/leads/clear";
import { Face, LeadCard } from "@/components/leads/color";
import type { InvoiceRow } from "@/components/leads/invoices";
import { nameOf, Person, tell, type Told } from "@/components/leads/person";
import { RefreshButton, RefreshNote } from "@/components/leads/pull-refresh";
import type { DeskMail } from "@/components/leads/reply";
import { LoadingRows } from "@/components/leads/states";
import { useSwipeOff } from "@/components/leads/swipe-off";
import { saidLine, SnoozeMenu, untilReply, useTriageKeys, type PutOff, type Sel, type SnoozeFor } from "@/components/leads/triage";
import { lastFrom, type Waiting } from "@/components/leads/waiting";
import { CLEAR_GROUPS, CLEAR_RULE, clearOrder, COLD_DAYS, fitOf, type ClearRow } from "@/lib/leads/clear-order";
import { dollarsLabel, now, shootDay, ymdPT } from "@/lib/leads/lead-desk";
import { type LeadSummary, type TaskRow } from "@/lib/leads/leads";
import { carded, lateLeads } from "@/lib/leads/stage-color";
import { TZ } from "@/lib/time-zone";

const hello = () => {
  const h = +new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(now());
  return h < 5 || h >= 18 ? "Good evening" : h < 12 ? "Good morning" : "Good afternoon";
};
const WORDS = ["No one", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const waitingLine = (n: number) => `${WORDS[n] ?? n} ${n === 1 ? "person is" : n ? "people are" : "is"} waiting on you`;

export type ColorTop = {
  mail: DeskMail[] | null;
  putOff: PutOff;
  w: Waiting;
  /** Who is picked, kept in the desk so it is there after a lead is closed. */
  sel: Sel;
  setSel: (s: Sel) => void;
  add: () => void;
  find: () => void;
};
export type Due = { bills: InvoiceRow[]; tasks: (TaskRow & { late: boolean })[] };
/** One that just left, drawn where it was while the row closes. */
type Ghost = { row: ClearRow; at: number };
const CLOSE_MS = 420;
export type HeroProps = ColorTop & { leads: LeadSummary[]; due: Due; open: (l: LeadSummary) => void; loading?: boolean; phone: boolean };

/** A number that says it changed. */
export const Count = ({ n }: { n: number }) => (
  <span className="jgt-n">{n}</span>
);

function Row({ r, on, gone, phone, pick, off }: { r: ClearRow; on: boolean; gone: boolean; phone: boolean; pick: (keys: boolean) => void; off: (how: "later" | "done") => boolean }) {
  const { l } = r;
  const box = useSwipeOff<HTMLButtonElement>(phone, (side) => off(side > 0 ? "later" : "done"), 0, gone);
  const fit = fitOf(l);
  return (
    <li className="jgt-row" data-gone={gone ? "" : undefined} inert={gone}>
      <div data-key-row={gone ? undefined : l.id}>
        <button ref={box} type="button" aria-pressed={on} onClick={(e) => pick(e.detail === 0)}>
          <span className="jgt-av">
            <Face />
            <Tick />
          </span>
          <span>
            <b title={nameOf(l)}>{nameOf(l)}</b>
            <small data-late={r.late ? "" : undefined}>{r.reason.replace(/^Reply: /, "")}</small>
            {fit ? <i>{[fit.name, fit.price === null ? "by quote" : dollarsLabel(fit.price)].join(", ")}</i> : null}
          </span>
          <em>{r.age}</em>
        </button>
      </div>
    </li>
  );
}

/** The people waiting, who is picked, and what each press does to them: the same behind both looks of Today.
    `arrange`: the order on screen, when it is not the order he clears them in. `reply`: what Enter on the picked one does. */
export function useQueue({ leads, due, open, loading, mail, putOff, w, sel, setSel, phone, arrange, reply }: HeroProps & { arrange?: (rows: ClearRow[]) => ClearRow[]; reply?: (t: Told) => void }) {
  const [cold, setCold] = React.useState(false);
  const [ghosts, setGhosts] = React.useState<Ghost[]>([]);
  const clear = clearOrder(leads, due, now(), w.write ?? undefined).filter((r) => !w.answered(r.l));
  // One by one is always the order he clears them in.
  const list = arrange && !w.open ? arrange(clear) : clear;
  // The one he picked; when they leave, the one that took their place.
  const found = sel ? list.findIndex((r) => r.l.id === sel.id) : -1;
  const i = found >= 0 ? found : Math.max(0, sel ? Math.min(sel.at, list.length - 1) : list.indexOf(clear[0]));
  const cur = list[i] as ClearRow | undefined;
  const next = (list[i + 1] ?? list[i - 1]) as ClearRow | undefined;
  const isCold = (r?: ClearRow) => r?.group === "Going cold";
  const showCold = cold || isCold(cur) || !list.some((r) => !isCold(r));
  const picked: Sel = cur ? { id: cur.l.id!, at: i } : null;
  // Kept, so a list that changes does not swap the person he is reading.
  React.useEffect(() => {
    if (!loading && picked && (picked.id !== sel?.id || picked.at !== sel.at)) setSel(picked);
  });

  // Their drafts: the one shown and the next, and on a phone, which shows no one until he opens the cards, none before. A moment late, so J held down opens nothing.
  const [m1, m2] = (phone && !w.open ? [] : [cur, next]).map((r) => (r && !due.bills.some((b) => b.lead === r.l.id) ? lastFrom(mail, r.l)?.id : undefined));
  const { load } = w;
  React.useEffect(() => {
    const t = setTimeout(() => [m1, m2].forEach((id) => id && load(id)), 250);
    return () => clearTimeout(t);
  }, [m1, m2, load]);

  /** Takes one off the list and says whether it left. */
  const left = (r: ClearRow) => {
    const ghost = { row: r, at: list.indexOf(r) };
    setGhosts((g) => [...g, ghost]);
    setTimeout(() => setGhosts((g) => g.filter((x) => x !== ghost)), CLOSE_MS);
    return true;
  };
  const row = (id: string) => list.find((r) => r.l.id === id)!;
  const done = (id: string) => {
    const r = row(id);
    const billed = due.bills.some((b) => b.lead === id);
    return putOff.done(r.l, billed ? `${nameOf(r.l)}: hidden for 30 days, still unpaid` : undefined) && (w.note(id, "done"), left(r));
  };
  const snooze = (id: string, how: SnoozeFor) => putOff.snooze(row(id).l, how) && (w.note(id, "later"), left(row(id)));
  const start = (write: boolean) => {
    if (!cur) return;
    const t = tell(cur, mail, due.bills, w.drafts);
    if (write && reply) return reply(t);
    if (write && !t.act.writes) return open(cur.l);
    w.setWrite(write ? cur.l.id! : null);
    w.setOpen(true);
  };

  const home = React.useRef<HTMLHeadingElement>(null);
  // Closed, and what opened it has left the list: the heading takes the focus.
  const wasOpen = React.useRef(false);
  React.useLayoutEffect(() => {
    if (wasOpen.current && !w.open && document.activeElement === document.body) home.current?.focus({ preventScroll: true });
    wasOpen.current = w.open;
  }, [w.open]);
  // J and K walk the rows on screen.
  const ids = list.filter((r) => showCold || !isCold(r)).map((r) => r.l.id!);
  // One object until it changes: a new one each time it draws would take the focus back to the row from whatever he tabbed to.
  const focus = picked && sel?.id === picked.id ? sel.focus : undefined;
  const [pid, pat] = [picked?.id, picked?.at ?? 0];
  const keySel = React.useMemo<Sel>(() => (pid ? { id: pid, at: pat, ...(focus ? { focus } : {}) } : null), [pid, pat, focus]);
  const keys = useTriageKeys({
    ids,
    on: !phone && !loading && !w.open,
    sel: keySel,
    setSel,
    open: () => start(true),
    done,
    snooze,
    canWait: (id) => untilReply(row(id).l),
    undo: putOff.undo,
    home,
  });

  const drawn = [...list];
  for (const g of ghosts) if (!list.some((r) => r.l.id === g.row.l.id)) drawn.splice(Math.min(g.at, drawn.length), 0, g.row);
  const told = cur && tell(cur, mail, due.bills, w.drafts);
  const view = w.open ? (
    <ClearView
      t={told}
      next={next && tell(next, mail, due.bills, w.drafts)}
      left={list.length}
      w={w}
      phone={phone}
      said={saidLine(putOff.said)}
      done={done}
      snooze={snooze}
      undo={() => {
        const id = putOff.undo();
        if (id) setSel({ id, at: 0 });
        return id;
      }}
      move={(by) => {
        const r = list[i + by];
        if (r) setSel({ id: r.l.id!, at: i + by });
        return !!r;
      }}
      send={(text) => told && (left(told.row), w.send(told.row.l, told.subject, text, told.mail))}
      open={(l) => {
        w.setOpen(false);
        open(l);
      }}
    />
  ) : null;
  /** From the first one he clears. */
  const run = () => {
    setSel({ id: clear[0].l.id!, at: 0 });
    w.setWrite(null);
    w.setOpen(true);
  };
  return { list, drawn, cur, told, home, keys, start, run, left, done, snooze, setCold, showCold, isCold, view };
}

export function ColorHero(props: HeroProps) {
  const { loading, w, setSel, add, find, phone } = props;
  const { list, drawn, cur, told, home, keys, start, done, snooze, setCold, showCold, isCold, view } = useQueue(props);
  return (
    <>
      <style>{TODAY_CSS}</style>
      <div className="jgc-hi">
        <div>
          <p>{hello()}, Julian</p>
          <h1 ref={home} tabIndex={-1}>
            {loading ? "Today" : waitingLine(list.length)}
          </h1>
          <RefreshNote />
        </div>
        <div>
          <Button label="Search" variant="secondary" onClick={find} />
          <Button label="New lead" variant="secondary" onClick={add} />
          <RefreshButton />
        </div>
        {!loading && cur ? (
          <div className="jgt-go">
            <Button label="Clear them one by one" variant="primary" size={phone ? "lg" : "md"} onClick={() => (phone && setSel({ id: list[0].l.id!, at: 0 }), start(false))} />
          </div>
        ) : null}
      </div>
      {loading ? (
        <div className="jgc-pan" style={{ padding: 16 }}>
          <LoadingRows rows={4} />
        </div>
      ) : drawn.length ? (
        <section className="jgc-pan jgt" aria-label="Waiting on you">
          <div className="jgt-rule">
            <p>{CLEAR_RULE}</p>
            {phone ? null : (
              <Hints
                of={[
                  ["j", "k", "Move"],
                  ["enter", "Reply"],
                  ["e", "Done"],
                  ["h", "Snooze"],
                  ["z", "Undo"],
                ]}
              />
            )}
          </div>
          <div className="jgt-who">
            {CLEAR_GROUPS.map((g) => {
              const rows = drawn.filter((r) => r.group === g);
              if (!rows.length) return null;
              const n = list.filter((r) => r.group === g).length;
              const shut = g === "Going cold" && !showCold;
              return (
                <section key={g} aria-label={g}>
                  {g === "Going cold" ? (
                    <button type="button" className="jgt-gh" aria-expanded={!shut} onClick={() => (isCold(cur) && list[0] !== cur && setSel({ id: list[0].l.id!, at: 0 }), setCold(shut))}>
                      <b>{g}</b>
                      <small>Nothing from you in {COLD_DAYS} days</small>
                      <Count key={n} n={n} />
                      <svg aria-hidden viewBox="0 0 24 24">
                        <path d="M6 9l6 6 6-6" />
                      </svg>
                    </button>
                  ) : (
                    <h2 className="jgt-gh">
                      <b>{g}</b>
                      <Count key={n} n={n} />
                    </h2>
                  )}
                  {shut ? null : (
                    <ul>
                      {rows.map((r) => (
                        <Row
                          key={r.l.id}
                          r={r}
                          on={r.l.id === cur?.l.id}
                          gone={!list.includes(r)}
                          phone={phone}
                          pick={(byKey) => {
                            const again = r.l.id === cur?.l.id;
                            setSel({ id: r.l.id!, at: list.indexOf(r) });
                            // A phone has no room for the preview: the card is it. On a computer Enter on the picked row replies.
                            if (phone) w.setOpen(true);
                            else if (again && byKey) start(true);
                          }}
                          off={(how) => (how === "done" ? done(r.l.id!) : snooze(r.l.id!, 1))}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
          {told && !phone ? (
            <div className="jgt-pane" key={told.row.l.id}>
              <Person t={told} w={w} />
              <div className="jgt-act">
                <Button label={told.act.label} variant="primary" onClick={() => start(true)} />
                <span className="jgt-later">
                  {keys.menu ? <SnoozeMenu l={told.row.l} pick={keys.pick} close={() => keys.setMenu(false)} /> : null}
                  <Button label="Tomorrow" variant="secondary" onClick={() => snooze(told.row.l.id!, 1)} />
                </span>
                <span className="jgt-end">
                  <Button label="Done" variant="ghost" onClick={() => done(told.row.l.id!)} />
                </span>
              </div>
            </div>
          ) : null}
        </section>
      ) : (
        <div className="jgc-pan jgt-zero">
          <h2>You have answered everyone</h2>
          <p>{w.tally ? `${w.tally}.` : "New mail shows up here."}</p>
        </div>
      )}
      {view}
    </>
  );
}

const PAPER_DONE = ["Signed", "Not needed"];
/** With one job there is room beside its card for what is left to do before it. */
function JobFacts({ l }: { l: LeadSummary }) {
  const fit = fitOf(l);
  const facts: [string, string, boolean][] = [
    ["Contract", l.contract ?? "Not sent", PAPER_DONE.includes(l.contract ?? "")],
    ["Release", l.release ?? "Not sent", PAPER_DONE.includes(l.release ?? "")],
    ...(l.paid ? ([["Deposit", "Paid", true]] as [string, string, boolean][]) : []),
    ...(l.quote ? ([["Price", dollarsLabel(l.quote), true]] as [string, string, boolean][]) : []),
  ];
  return (
    <div className="jgc-pan jgt-facts">
      <h3>{fit?.name ?? "This job"}</h3>
      <ul>
        {facts.map(([k, v, ok]) => (
          <li key={k} data-ok={ok ? "" : undefined}>
            <Tick open={!ok} />
            {k}
            <span>{v}</span>
          </li>
        ))}
      </ul>
    </div>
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
      <div className="jgc-jobs" data-one={jobs.length === 1 ? "" : undefined}>
        {jobs.map(({ l }, i) => (
          <LeadCard key={l.id} l={l} at={i + 3} open={open} late={lateIds.has(l.id!)} />
        ))}
        {jobs.length === 1 ? <JobFacts l={jobs[0].l} /> : null}
      </div>
    </section>
  );
}
