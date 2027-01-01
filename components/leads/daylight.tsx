"use client";

/* ── Daylight (lib/flags/daylight.ts) ─────────────────────────────
 * The desk in flat grey, where the only color is the hour's sky and red for late. DAYLIGHT_CSS sits on top of the desk in color's and
 * sets its tokens, so a page not yet redrawn takes the look too. Here also: the menu with its month, and Today as one line of time.
 * The order on the line is lib/leads/daylight.ts; who waits and what a press does is the same `useQueue` as the other Today.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import type { Month } from "@/components/leads/calendar";
import { Hints, Tick, TODAY_CSS } from "@/components/leads/clear";
import { Count, useQueue, type HeroProps } from "@/components/leads/color-today";
import { CalendarGlyph, FindGlyph, HomeGlyph, InboxGlyph, MoneyGlyph, MoreGlyph, PlusGlyph, sectionOf, type View } from "@/components/leads/desk-nav";
import { dateNo, fullDay, instant, itemsOf, monthOf, monthYear, tm, WHOLE, type Item } from "@/components/leads/desk-calendar/model";
import { firstOf, nameOf, startOf, type Told } from "@/components/leads/person";
import { RefreshButton, RefreshNote } from "@/components/leads/pull-refresh";
import { splitMarks } from "@/components/leads/reply";
import { LoadingRows } from "@/components/leads/states";
import { useSwipeOff } from "@/components/leads/swipe-off";
import { SnoozeMenu } from "@/components/leads/triage";
import type { Waiting } from "@/components/leads/waiting";
import { adminCall } from "@/lib/admin/admin-call";
import { clockLabel } from "@/lib/booking/clock";
import { COLD_DAYS, fitOf } from "@/lib/leads/clear-order";
import { byTime, skyBand, skyAt, timeline, type Chip, type Line, type On } from "@/lib/leads/daylight";
import { dayLabel, dollarsLabel, isCall, now, plusDays, shootDay, stageWord, ymdPT } from "@/lib/leads/lead-desk";
import { isClosed, listStage, type LeadSummary } from "@/lib/leads/leads";
import { STAGE_GROUPS, stageGroup } from "@/lib/leads/stage-color";
import { proofApi, proofImg, type ProofRow } from "@/lib/proofs/proof-desk";
import { pacific } from "@/lib/booking/sky";
import { canonicalEmail } from "@/lib/seal";

/** The days Today looks ahead. */
export const AHEAD = 14;

/* ── what is on, read once for the menu and Today ───────────────── */

export type Feed = { month: Month | null; failed: boolean; again: () => void };
/** hello@'s calendar over this month and the days ahead. `key`: read again when it changes. */
export function useFeed(on: boolean, key: unknown): Feed {
  const [month, setMonth] = React.useState<Month | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [tick, setTick] = React.useState(0);
  const today = ymdPT(now());
  const days = monthOf(today);
  const from = days[0];
  const to = [days.at(-1)!, plusDays(today, AHEAD)].sort()[1];
  React.useEffect(() => {
    if (!on) return;
    let live = true;
    adminCall<Month>(`/api/calendar?from=${from}&to=${to}`).then(
      (m) => live && (setMonth(m), setFailed(false)),
      () => live && setFailed(true),
    );
    return () => void (live = false);
  }, [on, from, to, key, tick]);
  return { month, failed, again: () => setTick((n) => n + 1) };
}

/** Whose dates still count: not one that is closed or put away. */
const held = (l: LeadSummary) => !l.archivedAt && !isClosed(l);

/** The last galleries read, so a return to Today asks nothing. */
let kept: Map<string, string> | null = null;
/** One photo from each gallery, by its client's address. Read only when someone already shot is on screen. */
export function useShots(want: boolean) {
  const [shots, setShots] = React.useState(kept);
  React.useEffect(() => {
    if (!want || kept) return;
    let live = true;
    proofApi<{ proofs?: ProofRow[] }>({ path: "/list" }).then(
      (o) => {
        kept = new Map();
        for (const p of o.proofs ?? []) {
          const f = p.deliveredAt && p.finals?.length ? p.finals[0] : p.frames?.[0];
          const who = p.email && canonicalEmail(p.email);
          if (f && who && !kept.has(who)) kept.set(who, proofImg(p.token, f.id, !!p.deliveredAt && !!p.finals?.length));
        }
        if (live) setShots(kept);
      },
      // No photo is all that is lost.
      () => {},
    );
    return () => void (live = false);
  }, [want]);
  return shots;
}
export const wasShot = (l: LeadSummary) => ["Shot", "Delivered"].includes(stageGroup(listStage(l)) ?? "");
/** A photo that does not load leaves no hole. */
export const Shot = ({ src }: { src?: string }) => {
  const [bad, setBad] = React.useState(false);
  // eslint-disable-next-line @next/next/no-img-element -- behind the admin sign-in, already small
  return src && !bad ? <img src={src} alt="" loading="lazy" onError={() => setBad(true)} /> : null;
};

/* ── the menu ───────────────────────────────────────────────────── */

const PAGES: [View, string, typeof HomeGlyph][] = [
  ["today", "Today", HomeGlyph],
  ["leads", "Leads", InboxGlyph],
  ["calendar", "Calendar", CalendarGlyph],
  ["money", "Money", MoneyGlyph],
  ["more", "More", MoreGlyph],
];
export function DayNav({ view, go, needs, feed, leads, toDay }: { view: View; go: (v: View) => void; needs: number | null; feed: Feed; leads: LeadSummary[]; /** Opens the calendar on a day. */ toDay: (day: string) => void }) {
  const today = ymdPT(now());
  const section = sectionOf(view)?.[0] ?? view;
  const lit = PAGES.some(([v]) => v === section) ? section : "more";
  // One bar a day: the first thing with a client in it, else his own time.
  const on = React.useMemo(() => {
    const out = new Map<string, Item>();
    for (const i of itemsOf(feed.month, leads.filter(held))) {
      if (i.kind === "other") continue;
      const has = out.get(i.day);
      if (!has || (has.kind === "block" && i.kind !== "block")) out.set(i.day, i);
    }
    return out;
  }, [feed.month, leads]);
  return (
    <div className="jgd-side">
      <b className="jgd-nm">Desk</b>
      <section aria-label={monthYear(today)}>
        <h2>{monthYear(today).split(" ")[0]}</h2>
        <div className="jgd-mon">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <i key={i} aria-hidden>
              {d}
            </i>
          ))}
          {monthOf(today).map((d) => {
            const i = on.get(d);
            const what = i && { shoot: "shoot", call: "call", block: "your time", other: "" }[i.kind];
            return (
              <button
                key={d}
                type="button"
                data-out={d.slice(0, 7) === today.slice(0, 7) ? undefined : ""}
                aria-current={d === today ? "date" : undefined}
                aria-label={`${fullDay(d)}${what ? `, ${what}` : ""}`}
                onClick={() => toDay(d)}
              >
                {dateNo(d)}
                {i ? <u style={i.allDay ? undefined : { background: `rgb(${skyAt(instant(i.day, i.s)).join(" ")})` }} /> : null}
              </button>
            );
          })}
        </div>
      </section>
      <nav aria-label="Desk">
        {PAGES.map(([v, label, glyph]) => (
          <button key={v} type="button" aria-current={v === lit ? "page" : undefined} onClick={() => go(v)}>
            <Icon icon={glyph} />
            {label}
            {v === "leads" && needs ? <span aria-label={`${needs} on you`}>{needs}</span> : null}
          </button>
        ))}
      </nav>
    </div>
  );
}

/* ── Today ──────────────────────────────────────────────────────── */

const clock = (ms: number) => clockLabel(Math.floor(pacific(ms).hour * 60 + 1e-6)).replace(":00", "");
const long = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const WORD = { shoot: "Shoot", call: "Call" } as const;

/** `plain`: only the day, with no hour under it. */
export function Band({ chip, plain }: { chip: Chip; plain?: boolean }) {
  return (
    <span className="jgd-band" style={chip.ms === undefined ? undefined : skyBand(chip.ms)}>
      <b>{chip.top ?? clock(chip.ms!)}</b>
      {chip.sub ? <small>{chip.sub}</small> : chip.top && chip.ms !== undefined && !plain ? <small>{clock(chip.ms)}</small> : null}
    </span>
  );
}

function Who({ line, on, gone, swipes, pick, off, shot }: { line: Line & { kind: "who" }; on: boolean; gone: boolean; swipes: boolean; pick: (byKey: boolean) => void; off: (how: "later" | "done") => boolean; shot?: string }) {
  const { l, late, reason } = line.r;
  const box = useSwipeOff<HTMLButtonElement>(swipes, (side) => off(side > 0 ? "later" : "done"), 0, gone);
  return (
    <li className="jgd-li" data-gone={gone ? "" : undefined} inert={gone}>
      <div data-key-row={gone ? undefined : l.id}>
        <button ref={box} type="button" className="jgd-row" aria-pressed={on} onClick={(e) => pick(e.detail === 0)}>
          <Band chip={line.chip} />
          <span className="jgd-rt">
            <b>{nameOf(l)}</b>
            <span data-late={late ? "" : undefined}>{reason.replace(/^Reply: /, "")}</span>
          </span>
          <Shot src={shot} />
          <Tick />
        </button>
      </div>
    </li>
  );
}

function Ahead({ line, open }: { line: Line & { kind: "on" }; open?: () => void }) {
  const body = (
    <>
      <Band chip={line.chip} />
      <span className="jgd-rt">
        <b>{line.title}</b>
        <span data-late={line.late ? "" : undefined}>{line.text}</span>
      </span>
    </>
  );
  return (
    <li className="jgd-li">
      {open ? (
        <button type="button" className="jgd-row" onClick={open}>
          {body}
        </button>
      ) : (
        <div className="jgd-row">{body}</div>
      )}
    </li>
  );
}

const Fold = ({ title, note, n, open, toggle, children }: { title: string; note?: string; n: number; open?: boolean; toggle?: (open: boolean) => void; children: React.ReactNode }) => {
  const [own, setOwn] = React.useState(false);
  const shown = open ?? own;
  return (
    <section aria-label={title}>
      <button type="button" className="jgt-gh" aria-expanded={shown} onClick={() => (toggle ?? setOwn)(!shown)}>
        <b>{title}</b>
        {note ? <small>{note}</small> : null}
        <Count key={n} n={n} />
        <svg aria-hidden viewBox="0 0 24 24">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {shown ? children : null}
    </section>
  );
};

export const up = (s: string) => s[0].toUpperCase() + s.slice(1);
/** A second press that lands on the next person, whose buttons came up under the pointer, is not meant for them. */
const SETTLE_MS = 500;

/** A reply being written to one person: the words, and the guard on every press that acts on them. */
export function useReply(t: Told, w: Waiting, answered?: boolean) {
  const came = React.useRef(Infinity);
  const { setWrite } = w;
  const writes = t.act.writes && !answered;
  React.useLayoutEffect(() => () => setWrite(null), [setWrite]);
  // Send coming back for the same person (undone, or it failed) starts the wait again.
  React.useLayoutEffect(() => {
    came.current = performance.now();
  }, [writes]);
  const meant = (go: () => void) => () => void (performance.now() - came.current > SETTLE_MS && go());
  return { writes, meant, text: startOf(t, w.texts) };
}
export function ReplyField({ t, w, r: { text } }: { t: Told; w: Waiting; r: ReturnType<typeof useReply> }) {
  const { l } = t.row;
  const id = l.id!;
  const box = React.useId();
  const { setWrite } = w;
  const check = t.draft ? [...new Set(splitMarks(t.draft).filter((x) => x.mark).map((x) => x.text))] : [];
  return (
    <section>
      <h3>
        <label htmlFor={box}>Your reply to {firstOf(l)}</label>
      </h3>
      <textarea
        id={box}
        data-reply=""
        value={text}
        rows={Math.max(5, text.split("\n").reduce((n, x) => n + 1 + Math.floor(x.length / 46), 1))}
        placeholder={t.loading ? "Writing a draft" : t.failed ? "The draft did not load. Write it here." : `Write to ${firstOf(l)}`}
        onFocus={() => setWrite(id)}
        // Nothing typed: a refresh may take them off the list again.
        onBlur={() => !w.texts[id]?.trim() && setWrite(null)}
        onChange={(e) => w.type(id, e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && !e.nativeEvent.isComposing && e.currentTarget.blur()}
      />
      <p>Subject: {t.subject}</p>
      {check.length ? <p>Check before it goes: {check.join(", ")}</p> : null}
      {t.failed ? <Button label="Load the draft again" size="sm" variant="secondary" onClick={() => w.again(t.mail!.id)} /> : null}
    </section>
  );
}

/** The picked person: what they asked, the reply, and the facts. Drawn fresh for each one (`key`). */
export function Record({ t, w, send, later, done, open, shot, menu, answered }: { t: Told; w: Waiting; send: (text: string) => void; /** Not there for someone who waits on nothing of his. */ later?: () => void; done?: () => void; open: () => void; shot?: string; menu?: React.ReactNode; /** His reply left or is leaving: nothing more goes from here. */ answered?: boolean }) {
  const { l, late } = t.row;
  const r = useReply(t, w, answered);
  const { writes, meant, text } = r;
  const fit = fitOf(l);
  const day = shootDay(l) ?? (isCall(l) ? l.when : undefined);
  const step = STAGE_GROUPS.findIndex(([g]) => g === stageGroup(listStage(l)));
  const facts = [
    ["Shoot", fit ? [fit.name, l.quote || fit.price === null ? null : dollarsLabel(fit.price), fit.photos].filter(Boolean).join(", ") : l.kind && up(l.kind)],
    ["Date", day ? `${dayLabel(day)}${isCall(l) ? ", call" : ""}` : "No date yet"],
    ["Money", l.quote ? `${dollarsLabel(l.quote)}, ${l.paid ? "deposit paid" : "nothing paid yet"}` : l.paid ? "Deposit paid" : null],
  ].filter((x) => x[1]);
  return (
    <aside className="jgd-rec" aria-label={nameOf(l)}>
      <header>
        <h2>{nameOf(l)}</h2>
        <p data-late={late ? "" : undefined}>{[l.kind && up(l.kind), stageWord(l).toLowerCase(), late && !t.bills.length ? "late" : null].filter(Boolean).join(", ")}</p>
        <span className="jgd-meter" role="img" aria-label={`Step ${step + 1} of ${STAGE_GROUPS.length}`}>
          {STAGE_GROUPS.map(([g], i) => (
            <i key={g} data-at={i === step ? "" : i < step ? "did" : undefined} />
          ))}
        </span>
      </header>
      <Shot src={shot} />
      <section>
        <h3>{t.heading}</h3>
        <blockquote tabIndex={0}>{t.said}</blockquote>
      </section>
      {writes ? (
        <ReplyField t={t} w={w} r={r} />
      ) : (
        <p>{answered ? `You answered ${firstOf(l)}. To write again, open their page.` : t.none}</p>
      )}
      <div className="jgd-act">
        {writes ? (
          <Button label={`Send to ${firstOf(l)}`} variant="primary" isDisabled={!text.trim()} onClick={meant(() => send(text.trim()))} />
        ) : (
          <Button label={answered ? "Open" : t.act.label} variant="primary" onClick={meant(open)} />
        )}
        {later ? (
          <span className="jgt-later">
            {menu}
            <Button label="Tomorrow" variant="secondary" onClick={meant(later)} />
          </span>
        ) : null}
        {done ? <Button label="Done" variant="secondary" onClick={meant(done)} /> : null}
        {writes ? <Button label="Open" variant="ghost" onClick={open} /> : null}
      </div>
      <dl>
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}

const PAPER_DONE = ["Signed", "Not needed"];
/** A calendar item as a row: a client's booking says where its papers stand, his own time when it ends. */
function onOf(i: Item): On {
  const l = i.lead;
  const ms = instant(i.day, i.s);
  const whole = i.allDay;
  const base = { key: `${i.id} ${i.day}`, day: i.day, ms, chip: whole ? { top: "All day" } : { ms }, title: i.title, lead: l?.id };
  if (i.kind === "block" || i.kind === "other") return { ...base, text: whole ? i.sub || "Your time" : i.e >= WHOLE ? "Until midnight" : `Until ${tm(i.e)}` };
  const paper = l && i.kind === "shoot" && !PAPER_DONE.includes(l.contract ?? "") ? (l.contract ? "Contract not signed" : "No contract yet") : null;
  return { ...base, text: [[WORD[i.kind], (l?.kind ?? i.sub).toLowerCase()].filter(Boolean).join(", "), paper].filter(Boolean).join(". ") };
}

export type DayProps = HeroProps & {
  feed: Feed;
  /** Deliveries, reminders and tasks by day, which the calendar does not hold. */
  dues: On[];
  /** Lists that wait on nobody today, folded under the line: title, count, rows. */
  folds: [string, number, React.ReactNode][];
  /** What did not load, and the money and visits line. */
  foot: React.ReactNode;
  /** Too narrow for the person beside the line: a row opens their card. */
  solo: boolean;
};

export function DayToday({ feed, dues, folds, foot, solo, ...props }: DayProps) {
  const { leads, open, loading, w, setSel, add, find } = props;
  const [, tick] = React.useState(0);
  React.useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60e3);
    return () => clearInterval(t);
  }, []);
  const at = now();
  const today = ymdPT(at);
  const { list, drawn, cur, told, home, keys, start, run, left, done, snooze, setCold, showCold, isCold, view } = useQueue({
    ...props,
    phone: solo,
    arrange: (rows) => byTime(rows, at),
    reply: solo ? undefined : (t) => (t.act.writes ? document.querySelector<HTMLElement>("[data-reply]")?.focus() : open(t.row.l)),
  });
  const last = plusDays(today, AHEAD - 1);
  const on = [...itemsOf(feed.month, leads.filter(held)).filter((i) => i.day >= today && i.day <= last).map(onOf), ...dues];
  const t = timeline(drawn, on, at);
  // With many above them the one it opens on is off the screen: the line opens where they are.
  React.useEffect(() => {
    if (!loading && !solo) document.querySelector(".jgd-row[aria-pressed=true]")?.scrollIntoView?.({ block: "nearest" });
  }, [loading, solo]);
  const people = [...t.before, ...t.past];
  const shots = useShots(!loading && drawn.some((r) => wasShot(r.l)));
  const shotOf = (l: LeadSummary) => (wasShot(l) ? shots?.get(canonicalEmail(l.email)) : undefined);
  const wrote = t.past.filter((x) => x.kind === "who" && x.chip.ms !== undefined && list.includes(x.r)).length;

  const who = (x: Line & { kind: "who" }) => {
    const { l } = x.r;
    return (
      <Who
        key={l.id}
        line={x}
        on={!solo && l.id === cur?.l.id}
        gone={!list.includes(x.r)}
        swipes={solo}
        shot={shotOf(l)}
        pick={(byKey) => {
          const again = l.id === cur?.l.id;
          setSel({ id: l.id!, at: list.indexOf(x.r) });
          if (solo) w.setOpen(true);
          else if (again && byKey) start(true);
        }}
        off={(how) => (how === "done" ? done(l.id!) : snooze(l.id!, 1))}
      />
    );
  };
  const row = (x: Line) => {
    if (x.kind === "who") return who(x);
    const l = x.lead ? leads.find((y) => y.id === x.lead) : undefined;
    return <Ahead key={x.key} line={x} open={l && (() => open(l))} />;
  };
  const part = (title: string, lines: Line[], end?: React.ReactNode) =>
    lines.length || end ? (
      <section key={title} aria-label={title}>
        <h2>{title}</h2>
        {lines.length ? <ul>{lines.map(row)}</ul> : null}
        {end}
      </section>
    ) : null;

  return (
    <div className="jgd" data-solo={solo || (!loading && !w.open && !told) ? "" : undefined}>
      <style>{TODAY_CSS}</style>
      <div className="jgd-mid">
        <header>
          <h1 ref={home} tabIndex={-1}>
            <time dateTime={today}>{props.phone ? fullDay(today) : long(today)}</time>
          </h1>
          {!loading && list.length ? <Button label="Clear them one by one" variant="primary" size={props.phone ? "lg" : "md"} onClick={run} /> : null}
          <div className="jgd-tools">
            <IconButton label="Search" tooltip="Search" variant="secondary" icon={<Icon icon={FindGlyph} />} onClick={find} />
            <IconButton label="New lead" tooltip="New lead" variant="secondary" icon={<Icon icon={PlusGlyph} />} onClick={add} />
            <RefreshButton />
          </div>
          <RefreshNote />
        </header>
        {loading ? (
          <LoadingRows rows={5} />
        ) : (
          <>
            {part("Before today", t.before)}
            {part(
              "Today",
              t.past,
              <p className="jgd-now">
                <b>{clock(at)}</b>
                <span>
                  {wrote
                    ? `${wrote} wrote today and ${wrote === 1 ? "waits" : "wait"} for you`
                    : list.length
                      ? "Nobody new has written today"
                      : `You have answered everyone${w.tally ? `: ${w.tally}` : ""}`}
                </span>
              </p>,
            )}
            {t.later.length ? (
              <section aria-label="Later today">
                <ul>{t.later.map(row)}</ul>
              </section>
            ) : null}
            {t.ahead.map((d) => part(d.day === plusDays(today, 1) ? "Tomorrow" : long(d.day), d.lines))}
            {feed.failed ? (
              <div className="jgd-off">
                <p>The calendar did not load, so your own time and calls may be missing here.</p>
                <Button label="Try again" size="sm" variant="secondary" onClick={feed.again} />
              </div>
            ) : null}
            <div className="jgd-folds">
              {t.cold.length ? (
                <Fold
                  title="Going cold"
                  note={`Nothing from you in ${COLD_DAYS} days`}
                  n={t.cold.length}
                  open={showCold}
                  toggle={(o) => {
                    // Folding them away with one picked goes back to someone on the line.
                    const first = people.find((x): x is Line & { kind: "who" } => x.kind === "who");
                    if (!o && isCold(cur) && first) setSel({ id: first.r.l.id!, at: 0 });
                    setCold(o);
                  }}
                >
                  <ul>{t.cold.map(row)}</ul>
                </Fold>
              ) : null}
              {folds.map(([title, n, body]) =>
                n ? (
                  <Fold key={title} title={title} n={n}>
                    {body}
                  </Fold>
                ) : null,
              )}
            </div>
            <footer>
              {foot}
              {solo || !list.length ? null : (
                <Hints
                  of={[
                    ["j", "k", "Move"],
                    ["enter", "Write"],
                    ["e", "Done"],
                    ["h", "Snooze"],
                    ["z", "Undo"],
                  ]}
                />
              )}
            </footer>
          </>
        )}
      </div>
      {solo || loading ? null : told && !w.open ? (
        <Record
          key={told.row.l.id}
          t={told}
          w={w}
          shot={shotOf(told.row.l)}
          open={() => open(told.row.l)}
          later={() => snooze(told.row.l.id!, 1)}
          done={() => done(told.row.l.id!)}
          send={(text) => (left(told.row), w.send(told.row.l, told.subject, text, told.mail))}
          menu={keys.menu ? <SnoozeMenu l={told.row.l} pick={keys.pick} close={() => keys.setMenu(false)} /> : null}
        />
      ) : loading || w.open ? (
        <div className="jgd-rec" />
      ) : null}
      {view}
    </div>
  );
}

/* ── the skin ───────────────────────────────────────────────────── */

const D = "[data-astryx-desk][data-color][data-daylight]";
/** Lifts a rule over the desk in color's own `!important` ones. */
const X = "[data-daylight][data-daylight]";
const F = "var(--font-family-body)";
export const DAYLIGHT_CSS = `
${D}{--ground:#141414;--face:#1f1f1e;--soft:#a2a19d;--red:#ff8370;--sc:0;--gc:0;--raise:#272726;--chip:#2a2a29;--on-chip:#d2d1cd;--accent-c:#ecebe8;--leads-bar:#1c1c1b;--color-on-accent:#141414;--color-background-card:#1c1c1b;--color-background-surface:#1c1c1b;--color-text-primary:#ecebe8}
${D}[data-color=light]{--ground:#ececea;--face:#fbfbfa;--soft:#5b5a56;--red:#a11a0c;--raise:#dededb;--chip:#d6d6d3;--on-chip:#33322f;--accent-c:#1b1b1a;--leads-bar:#f7f7f6;--color-on-accent:#fff;--color-background-card:#f7f7f6;--color-background-surface:#f7f7f6;--color-text-primary:#1b1b1a}
${D}::before,${D} [data-layer]::before,${D} .jgt-one::before{display:none}
${D} [data-layer],${D} .jgt-one{background:var(--ground)}
${D} :is(.jgc-face,.jgt-card,.jgo-step){background:var(--face)}
${D} .jgo:not([data-late]){--s:oklch(.8 0 0)!important}
${D} .dkc{--bg:var(--ground)!important}
${D} .jgc-tag::before,${D} .jgc-cols h2::before{display:none}${D} .jgc-tag[data-late]{color:var(--red)}
${D}${X} :is(h1,h2,h3):not([data-plain] *){font-weight:600!important}
${D}${X}${X} :is(.jgd-mid section>h2,.jgd-rec h3,.jgt-sec h3,.jgdl h3){font-weight:400!important;letter-spacing:0!important}
${D} .astryx-button:not([data-plain] *):focus-visible{outline-color:var(--color-accent)!important}
${D} .jgt-dr mark{background:none;text-decoration:underline;text-underline-offset:4px}
${D}${X} .astryx-badge:is([data-variant=blue],[data-variant=info],[data-variant=green],[data-variant=success],[data-variant=cyan],[data-variant=purple],[data-variant=pink],[data-variant=orange],[data-variant=yellow],[data-variant=warning]){background:var(--chip);color:var(--color-text-primary)}
${D} .astryx-badge[data-variant=teal]{background:var(--color-text-primary);color:var(--ground)}
${D} .astryx-button:not([data-plain] *){border-radius:99px}

.jgd-side{display:flex;flex-direction:column;gap:26px;height:100%;padding:26px 18px 22px 24px;overflow-y:auto;scrollbar-width:none;font:400 16px/1.45 ${F};font-variant-numeric:tabular-nums}
.jgd-nm{font-size:20px;font-weight:600}.jgd-side h2{margin:0 0 8px;font:600 16px/1.45 ${F}}
.jgd-side button{border:0;background:none;color:inherit;font:inherit;cursor:pointer}.jgd-side button:focus-visible,.jgd-row:focus-visible{outline:2px solid var(--color-accent);outline-offset:-2px}
.jgd-mon{display:grid;grid-template-columns:repeat(7,1fr);text-align:center;font-size:14px}.jgd-mon i{height:26px;font-style:normal;color:var(--soft)}
.jgd-mon button{position:relative;height:38px;padding:0 0 6px;border-radius:8px}.jgd-mon [data-out]{color:var(--soft)}.jgd-mon button:hover{background:var(--raise)}.jgd-mon [aria-current]{font-weight:600;color:var(--ground);background:var(--color-text-primary)!important}
.jgd-mon [aria-current]:focus-visible{outline-offset:2px}
.jgd-mon u{position:absolute;left:50%;bottom:4px;width:16px;height:4px;margin-left:-8px;border-radius:2px;background:var(--soft);outline:1px solid light-dark(rgb(0 0 0/.25),rgb(255 255 255/.25))}
.jgd-side nav{display:grid;margin-top:auto}.jgd-side nav button{display:flex;align-items:center;gap:12px;min-height:46px;padding:0 12px;border-radius:10px;color:var(--soft);text-align:start}.jgd-side nav button:hover{color:var(--color-text-primary)}.jgd-side nav [aria-current]{background:var(--raise);color:var(--color-text-primary);font-weight:500}.jgd-side nav span{margin-left:auto}

.jgd{display:grid;grid-template-columns:minmax(0,1fr) clamp(360px,37%,440px);min-height:100%;font:400 16px/1.45 ${F};font-variant-numeric:tabular-nums;color:var(--color-text-primary)}.jgd[data-solo]{display:block}.jgd[data-solo]>.jgd-rec{display:none}
.jgd :is(h1,h2,h3,p,ul,dl,dd,blockquote){margin:0;padding:0;max-width:none;letter-spacing:0}.jgd ul{list-style:none}
.jgd-mid{min-width:0;padding:0 26px 40px}
.jgd-mid>header{position:sticky;top:0;z-index:2;display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:22px 0 18px;background:var(--ground)}.jgd-mid h1{flex:1;min-width:0;font:600 24px/1.25 ${F};letter-spacing:-.02em;outline:0}.jgd-tools{display:flex;align-items:center;gap:6px}.jgd-mid>header button{min-height:44px;min-width:44px}
.jgd-mid section:not(:where(.jgc-cols *))>h2{padding:20px 0 8px;font:400 15px/1.45 ${F}!important;color:var(--soft)}.jgd-mid>header+section>h2{padding-top:0}
.jgd-li{display:grid;grid-template-rows:1fr}.jgd-li>div{position:relative;min-width:0;min-height:0}.jgd-li[data-gone]>div{overflow:hidden}
.jgd-row{scroll-margin-block:110px 64px;display:flex;align-items:stretch;gap:18px;width:100%;min-height:70px;padding:0;border:0;border-radius:0 14px 14px 0;background:none;color:inherit;font:inherit;text-align:start}button.jgd-row{cursor:pointer}button.jgd-row:hover{background:linear-gradient(90deg,transparent 54px,color-mix(in srgb,var(--raise) 55%,transparent) 54px)}button.jgd-row[aria-pressed=true]{background:linear-gradient(90deg,transparent 54px,var(--raise) 54px)}
.jgd-band{flex:none;display:flex;flex-direction:column;justify-content:center;width:108px;padding:0 12px;line-height:1.25;background:var(--chip);color:var(--on-chip)}.jgd-band b{font-weight:600}.jgd-band small{font-size:14px;color:inherit}
.jgd-li:first-child .jgd-band{border-radius:12px 12px 0 0}.jgd-li:last-child .jgd-band{border-radius:0 0 12px 12px}.jgd-li:only-child .jgd-band{border-radius:12px}
.jgd-rt{flex:1;min-width:0;display:grid;align-content:center;padding-block:8px}.jgd-rt>*{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.jgd-rt b{font-size:18px;font-weight:600}.jgd-rt span{color:var(--soft)}.jgd [data-late]{color:var(--red)}
.jgd-row>img{align-self:center;width:104px;height:54px;margin-right:10px;border-radius:8px;object-fit:cover}
.jgd-row .jgt-tick{display:none}[data-gone] .jgd-row .jgt-tick{display:block;align-self:center;margin-right:18px}
.jgd-now{display:flex;align-items:center;gap:18px;min-height:44px}.jgd-now b{flex:none;width:108px;padding-left:12px;font-weight:600}.jgd-now:after{content:"";flex:1;min-width:16px;height:2px;background:currentColor}
.jgd-lists{display:flex;gap:2px 18px;margin:-8px 0 4px;overflow-x:auto;scrollbar-width:none}.jgd-lists button{flex:none;min-height:44px;padding:0;border:0;background:none;color:var(--soft);font:inherit;font-size:15px;cursor:pointer}.jgd-lists button:hover{color:var(--color-text-primary)}.jgd-lists button:focus-visible{outline:2px solid var(--color-accent);outline-offset:-2px}.jgd-lists span{margin-left:6px;color:var(--color-text-primary)}
.jgd-shows{margin-bottom:12px!important;font-size:14px;color:var(--soft)}.jgd-shows+section>h2{padding-top:0}.jgd-filter{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:20px}
.jgd-off{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin-top:20px;color:var(--soft)}
.jgd-folds{margin-top:28px}.jgd-folds .jgt-gh{min-height:48px;padding:6px 12px;font-size:16px}.jgd-folds .jgt-gh small{font-size:14px}.jgd-folds .jgt-gh:not(:has(small))>*{grid-row:1}
.jgd-mid>footer{display:grid;gap:12px;margin-top:20px;padding-left:12px}
.jgd-rec{position:sticky;top:0;align-self:start;display:flex;flex-direction:column;gap:22px;height:calc(100dvh - env(safe-area-inset-top));padding:28px 28px 40px;overflow-y:auto;scrollbar-width:thin;scrollbar-color:var(--chip) transparent;background:var(--color-background-card)}.jgd-rec>*{flex:none}
.jgd-rec header{display:grid;gap:4px;justify-items:start}.jgd-rec header p{color:var(--soft)}.jgd-rec header [data-late]{color:var(--red)}.jgd-rec h2{font:600 28px/1.2 ${F};letter-spacing:-.02em;overflow-wrap:anywhere}.jgd-rec h3{margin-bottom:4px;font:400 14px/1.45 ${F}!important;color:var(--soft)}
.jgd-meter{display:inline-flex;gap:3px;margin-top:4px}.jgd-meter i{width:14px;height:4px;border-radius:2px;background:currentColor;opacity:.22}.jgd-meter [data-at=did]{opacity:.6}.jgd-meter [data-at=""]{opacity:1}
.jgd-rec>img{width:100%;height:190px;border-radius:12px;object-fit:cover}
.jgd-rec blockquote{max-height:36vh;overflow-y:auto;scrollbar-width:thin;scrollbar-color:var(--chip) transparent;font-size:19px;line-height:1.45;white-space:pre-line;overflow-wrap:anywhere}
.jgd-rec textarea{display:block;width:calc(100% + 24px);margin:0 -12px;padding:10px 12px;border:0;border-radius:12px;background:none;color:inherit;font:400 16px/1.5 ${F};resize:none;field-sizing:content;min-height:120px;caret-color:var(--color-accent)}.jgd-rec textarea:hover{background:var(--ground)}.jgd-rec textarea:focus{background:var(--ground);outline:2px solid var(--color-accent);outline-offset:0}.jgd-rec textarea::placeholder{color:var(--soft);opacity:1}
.jgd-rec section>p{margin-top:8px;font-size:14px;color:var(--soft)}.jgd-rec section>button{margin-top:10px}
.jgd-act{display:flex;flex-wrap:wrap;gap:8px}.jgd-act button{min-height:44px}
.jgd-rec dl{display:grid;gap:8px}.jgd-rec dl div{display:grid;grid-template-columns:84px 1fr}.jgd-rec dt{color:var(--soft)}
.jgd.jgdl .jgd-row{user-select:text;-webkit-user-select:text;-webkit-touch-callout:default;touch-action:auto}.jgdl .jgd-rt>*{overflow:visible;white-space:pre-wrap;overflow-wrap:anywhere}.jgdl h3{font:400 15px/1.45 ${F}!important;color:var(--soft)}.jgdl .jgd-rt p{font-size:17px;line-height:1.45}.jgdl .jgd-rt{padding-block:14px}.jgdl [data-small]{min-height:52px}.jgdl [data-small] .jgd-rt{padding-block:10px}.jgdl [data-small] .jgd-rt p{font-size:16px;color:var(--soft)}
.jgdl .jgd-rt p>span{display:block;color:inherit}.jgd-rec.jgo section :is(h2,h3):not(.jgdl-h *){font:600 16px/1.45 ${F}!important;color:var(--color-text-primary);letter-spacing:0!important}.jgdl-n{flex:1;min-width:0}.jgdl :is(h1,.jgd-now):focus{outline:none}.jgdl-n h1{overflow-wrap:anywhere}.jgdl-n p{font-size:15px;color:var(--soft)}
.jgdl-t{min-height:44px;padding:0;border:0;background:none;color:var(--soft);font:inherit;font-size:15px;text-align:start;cursor:pointer}.jgdl-t:hover{color:var(--color-text-primary)}.jgdl-t:focus-visible,.jgdl-ph:focus-visible{outline:2px solid var(--color-accent);outline-offset:2px}.jgdl-t small{margin-left:6px;font-size:14px}
.jgdl-ph{display:grid;grid-template-columns:repeat(4,1fr);width:100%;height:100px;margin-top:10px;padding:0;border:0;border-radius:10px;overflow:hidden!important;background:none;cursor:pointer}.jgdl-ph img{width:100%;height:100px;object-fit:cover}
.jgdl-do{display:grid;gap:14px;margin:6px 0 8px 126px}.jgdl-card{display:grid;gap:14px;padding:18px 20px;border-radius:16px;background:var(--raise)}.jgdl-card>p{color:var(--soft)}.jgdl-card>p:empty{display:none}.jgdl-card .jgd-act [data-variant=secondary]{background:var(--ground)}
.jgdl .jgo-step{border-radius:16px;background:var(--raise)!important}.jgdl-more{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.jgdl-more>:is(.jgo-act,.jga-row,.astryx-stack){display:contents}.jgdl-more>* :is(.jga-ask,.astryx-button),.jgdl-more>.jgo-act>button{min-height:44px;height:auto;padding:0 16px;border:0;border-radius:99px;font:500 15px/1.2 ${F}}.jgdl-more :is(.jga-ask,.jgo-act>button){background:var(--raise)}.jgdl-more>.jga{flex:1 0 100%}.jgdl-full{margin-bottom:18px}
.jgd-rec.jgo{margin:0;max-width:none;color:var(--color-text-primary);font-size:15px}.jgd-rec.jgo>section{display:grid;gap:8px;min-width:0}
.jgdl-h{display:flex;align-items:center;justify-content:space-between;gap:10px}.jgd-rec.jgo .jgdl-h h2{font:600 16px/1.45 ${F};letter-spacing:0!important}.jgdl-h button{min-height:32px;padding:0 8px;margin-right:-8px;border:0;border-radius:8px;background:none;color:var(--soft);font:inherit;cursor:pointer}.jgdl-h button:hover{color:var(--color-text-primary)}
.jgd-rec .jgo-dl{gap:0}.jgd-rec .jgo-dl>div{display:flex;border:0;padding:4px 0;justify-content:flex-start}.jgd-rec .jgo-dl dt{flex:0 0 104px}.jgd-rec .jgo-dl dd{text-align:start}
.jgd-rec .jgo-bal b{font-size:22px}.jgd .jgo-dl [data-tone=good]{color:inherit}.jgd .jgo-meter [data-in]{background:var(--color-text-primary)}
.jgdl-road li{display:flex;align-items:center;gap:12px;min-height:36px;font-size:16px;color:var(--soft)}.jgdl-road svg{flex:none;width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}.jgdl-road b{font-weight:400}.jgdl-road span{margin-left:auto;font-size:14px}.jgdl-road [data-state=at]{color:var(--color-text-primary)}.jgdl-road [data-state=at] b{font-weight:600}.jgdl-road [data-state=at] svg{stroke-width:5}.jgdl-road [data-state=next] svg{opacity:.5}
.jgdl .jgd-rec textarea{width:100%;margin:0;padding:10px 12px}.jgdl textarea[data-reply]{display:block;width:calc(100% + 24px);margin:0 -12px;padding:10px 12px;border:0;border-radius:12px;background:none;color:inherit;font:400 16px/1.5 ${F};resize:none;field-sizing:content;min-height:120px;caret-color:var(--color-accent)}.jgdl textarea[data-reply]:hover,.jgdl textarea[data-reply]:focus{background:var(--ground)}.jgdl textarea[data-reply]:focus{outline:2px solid var(--color-accent);outline-offset:0}.jgdl textarea[data-reply]::placeholder{color:var(--soft);opacity:1}
@media (max-width:1099px){.jgdl{display:block}.jgdl>.jgd-rec{position:static;height:auto;overflow:visible;margin:0 26px 40px;border-radius:16px}}
@media (max-width:760px){.jgdl-do{margin-left:0}.jgdl>.jgd-rec{margin:0 16px 24px;padding:20px 18px}.jgdl-ph,.jgdl-ph img{height:64px}.jgdl .jgd-mid>header>*{order:0!important}.jgdl .jgd-rt>*{display:block}.jgdl-h button{min-height:44px}}
.jgp{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;font:400 16px/1.45 ${F}}.jgp-t{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:baseline;gap:0 12px}.jgp h1{margin:0;font:600 24px/1.25 ${F};letter-spacing:-.02em}.jgp-m,.jgp-m *{font:400 15px/1.45 ${F}!important;letter-spacing:0!important;color:var(--soft)!important}.jgp-a{display:flex;flex-wrap:wrap;align-items:center;gap:6px}.jgp-a>button,.jgp-a>a{min-height:44px;min-width:44px}.jgp-r{flex-basis:100%;min-width:0;display:grid;gap:4px}
${D}:has(.jgp) .astryx-layout-header{padding:10px 10px 0;border:0;background:var(--ground)}
@media (min-width:761px){${D}:has(.jgp) .astryx-layout-content:not(.dkc-body):not(.astryx-layout-content *){padding-inline:26px}}
${D} .astryx-layout-content:not([data-plain] *){scrollbar-width:thin;scrollbar-color:var(--chip) transparent}
${D} :is(.jgp-r,.dkc-tabs) :is(.astryx-tab-list,.astryx-tab-strip){border:0!important;box-shadow:none!important}${D} .jgp-r .astryx-tab-list .astryx-divider,${D} .jgp-r .astryx-tab-indicator{display:none}
${D} .jgp-r .astryx-tab{min-height:44px;padding:0;margin-right:18px;color:var(--soft);font:400 15px/1.45 ${F}}${D} .jgp-r .astryx-tab:is(:hover,[aria-selected=true],[aria-current]){color:var(--color-text-primary);background:none}${D} .jgp-r .astryx-tab:is([aria-selected=true],[aria-current]){font-weight:600}
${D} .dkc{--shut:var(--ground);--open:light-dark(#f1f1ef,#181817);--fill:var(--raise);--hl:transparent;--mut:var(--soft)}
.dkc-tabs{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 16px}.dkc-kinds{display:flex;align-items:center;gap:4px}.dkc-cw[data-bare]{grid-template-columns:minmax(0,1fr)}
${D} .dkc :is(.dkc-gh button span,.dkc-gh small,.dkc-strip span,.dkc-hrs span){font-family:${F};font-size:14px}${D} .dkc-gh>*{padding:8px 11px}${D} .dkc-gh button span{color:var(--soft);font-weight:400}
${D} .dkc-gridw{scrollbar-color:var(--chip) transparent}${D} .dkc-cw:not(.dkc-av) .dkc-gridw{--g:84px;--h:52px;padding:0 22px 20px 26px}${D} .dkc-av .dkc-gridw{padding-left:26px}${D} .dkc-gh{border:0;padding-bottom:6px}
.dkc-hrs>i{position:absolute;left:0;top:0;bottom:0;width:10px;border-radius:5px}${D} .dkc-cw:not(.dkc-av) .dkc-hrs span{padding:0 0 0 22px;text-align:start}
${D} .dkc-dc{background:var(--shut);border:0;border-radius:12px}${D} .dkc-dc[data-on]{background:light-dark(#e3e3e0,#1e1e1d)}${D} .dkc-dc[data-on] .dkc-op{background:light-dark(#efefec,#292928);opacity:1}${D} .dkc-op{border-radius:10px;left:3px;right:5px}
.dkc-sun{position:absolute;z-index:1;left:var(--g);right:0;border-top:2px dotted;pointer-events:none}
${D} .dkc-k-call{border-radius:99px!important}${D} .dkc-k-call .dkc-in{padding-inline:14px}${D} .dkc-k-shoot[data-past]{background:light-dark(#8f8e8a,#9a9995);color:#111}${D} .dkc-k-call[data-past]{color:var(--soft);box-shadow:inset 0 0 0 2px var(--soft)}
${D} .dkc-nl::before{display:none}${D} .dkc-nl::after{content:"Now";position:absolute;right:0;bottom:4px;font:600 13px/1.3 ${F}}
${D} .dkc-side{margin:0 20px 20px 0;padding:20px;border:0;border-radius:16px;background:var(--color-background-card)}${D} .dkc-strip{padding:0 16px 10px;border:0}${D} .dkc-strip i{width:16px;height:4px;border-radius:2px}
${D} :is(.astryx-table-row,.astryx-table-header-cell,.astryx-table-cell,.astryx-list-item){border-color:transparent}${D} .astryx-divider:not([data-plain] *){opacity:0}
${D} .jgp-r .astryx-segmented-control{display:flex;height:auto;padding:0;background:none;border:0;box-shadow:none}${D} .jgp-r .astryx-segmented-control-item{flex:none;min-height:44px;height:auto;padding:0;margin-right:18px;background:none;box-shadow:none;color:var(--soft);font:400 15px/1.45 ${F}}${D} .jgp-r .astryx-segmented-control-item:is(:hover,[aria-checked=true],[aria-selected=true],[aria-pressed=true]){color:var(--color-text-primary);background:none}${D} .jgp-r .astryx-segmented-control-item:is([aria-checked=true],[aria-selected=true],[aria-pressed=true]){font-weight:600}
${D} mark:not(.jgk-paper *,.jgt-dr *){background:var(--chip)!important;color:inherit!important}${D} .dkc-av{grid-template-columns:minmax(0,1fr) 420px}
${D} .dkc-av[data-rows]{display:block;overflow:auto;padding:0 16px 24px}${D} .dkc-av[data-rows]>.dkc-gridw{display:none}${D} .dkc-av[data-rows] .dkc-side{margin:0;padding:8px 0 0;background:none;overflow:visible;gap:32px}
${D} .dkc-av[data-rows] .dkc-hd:not(.dkc-date){display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px 12px;min-height:60px;padding:4px 0 6px}${D} .dkc-av[data-rows] .dkc-hd:not(.dkc-date)>.dkc-s{justify-self:end;font-size:15px}${D} .dkc-av[data-rows] .dkc-times{display:flex;gap:6px}
${D} .dkc-av[data-rows] .dkc-times :is(.astryx-selector,:has(>button)){border-color:transparent!important;border-radius:99px;background:var(--raise)!important;box-shadow:none}${D} .dkc-av[data-rows] .dkc-times button{min-height:42px;background:none}${D} .dkc-av[data-rows] .dkc-hd:has(.dkc-times) label{color:var(--color-text-primary)}${D} .dkc-av[data-rows] .dkc-side>section{gap:2px}
.dkc-bar{grid-column:1/-1;height:8px;border-radius:4px;background:var(--raise)}.dkc-bar i{display:block;height:100%}.dkc-scale{display:flex;justify-content:space-between;margin-top:8px;font-size:14px;color:var(--soft)}
${D} .dkc :is(h2,h3){font-family:${F}}
@media (max-width:760px){${D}:has(.jgp) .astryx-layout-header{padding:0}${D} .dkc-cw:not(.dkc-av) .dkc-gridw{--g:76px;padding-inline:16px}${D} .dkc-av .dkc-gridw{padding-left:0}${D} .dkc-av .dkc-hrs span{font-size:12px}.jgp-r .jg-tabscroll{margin-inline:-16px;padding-inline:16px}}
@media (pointer:coarse){.jgd-folds .astryx-button{min-height:44px}}
@media (max-width:760px){
.jgd-mid{padding:0 16px 24px}.jgd-mid>header{position:static;padding:10px 0 14px}.jgd-mid>header>:nth-child(1){order:0}.jgd-tools{order:1}.jgd:not(.jgdl) .jgd-mid>header>button{order:2;flex-basis:100%}
.jgd-row{gap:14px;min-height:68px;touch-action:pan-y;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}.jgd-band,.jgd-now b{width:92px}.jgd-band{padding:0 10px}.jgd-now{gap:14px;font-size:15px}.jgd-now b{padding-left:10px}
.jgd-rt>*{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;white-space:normal;line-height:1.35}.jgd-row>img{width:64px;margin-right:4px}}
.jgd-li>div:has([data-side=later])::before,.jgd-li>div:has([data-side=done])::before{content:"Tomorrow";position:absolute;inset:0;display:flex;align-items:center;padding:0 16px;border-radius:12px;background:var(--chip);font-weight:500}.jgd-li>div:has([data-side=done])::before{content:"Done";justify-content:flex-end}.jgd-li>div:has([data-go])::before{background:var(--color-text-primary);color:var(--ground)}.jgd-row:is([data-side=later],[data-side=done]){position:relative;background:var(--ground)!important}
@media (prefers-reduced-motion:no-preference){.jgd-row{transition:background-color .16s}.jgd-li[data-gone]{animation:jgt-shut .26s cubic-bezier(.22,1,.36,1) .13s forwards}.jgd-rec>*{animation:jgt-in .14s ease-out}}
@media (prefers-reduced-motion:reduce){.jgd-li[data-gone]{display:none}}
`;
