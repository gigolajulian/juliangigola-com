"use client";

/* ── Leads in Daylight (lib/flags/daylight.ts) ────────────────────
 * Every open lead on the same line as Today, by the day of its shoot or call: no date yet, coming up, shot. The chip takes the sky of
 * that hour. Beside it is the same panel as on Today (`Record`). Board is the other way to see them, from the filter.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { ColorBoard } from "@/components/leads/color";
import { Band, Record, Shot, up, useShots, wasShot } from "@/components/leads/daylight";
import { FindGlyph, PlusGlyph } from "@/components/leads/desk-nav";
import { glyph } from "@/components/desk/chrome";
import { nameOf, tell } from "@/components/leads/person";
import { RefreshButton, RefreshNote } from "@/components/leads/pull-refresh";
import { FailedRetry } from "@/components/leads/states";
import type { DeskMail } from "@/components/leads/reply";
import { useDue } from "@/components/leads/today";
import type { PutOff } from "@/components/leads/triage";
import { lastFrom, type Waiting } from "@/components/leads/waiting";
import { clearOrder, type ClearRow } from "@/lib/leads/clear-order";
import { leadLines, type LeadLine } from "@/lib/leads/daylight";
import { ago, isSetAside, now, stageWord, ymdPT } from "@/lib/leads/lead-desk";
import { dueTasks, listStage, type LeadSummary, type Stage } from "@/lib/leads/leads";
import { lateLeads, STAGE_GROUPS, stageGroup, type StageGroup } from "@/lib/leads/stage-color";
import { canonicalEmail } from "@/lib/seal";

const FilterGlyph = glyph(<path d="M4 7h16M7 12h10M10 17h4" />);

export type DayLeadsProps = {
  /** Every open lead the source, deal and words let through. */
  leads: LeadSummary[];
  mail: DeskMail[] | null;
  w: Waiting;
  putOff: PutOff;
  pick: string | null;
  setPick: (id: string) => void;
  open: (l: LeadSummary, list?: string[]) => void;
  onMove: (l: LeadSummary, stage: Stage) => void;
  find: () => void;
  add: () => void;
  phone: boolean;
  board: boolean;
  /** The other lists of Leads: name, count, press. */
  lists: [string, number | null, () => void][];
  stage: StageGroup | "All";
  setStage: (s: StageGroup | "All") => void;
  /** The source, the deal, the view and the words, as the desk draws them. */
  controls: React.ReactNode;
  /** What they are set to, in words. */
  filtered: string;
  /** Sets them all to everyone. */
  all: () => void;
  /** Over the line: suggestions, a list that did not load, or the wait for it. */
  top: React.ReactNode;
  ready: boolean;
};

export function DayLeads({ leads, mail, w, putOff, pick, setPick, open, onMove, find, add, phone, board, stage, setStage, lists, controls, filtered, all, top, ready }: DayLeadsProps) {
  const narrow = useMediaQuery("(max-width: 959px)");
  const solo = phone || narrow || board;
  const at = now();
  const today = ymdPT(at);
  const [filtering, setFiltering] = React.useState(false);
  const { pastDue, taskRows, ready: billed, retry } = useDue(today);
  const bills = Array.isArray(pastDue) ? pastDue : [];
  const tasks = Array.isArray(taskRows) ? taskRows : [];
  const shown = leads.filter((l) => stage === "All" || stageGroup(listStage(l)) === stage);
  // Who waits on him and why, in Today's words.
  const due = { bills, tasks: dueTasks(tasks.filter((t) => leads.some((l) => l.id === t.lead && !isSetAside(l))), today) };
  const needs = new Map(clearOrder(shown, due, at).filter((r) => !w.answered(r.l)).map((r) => [r.l.id, r]));
  const lateIds = lateLeads(bills, tasks, today);
  const parts = leadLines(shown, at, (l) => needs.has(l.id));
  const lines = [...parts.none, ...parts.coming, ...parts.shot];
  const cur = lines.find(({ l }) => l.id === pick) ?? lines.find(({ l }) => needs.has(l.id)) ?? lines[0];
  const rowOf = (l: LeadSummary): ClearRow => needs.get(l.id) ?? { l, reason: stageWord(l), age: ago(l.lastAt), group: "Can still book", late: false, ms: Date.parse(l.lastAt) };

  // Kept, so a list that changes does not swap the person he is reading.
  const id = solo ? undefined : cur?.l.id;
  React.useEffect(() => {
    if (ready && id && id !== pick) setPick(id);
  });
  const owes = bills.some((b) => b.lead === id);
  const draft = !solo && cur && !owes ? lastFrom(mail, cur.l)?.id : undefined;
  const { load } = w;
  React.useEffect(() => {
    if (!draft) return;
    const t = setTimeout(() => load(draft), 250);
    return () => clearTimeout(t);
  }, [draft, load]);

  const shots = useShots(ready && shown.some(wasShot));
  const shotOf = (l: LeadSummary) => (wasShot(l) ? shots?.get(canonicalEmail(l.email)) : undefined);
  // Not before the bills are in: a late one changes what goes to them.
  const told = billed && cur && tell(rowOf(cur.l), mail, bills, w.drafts);
  const mine = !!cur && needs.has(cur.l.id);
  // With nothing of theirs to answer, the panel says what he last wrote.
  const calm = told && cur && !mine && !told.mail && !told.bills.length && !cur.l.mail?.in ? { ...told, heading: "Waiting on them", said: cur.l.mail?.note ? `You wrote: ${cur.l.mail.note}` : `${stageWord(cur.l)}.` } : told;

  /** Its buttons leave with the press, so the focus goes to their row. */
  const toRow = (l: LeadSummary) => document.querySelector<HTMLElement>(`[data-lead-id="${CSS.escape(l.id!)}"]`)?.focus();

  const openIn = (l: LeadSummary) => open(l, lines.map((x) => x.l.id!));
  const line = ({ l, chip }: LeadLine) => {
    const r = needs.get(l.id);
    const on = !solo && l.id === cur?.l.id;
    return (
      <li key={l.id} className="jgd-li">
        <button
          type="button"
          data-lead-id={l.id}
          className="jgd-row"
          aria-pressed={solo ? undefined : on}
          onClick={(e) => {
            if (solo) return openIn(l);
            // Enter on the picked one goes to the reply.
            if (on && e.detail === 0) document.querySelector<HTMLElement>("[data-reply]")?.focus();
            else setPick(l.id!);
          }}
        >
          <Band chip={chip} />
          <span className="jgd-rt">
            <b>{nameOf(l)}</b>
            <span data-late={lateIds.has(l.id!) ? "" : undefined}>{[l.kind && up(l.kind), r ? r.reason.replace(/^Reply: /, "") : stageWord(l)].filter(Boolean).join(". ")}</span>
          </span>
          <Shot src={shotOf(l)} />
        </button>
      </li>
    );
  };
  const part = (title: string, xs: LeadLine[]) =>
    xs.length ? (
      <section aria-label={title}>
        <h2>{title}</h2>
        <ul>{xs.map(line)}</ul>
      </section>
    ) : null;

  return (
    <div className="jgd" data-solo={solo || !told ? "" : undefined}>
      <div className="jgd-mid">
        <header>
          <h1>{ready ? `${shown.length} ${shown.length === 1 ? "lead" : "leads"}` : "Leads"}</h1>
          <div className="jgd-tools">
            <IconButton label="Search" tooltip="Search" variant="secondary" icon={<Icon icon={FindGlyph} />} onClick={find} />
            <IconButton label={`Filter: ${filtered}${stage === "All" ? "" : `, ${stage}`}`} tooltip="Filter" variant="secondary" icon={<Icon icon={FilterGlyph} />} aria-expanded={filtering} onClick={() => setFiltering(!filtering)} />
            <IconButton label="New lead" tooltip="New lead" variant="secondary" icon={<Icon icon={PlusGlyph} />} onClick={add} />
            <RefreshButton />
          </div>
          <RefreshNote />
        </header>
        <nav aria-label="Leads lists" className="jgd-lists">
          {lists.map(([name, n, go]) => (
            <button key={name} type="button" onClick={go}>
              {name}{" "}
              {n ? <span>{n}</span> : null}
            </button>
          ))}
        </nav>
        <p className="jgd-shows">
          Showing {[filtered.toLowerCase(), stage === "All" ? null : stage.toLowerCase()].filter(Boolean).join(", ")}
        </p>
        {filtering ? (
          <div className="jgd-filter">
            {controls}
            <div className="jg-tabscroll">
              <SegmentedControl label="Stage" value={stage} onChange={(v) => setStage(v as StageGroup | "All")} size={phone ? "lg" : "sm"}>
                <SegmentedControlItem value="All" label="All" />
                {STAGE_GROUPS.map(([g]) => (
                  <SegmentedControlItem key={g} value={g} label={g} />
                ))}
              </SegmentedControl>
            </div>
          </div>
        ) : null}
        {top}
        {typeof pastDue === "string" ? <FailedRetry what="overdue invoices" rows={0} onRetry={retry} /> : null}
        {typeof taskRows === "string" ? <FailedRetry what="tasks" rows={0} onRetry={retry} /> : null}
        {!ready ? null : !shown.length ? (
          <div className="jgd-off">
            <p>No leads match that.</p>
            <Button label="Show everyone" size="sm" variant="secondary" onClick={() => (setStage("All"), all())} />
          </div>
        ) : board ? (
          <ColorBoard leads={shown} open={open} onMove={onMove} lateIds={lateIds} />
        ) : (
          <>
            {part("No date yet", parts.none)}
            {part("Coming up", parts.coming)}
            {part("Shot", parts.shot)}
          </>
        )}
      </div>
      {solo || !calm ? null : (
        <Record
          key={calm.row.l.id}
          t={calm}
          w={w}
          shot={shotOf(calm.row.l)}
          answered={w.answered(calm.row.l)}
          open={() => openIn(calm.row.l)}
          later={mine ? () => void (putOff.snooze(calm.row.l, 1) && (w.note(calm.row.l.id!, "later"), toRow(calm.row.l))) : undefined}
          done={mine ? () => void (putOff.done(calm.row.l, calm.bills.length ? `${nameOf(calm.row.l)}: hidden for 30 days, still unpaid` : undefined) && (w.note(calm.row.l.id!, "done"), toRow(calm.row.l))) : undefined}
          send={(text) => w.send(calm.row.l, calm.subject, text, calm.mail)}
        />
      )}
    </div>
  );
}
