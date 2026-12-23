"use client";

/* ── Your move, by time (lib/flags/leadlook.ts) ───────────────────
 * Today as one list: late first, then by when they last wrote (`yourMove`). From 960px the picked lead is open beside it; under
 * that the list is the page and a row opens the lead. The first row shows on its own, but only a lead he picks counts as opened.
 * What Today had besides is behind Day.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { List, ListItem } from "@astryxdesign/core/List";
import { Initial, Pill } from "@/components/leads/look";
import { SwipeCtx } from "@/components/leads/lead-row";
import { PeekCtx, usePeek } from "@/components/leads/peek";
import { RefreshNote } from "@/components/leads/pull-refresh";
import { LeadMark } from "@/components/leads/row";
import { FailedRetry, LoadingRows } from "@/components/leads/states";
import { useDue } from "@/components/leads/today";
import { KeyHints, SnoozeMenu, untilReply, useTriageKeys, type PutOff, type Sel } from "@/components/leads/triage";
import { isSetAside, now, ymdPT } from "@/lib/leads/lead-desk";
import { dueTasks, type LeadSummary } from "@/lib/leads/leads";
import { yourMove, type MoveRow } from "@/lib/leads/your-move";

function Row({
  row: { l, reason, age },
  press,
  menu,
  ...rest
}: {
  row: MoveRow;
  press: () => void;
  /** The snooze menu the H key opened on it. */
  menu: React.ReactNode;
} & Pick<React.ComponentProps<typeof ListItem>, "isSelected">) {
  // The phone's hold and swipes, as the desk's other rows have them.
  const onPeek = React.use(PeekCtx);
  const swipeOf = React.use(SwipeCtx);
  const peek = usePeek(l, (a, x) => (onPeek && a !== "open" ? onPeek(a, x) : press()));
  return (
    <>
      <ListItem
        {...rest}
        {...(swipeOf ? { swipe: swipeOf(l) } : null)}
        {...(onPeek ? peek.row : null)}
        onClick={() => !peek.clicked() && press()}
        label={
          <LeadMark l={l}>
            <span className="jgl-row">
              <Initial name={l.name || l.email} />
              <span className="jgl-tx">
                <b>{l.name || l.email}</b>
                <span>{reason}</span>
              </span>
              <span className="jgl-ag">{age}</span>
              {l.unread ? <i className="jgl-dot" role="img" aria-label="Not opened" /> : <i />}
            </span>
          </LeadMark>
        }
        endContent={menu}
      />
      {onPeek ? peek.layer : null}
    </>
  );
}

export function YourMove({
  leads,
  loading,
  beside,
  sel,
  setSel,
  open,
  pane,
  day,
  dayOn,
  setDay,
  add,
  scrollRef,
  keys,
}: {
  leads: LeadSummary[];
  loading: boolean;
  /** There is room for the lead beside the list. */
  beside: boolean;
  /** The picked lead; the desk keeps it, so it is still picked after another page. `focus`: he chose it. */
  sel: Sel;
  setSel: (s: Sel) => void;
  /** The lead on its own page. */
  open: (l: LeadSummary) => void;
  pane: (l: LeadSummary, picked: boolean) => React.ReactNode;
  day: React.ReactNode;
  dayOn: boolean;
  setDay: (on: boolean) => void;
  add: () => void;
  /** Where the list was scrolled to: a lead opened over it takes it off the page. */
  scrollRef: React.RefObject<number>;
  keys?: Pick<PutOff, "done" | "snooze" | "undo">;
}) {
  // Rows move down a group as they age.
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);
  const at = now();
  const today = ymdPT(at);
  const { pastDue, taskRows, retry, ready } = useDue(today);
  const failed = [typeof pastDue === "string" && "overdue invoices", typeof taskRows === "string" && "tasks"].filter(Boolean).join(" and ");
  const tasks = dueTasks(
    (Array.isArray(taskRows) ? taskRows : []).filter((t) => leads.some((l) => l.id === t.lead && !isSetAside(l))),
    today,
  );
  const groups = yourMove(leads, { bills: Array.isArray(pastDue) ? pastDue : [], tasks }, at, beside ? sel?.id : undefined);
  const rows = groups.flatMap(([, r]) => r);
  const ids = rows.map((r) => r.l.id!);
  const found = sel ? ids.indexOf(sel.id) : -1;
  // Beside the list a lead is always open: when the picked one leaves, the one that took its place.
  const i = found >= 0 || !beside ? found : Math.min(sel?.at ?? 0, ids.length - 1);
  const cur = rows[i]?.l;
  const picked: Sel = beside && cur && cur.id !== sel?.id ? { id: cur.id!, at: i } : sel;
  // Kept in the desk, so a list that changes does not swap the lead he is reading. Not before the late ones are in: they are first.
  React.useEffect(() => {
    if (!loading && ready && picked !== sel) setSel(picked);
  });

  const home = React.useRef<HTMLHeadingElement>(null);
  const lead = (id: string) => rows.find((r) => r.l.id === id)!.l;
  const triage = useTriageKeys({
    ids,
    on: !!keys && !loading,
    sel: picked,
    setSel: (s) => {
      setSel(s);
      if (s?.focus) setDay(false);
    },
    open: (id) => open(lead(id)),
    done: (id) => !!keys?.done(lead(id)),
    snooze: (id, how) => !!keys?.snooze(lead(id), how),
    canWait: (id) => untilReply(lead(id)),
    undo: () => keys?.undo(),
    home,
  });
  const press = (l: LeadSummary) => {
    if (!beside) return open(l);
    setSel({ id: l.id!, at: ids.indexOf(l.id!), focus: true });
    setDay(false);
  };

  const list = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = scrollRef.current;
  }, [scrollRef]);

  return (
    <div className="jgl-move" data-beside={beside ? "" : undefined}>
      <div
        ref={list}
        className="jgl-ls jgl-scroll"
        role="main"
        aria-label="Your move"
        onScroll={(e) => (scrollRef.current = e.currentTarget.scrollTop)}
        onKeyDown={(e) => {
          // A press on a row shows it beside the list; with the keys on, Enter goes to its page.
          const id = keys && beside && e.key === "Enter" && !e.repeat && e.target instanceof Element && e.target.closest<HTMLElement>("[data-key-row]")?.dataset.keyRow;
          if (!id) return;
          e.preventDefault();
          open(lead(id));
        }}
      >
        <header>
          <h1 ref={home} tabIndex={-1}>
            Your move
          </h1>
          <span className="jgl-ag">{loading ? "–" : rows.length}</span>
          <span className="jgl-grow" />
          <Pill label="Day" aria-pressed={dayOn} onClick={() => setDay(!dayOn)} />
          <Pill label="New" aria-label="New lead" onClick={add} />
        </header>
        <RefreshNote />
        {failed ? <FailedRetry what={failed} rows={0} onRetry={retry} /> : null}
        {loading ? <LoadingRows rows={5} /> : null}
        {!loading && !rows.length ? <p className="jgl-none">Nothing waiting on you.</p> : null}
        {groups.map(([name, these]) => (
          <section key={name}>
            <h2 data-late={name === "Late" ? "" : undefined}>{name}</h2>
            <List aria-label={name}>
              {these.map((r) => (
                <Row
                  key={r.l.id}
                  isSelected={beside && r.l === cur}
                  {...triage.row(r.l.id!)}
                  row={r}
                  press={() => press(r.l)}
                  menu={
                    triage.menu && triage.cur === r.l.id ? (
                      <SnoozeMenu l={r.l} pick={triage.pick} close={() => triage.setMenu(false)} />
                    ) : undefined
                  }
                />
              ))}
            </List>
          </section>
        ))}
        {keys && rows.length ? (
          <div className="jgl-hints">
            <KeyHints />
          </div>
        ) : null}
      </div>
      {beside ? (
        <div className="jgl-side">{dayOn || (!loading && !cur) ? day : cur ? pane(cur, !!sel?.focus && sel.id === cur.id) : null}</div>
      ) : null}
    </div>
  );
}
