"use client";

/* ── Today on Astryx ──────────────────────────────────────────────
 * A glance: four cards (replies owed, late, new, next up today), one quiet line (owed, visits, tasks due),
 * then Your move as one queue (mail in, follow-ups, money, shoot steps; a row opens its lead, its button is
 * the quick action), and the week Mon to Sun with Waiting on them in the rail. Read from the lead summaries,
 * /stats, /api/traffic, the invoices and tasks.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Layout, LayoutContent, LayoutPanel, HStack, VStack, Stack, StackItem, Card } from "@astryxdesign/core/Layout";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { MailDot } from "@/components/leads/mail-state";
import { Grid } from "@astryxdesign/core/Grid";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { List, ListItem } from "@astryxdesign/core/List";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Badge } from "@astryxdesign/core/Badge";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Divider } from "@astryxdesign/core/Divider";
import { About, joinParts, Age } from "@/components/leads/row";
import { LeadRow } from "@/components/leads/lead-row";
import { KeyHints, SnoozeMenu, untilReply, useTriageKeys, type PutOff, type Sel } from "@/components/leads/triage";
import { LEADS_IOS } from "@/lib/flags/leadsios";
import { SkeletonRows, WAIT } from "@/components/leads/skeletons";
import { FailedRetry } from "@/components/leads/states";
import { Meta, PageHead } from "@/components/leads/page-head";
import { ColorHero, ColorJobs, type ColorTop } from "@/components/leads/color-today";
import { AHEAD, DayToday, type Feed } from "@/components/leads/daylight";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import type { On } from "@/lib/leads/daylight";
import { instant } from "@/components/leads/desk-calendar/model";
import { RefreshButton, RefreshNote } from "@/components/leads/pull-refresh";
import { dueTasks, HIT_UP, isClosed, isLate, paperDue, shootTag, type LeadSummary, type TaskRow } from "@/lib/leads/leads";
import { dayShort } from "@/components/leads/plan";
import {
  ago,
  isSetAside,
  deskCall,
  isCall,
  needsMe,
  nextStep,
  now,
  goneQuiet,
  groupAt,
  stageLabel,
  inFilter,
  plusDays,
  needsRenewal,
  ymdPT,
  type Size,
} from "@/lib/leads/lead-desk";
import { adminCall } from "@/lib/admin/admin-call";
import { balance, shortDate, dueOf, overdue, usd } from "@/lib/leads/invoice";
import type { InvoiceRow } from "@/components/leads/invoices";
import { shootIso } from "@/lib/leads/shoot-day";
import { TZ, DAY_MS } from "@/lib/time-zone";

/* Today's helpers: times, where a move comes from, the week in the rail. */
const clock = (ms: number) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(ms);
/** Where a move comes from, as the mock tags it. */
export const source = (l: LeadSummary) =>
  needsRenewal(l) ? "Licence" : paperDue(l, now()) ? "Paperwork" : l.stage === "Invoiced" || l.stage === "Selecting" ? "Proofs" : "Leads";
export { isCall };
export const callOrShoot = (l: LeadSummary) => (isCall(l) ? "Call" : (shootTag(l.kind) ?? "Shoot"));

/** Today's one queue, as the rethink mock groups it: mail they sent, his follow-ups, money, then shoot steps. */
export type Queue = "mail" | "follow" | "money" | "steps";
export const QUEUES: [Queue, string][] = [
  ["mail", "MAIL IN"],
  ["follow", "FOLLOW-UPS"],
  ["money", "MONEY"],
  ["steps", "SHOOT STEPS"],
];
export function queueOf(l: LeadSummary): Queue {
  const step = nextStep(l);
  if (step === "Reply" || (l.unread && source(l) === "Leads")) return "mail";
  if (step === "Send invoice" || l.flags?.length) return "money";
  return source(l) === "Leads" ? "follow" : "steps";
}

export type DayEv = {
  small: string;
  text: string;
  who?: string;
  due?: boolean;
  /** A call or a shoot, and when. */ ms?: number;
  call?: boolean;
  l: LeadSummary;
};

/** Each Pacific day from `from` for `n` days, with what is on it. Moves with no date land today. */
export function daysOf(leads: LeadSummary[], from: string, n: number) {
  const today = ymdPT(now());
  const map = new Map<string, DayEv[]>();
  const put = (d: string, e: DayEv) => map.set(d, [...(map.get(d) ?? []), e]);
  for (const l of leads) {
    if (isSetAside(l)) continue;
    const who = l.name || l.email;
    if (l.when && !isClosed(l)) {
      const ms = Date.parse(l.when);
      put(ymdPT(ms), { small: `${clock(ms)} ${callOrShoot(l)}`, text: who, ms, call: isCall(l), l });
    }
    if (l.shootOn && !isClosed(l)) {
      const ms = Date.parse(shootIso(l.shootOn));
      const shoot = shootTag(l.kind) ?? "Shoot";
      put(l.shootOn.slice(0, 10), { small: l.shootOn.includes("T") ? `${clock(ms)} ${shoot}` : shoot, text: who, ms, call: false, l });
    }
    // The finals owed: on their day, or today in the accent once that day has passed.
    if (l.deliver?.due && !isClosed(l)) {
      const late = l.deliver.due < today;
      const text = l.deliver.count ? `${l.deliver.count} edits due` : "Delivery due";
      put(late ? today : l.deliver.due, { small: late ? "Delivery late" : "Delivery", text, who, l });
    }
    const step = needsMe(l) ? nextStep(l) : null;
    if (step) put(today, { small: "Due", text: step, who, due: true, l });
    else if (l.due && Date.parse(l.due) > now())
      put(ymdPT(Date.parse(l.due)), { small: "Reminder", text: l.dueText || "Your reminder", who, l });
  }
  return Array.from({ length: n }, (_, i) => plusDays(from, i)).map((d) => ({ d, today: d === today, evs: map.get(d) ?? [] }));
}

/** The last good answer of each fetch, so a return to Today shows it at once and the new answer replaces it. */
const kept: Record<string, unknown> = {};
const keep = <T,>(k: string, v: T): T => ((kept[k] = v), v);

export type Spark = { visits: number; days: { key: string; n: number }[] };

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <Text type="code" size="xsm" color="secondary" weight="medium">
      {children}
    </Text>
  );
}

/** One card of the glance: a small mono label, the figure big, a small line under. The first three open the Leads list. */
function Glance({
  label,
  name,
  big,
  sub,
  phone,
  onClick,
  dot,
  late,
  small,
  loading,
}: {
  label: string;
  /** The accessible name, "4 replies owed". */
  name: string;
  big: React.ReactNode;
  sub: React.ReactNode;
  phone: boolean;
  onClick?: () => void;
  dot?: boolean;
  late?: boolean;
  /** The next-up card sets its time smaller than a count. */
  small?: boolean;
  loading?: boolean;
}) {
  const fs = small ? (phone ? 26 : 34) : phone ? 40 : 60;
  const body = (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, height: "100%", minHeight: phone ? 112 : 150, minWidth: 0 }}>
      <HStack gap={2} vAlign="center">
        {dot ? <StatusDot variant="accent" label="" /> : null}
        <Text type="code" size="xsm" weight="medium" color="secondary" style={late ? { color: "var(--color-text-error)" } : undefined}>
          {label}
        </Text>
      </HStack>
      <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        {loading ? (
          <div style={{ height: fs, display: "flex", alignItems: "center" }} {...WAIT}>
            <Skeleton width={fs * 1.2} height={fs * 0.7} radius={1} />
          </div>
        ) : (
          <Text type="display-1" weight="bold" hasTabularNumbers style={{ fontSize: fs, lineHeight: 1, letterSpacing: "-0.04em" }}>
            {big}
          </Text>
        )}
        <Text type="supporting" size="sm" maxLines={2}>
          {sub}
        </Text>
      </div>
    </div>
  );
  const pad = phone ? 2 : 3;
  return onClick ? (
    <ClickableCard label={name} onClick={onClick} padding={pad} height="100%">
      {body}
    </ClickableCard>
  ) : (
    <Card padding={pad} height="100%">
      {body}
    </Card>
  );
}
/** "4:30 PM" as "4:30 pm", and on the hour "6 pm". */
const timeOf = (ms: number) => clock(ms).replace(/\s/g, " ").toLowerCase().replace(":00", "");
/** Rows a side list shows before "All leads". */
const SHOWN = 5;
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const Title = ({ children, count }: { children: React.ReactNode; count?: React.ReactNode }) => (
  <HStack gap={2} vAlign="center">
    <Text type="label" weight="semibold">
      {children}
    </Text>
    {count != null ? <Text type="supporting">{count}</Text> : null}
  </HStack>
);

/** What is due besides mail: overdue invoices and every lead's open tasks. A string is the line for a read that failed. */
export function useDue(today: string) {
  // Unpaid invoices past their due date, oldest due first; a line when they did not load.
  const [pastDue, setPastDue] = React.useState<InvoiceRow[] | string>((kept.pastDue as InvoiceRow[]) ?? []);
  const [dueTry, setDueTry] = React.useState(0);
  const [ready, setReady] = React.useState("pastDue" in kept);
  React.useEffect(() => {
    deskCall<{ invoices: InvoiceRow[] }>({ path: "/invoices" })
      .then((o) =>
        setPastDue(
          keep(
            "pastDue",
            o.invoices.filter((i) => overdue(i, today)).sort((a, b) => dueOf(a).localeCompare(dueOf(b))),
          ),
        ),
      )
      .catch(() => setPastDue("failed"))
      .finally(() => setReady(true));
  }, [today, dueTry]);
  // Every lead's open tasks (`?tasks`), due within a week or late; leads put aside are left out, as Your move leaves them.
  const [taskRows, setTaskRows] = React.useState<TaskRow[] | string | null>((kept.tasks as TaskRow[]) ?? null);
  const [taskTry, setTaskTry] = React.useState(0);
  React.useEffect(() => {
    deskCall<{ tasks: TaskRow[] }>({ path: "/tasks" })
      .then((o) => setTaskRows(keep("tasks", o.tasks ?? [])))
      .catch(() => setTaskRows("Tasks did not load"));
  }, [taskTry]);
  const retry = () => {
    if (typeof pastDue === "string") {
      setPastDue([]);
      setDueTry((n) => n + 1);
    }
    if (typeof taskRows === "string") {
      setTaskRows(null);
      setTaskTry((n) => n + 1);
    }
  };
  /** `ready`: both have answered, so what is late is known. */
  return { pastDue, taskRows, retry, ready: ready && taskRows !== null };
}

export function TodayDesk({
  leads,
  size,
  open,
  snoozeWeek,
  show,
  loading,
  keys,
  find,
  day,
  top,
  feed,
}: {
  leads: LeadSummary[];
  size: Size;
  open: (l: LeadSummary) => void;
  /** Snooze a lead a week (the "hit them up" row's second button). */
  snoozeWeek?: (l: LeadSummary) => void;
  show: () => void;
  /** The list has not landed: what waits on it draws as skeleton (desk motion). */
  loading?: boolean;
  /** Triage by keyboard (lib/flags/leadkeys.ts); the selection lives in the desk, so it is there after a lead is closed. */
  keys?: Pick<PutOff, "done" | "snooze" | "undo"> & { sel: Sel; setSel: (s: Sel) => void };
  /** Opens the search, for the button in the head. */
  find?: () => void;
  /** Everything here but the queue, which is Your move's own list (lib/flags/leadlook.ts). `back`: on a page of its own. */
  day?: { back?: () => void };
  /** The desk in color (lib/flags/deskcolor.ts): the people waiting in place of the four cards and the queue. */
  top?: ColorTop;
  /** Daylight (lib/flags/daylight.ts): `top` as one line of time, with what is on the calendar. */
  feed?: Feed;
}) {
  const solo = useMediaQuery("(max-width: 959px)");
  const today = ymdPT(now());
  const monday = plusDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  const week = daysOf(leads, monday, 7);
  const moves = leads.filter(needsMe).sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  const late = moves.filter((l) => isLate(l, now())).length;
  // the whole week, days already past included: the card under it lists them, and a call done on Saturday is still this week's call
  const isBooked = (e: DayEv) => e.ms !== undefined;
  const booked = week.flatMap((x) => x.evs.filter(isBooked));
  const calls = booked.filter((e) => e.call).length;
  const shoots = booked.length - calls;
  // the glance: mail they sent last, unread, and the next booking still to come today
  const owedReplies = moves.filter((l) => l.mail?.in);
  const oldest = [...owedReplies].sort((a, b) => a.mail!.at.localeCompare(b.mail!.at))[0];
  const unread = leads.filter((l) => l.unread && inFilter(l, "open")).length;
  const todayLeft = (week.find((x) => x.today)?.evs ?? [])
    .filter(isBooked)
    .map((e) => ({ e, ms: e.ms! }))
    .filter((x) => x.ms >= now())
    .sort((a, b) => a.ms - b.ms);
  const nextDay = week.find((x) => x.d > today && x.evs.some(isBooked));
  const nextDayEv = nextDay?.evs.find(isBooked);
  const headLine = [
    new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }).format(now()).replace(",", ""),
    !loading && moves.length ? `${moves.length} on you` : null,
    !loading && late ? `${late} late` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  // What is owed to him, from the same ledger the Money tab reads (/stats), not the Stripe balance.
  const [owed, setOwed] = React.useState<number | string | null>((kept.owed as number) ?? null);
  React.useEffect(() => {
    deskCall<{ ledger?: { outstanding?: number } }>({ path: "/stats" })
      .then((o) => setOwed(typeof o.ledger?.outstanding === "number" ? keep("owed", o.ledger.outstanding) : "Owed did not load"))
      .catch(() => setOwed("Owed did not load"));
  }, []);
  // Traffic is behind the /admin sign-in, like the other admin routes.
  const [traffic, setTraffic] = React.useState<Spark | string | null>((kept.traffic as Spark) ?? null);
  React.useEffect(() => {
    adminCall<Spark>("/api/traffic")
      .then((o) => setTraffic(keep("traffic", o)))
      .catch(() => setTraffic("Cloudflare did not answer"));
  }, []);
  const { pastDue, taskRows, retry } = useDue(today);
  const due = dueTasks(
    (Array.isArray(taskRows) ? taskRows : []).filter((t) => leads.some((l) => l.id === t.lead && !isSetAside(l))),
    today,
  );
  const lateBy = (d: string) => Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / DAY_MS);
  const whenDue = (d: string) =>
    d === today
      ? "Today"
      : d === plusDays(today, 1)
        ? "Tomorrow"
        : new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  const t = typeof traffic === "object" ? traffic : null;

  const queued = moves.length + (Array.isArray(pastDue) ? pastDue.length : 0) + due.length;
  const byQueue = QUEUES.map(([q]) => moves.filter((l) => queueOf(l) === q));
  // The keys walk the leads as they stand on screen; an overdue invoice or a task has no Done of its own.
  const home = React.useRef<HTMLDivElement>(null);
  const lead = (id: string) => moves.find((l) => l.id === id)!;
  const triage = useTriageKeys({
    ids: byQueue.flat().map((l) => l.id!),
    on: !!keys && !loading,
    sel: keys?.sel ?? null,
    setSel: (s) => keys?.setSel(s),
    open: (id) => open(lead(id)),
    done: (id) => !!keys?.done(lead(id)),
    snooze: (id, how) => !!keys?.snooze(lead(id), how),
    canWait: (id) => untilReply(lead(id)),
    undo: () => keys?.undo(),
    home,
  });
  const menuOf = (l: LeadSummary) =>
    triage.menu && triage.cur === l.id ? <SnoozeMenu l={l} pick={triage.pick} close={() => triage.setMenu(false)} /> : null;
  const row = (l: LeadSummary) =>
    LEADS_IOS ? (
      <LeadRow
        key={l.id}
        {...triage.row(l.id!)}
        {...(triage.menu ? { endContent: menuOf(l) } : {})}
        l={l}
        open={open}
        note={
          nextStep(l) === HIT_UP
            ? `Day ${Math.floor((now() - Date.parse(l.quiet?.from ?? l.stageAt)) / DAY_MS)}, no answer · hit them up yourself (text, call or DM)`
            : undefined
        }
      />
    ) : (
      <ListItem
        key={l.id}
        {...triage.row(l.id!)}
        align="first-line"
        // The whole row opens the lead; the button at its end is a nested control and keeps its own press.
        onClick={() => open(l)}
        startContent={<StatusDot variant={l.unread ? "accent" : "neutral"} label={l.unread ? "New" : "Read"} />}
        label={
          <HStack gap={2} vAlign="center">
            {/* min-width 0 all the way down, so a long name or address clamps to two lines instead of pushing the row wider */}
            <StackItem size="fill" style={{ minWidth: 0 }}>
              <HStack gap={2} vAlign="center" style={{ minWidth: 0 }}>
                <Text type="large" weight="semibold" maxLines={2}>
                  {l.name || l.email}
                </Text>
                <MailDot email={l.email} />
              </HStack>
            </StackItem>
            {/* one line: "they wrote · 30 min" used to wrap to three beside a long name */}
            <span data-row-age style={{ flexShrink: 0, whiteSpace: "nowrap" }}>
              <Age l={l} />
            </span>
          </HStack>
        }
        description={
          <VStack gap={1}>
            <About>{joinParts([l.kind ? shootTag(l.kind) : null, stageLabel(l)])}</About>
            {/* their words when the mail is theirs: the line the button answers */}
            {nextStep(l) === HIT_UP ? (
              <Text type="body" color="secondary">
                Day {Math.floor((now() - Date.parse(l.quiet?.from ?? l.stageAt)) / DAY_MS)}, no answer · hit them up yourself (text, call or
                DM)
              </Text>
            ) : null}
            {l.mail?.in && l.snippet ? (
              <Text type="body" color="secondary" maxLines={1}>
                {l.snippet}
              </Text>
            ) : null}
          </VStack>
        }
        endContent={
          // a long step ("New from email: reply or trash", a reminder's words) clips with an ellipsis at 8rem;
          // the hit-them-up pair stacks inside that width instead of widening the row
          <div style={{ display: "flex", minWidth: 0, maxWidth: "8rem" }}>
            {menuOf(l)}
            {nextStep(l) === HIT_UP ? (
              <Stack direction={size === "phone" ? "vertical" : "horizontal"} gap={size === "phone" ? 1 : 2} vAlign="center">
                <Button label="Open" size="sm" variant="secondary" onClick={() => open(l)} />
                {snoozeWeek ? <Button label="Snooze a week" size="sm" variant="ghost" onClick={() => snoozeWeek(l)} /> : null}
              </Stack>
            ) : (
              <Button
                label={nextStep(l) ?? "Open"}
                size="sm"
                style={{ minWidth: 0 }}
                variant={queueOf(l) === "mail" ? "primary" : "secondary"}
                onClick={() => open(l)}
              />
            )}
          </div>
        }
      />
    );

  const billRow = (i: InvoiceRow) => {
    const l = leads.find((x) => x.id === i.lead);
    return (
      <ListItem
        key={i.no}
        label={`${i.name}, invoice ${i.no}`}
        description={`${usd(balance(i))} was due ${shortDate(dueOf(i), true)}${i.sentAt ? "" : " · not sent"}`}
        endContent={
          <HStack gap={2} vAlign="center">
            <Badge label="Overdue" variant="error" />
            {l ? <Button label="Open" size="sm" onClick={() => open(l)} /> : null}
          </HStack>
        }
      />
    );
  };
  const taskRow = (x: (typeof due)[number]) => {
    const l = leads.find((y) => y.id === x.lead);
    return (
      <ListItem
        key={`${x.lead}-${x.id}`}
        label={x.text}
        description={`${x.name} · ${x.due! <= plusDays(today, 6) ? whenDue(x.due!) : dayShort(x.due!)}`}
        endContent={
          <HStack gap={2} vAlign="center">
            {x.late ? (
              <Badge
                label={lateBy(x.due!) === 1 ? "1 day late" : `${lateBy(x.due!)} days late`}
                variant="warning"
              />
            ) : null}
            {l ? <Button label="Open" size="sm" onClick={() => open(l)} /> : null}
          </HStack>
        }
      />
    );
  };

  /* The week as one card: seven day cells, then what is booked or set as a reminder. The steps that are
   * due (`e.due`) are the Your move list itself, so they are not repeated here. */
  const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  const agenda = week.flatMap(({ d, today: isToday, evs }) => evs.filter((e) => !e.due).map((e) => ({ d, isToday, e })));
  const rail = (
    <VStack gap={2}>
      <Title count={loading ? undefined : `${many(shoots, "shoot")}, ${many(calls, "call")}`}>This week</Title>
      <Card padding={0}>
        <VStack gap={0}>
          <Grid columns={7} gap={0}>
            {week.map(({ d, today: isToday, evs }) => {
              const on = evs.filter((e) => !e.due).length;
              return (
                <VStack key={d} gap={1} hAlign="center" padding={2}>
                  <Text type="code" size="xsm" weight="medium" color={isToday ? "accent" : "secondary"}>
                    {isToday ? "TODAY" : dayName(d).toUpperCase()}
                  </Text>
                  <Text type="large" weight="bold" hasTabularNumbers color={isToday ? "accent" : d < today ? "disabled" : "primary"}>
                    {+d.slice(8)}
                  </Text>
                  {on ? (
                    <StatusDot variant="accent" label={`${on} on ${dayName(d)}`} />
                  ) : (
                    <Text type="code" size="xsm" color="disabled">
                      ·
                    </Text>
                  )}
                </VStack>
              );
            })}
          </Grid>
          <Divider />
          {loading ? (
            <SkeletonRows n={1} kind="agenda" />
          ) : agenda.length ? (
            <List hasDividers>
              {agenda.map(({ d, isToday, e }, i) => (
                <ListItem
                  key={i}
                  onClick={() => open(e.l)}
                  label={`${e.text}${e.who && e.who !== e.text ? `, ${e.who}` : ""}`}
                  description={`${isToday ? "Today" : `${dayName(d)} ${+d.slice(8)}`} · ${e.small}`}
                />
              ))}
            </List>
          ) : (
            <VStack padding={3}>
              <Text type="supporting" color="secondary">
                Nothing booked this week.
              </Text>
            </VStack>
          )}
        </VStack>
      </Card>
    </VStack>
  );

  // Waiting on them: the Leads list's own "waiting" group, newest first.
  // Gone quiet: his mail was the last word three days or more ago, longest first. Same row as Waiting on them, the days of silence at its end.
  // A lead already in Your move (its hit-them-up step, say) is not shown twice, and Waiting on them leaves out what is here.
  const quiet = goneQuiet(leads, now()).filter((l) => !needsMe(l));
  const quietIds = new Set(quiet.map((l) => l.id));
  const waiting = leads
    .filter((l) => !l.trashedAt && groupAt(now())(l) === "waiting" && !quietIds.has(l.id))
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  const waitingList = waiting.length ? (
    <VStack gap={1}>
      <Title count={waiting.length}>Waiting on them</Title>
      <List hasDividers>
        {waiting.slice(0, SHOWN).map((l) => (
          <LeadRow key={l.id} l={l} open={open} waiting />
        ))}
      </List>
      {waiting.length > SHOWN ? <Button label="All leads" variant="ghost" onClick={() => show()} /> : null}
    </VStack>
  ) : null;
  const side = (
    <VStack gap={6}>
      {rail}
      {waitingList}
    </VStack>
  );

  const nextUp = (
    <Glance
      label="Next up today"
      name="Next up today"
      small
      phone={size === "phone"}
      loading={loading}
      big={todayLeft[0] ? timeOf(todayLeft[0].ms) : "Nothing booked"}
      sub={
        todayLeft[0] ? (
          <>
            {todayLeft[0].e.text} · {callOrShoot(todayLeft[0].e.l)}
            {todayLeft[1] ? (
              <>
                <br />
                then a {callOrShoot(todayLeft[1].e.l).toLowerCase()} at {timeOf(todayLeft[1].ms)}
              </>
            ) : null}
          </>
        ) : nextDayEv ? (
          `${dayName(nextDay!.d)}: ${nextDayEv.text} · ${callOrShoot(nextDayEv.l)}`
        ) : (
          "Nothing else this week"
        )
      }
    />
  );
  const figures = (
    <Text type="code" size="sm" color="secondary">
      {[
        typeof owed === "number" ? `Owed ${usd(owed).replace(/\.00$/, "")}` : typeof owed === "string" ? owed : "Asking the desk",
        t ? `Visits, 7 d ${t.visits.toLocaleString("en-US")}` : typeof traffic === "string" ? traffic : "Asking Cloudflare",
        due.length ? `Tasks due ${due.length}` : null,
      ]
        .filter(Boolean)
        .join(" · ")}
    </Text>
  );
  const owedLists = (
    <>
      {typeof pastDue === "string" ? <FailedRetry what="overdue invoices" rows={0} onRetry={retry} /> : null}
      {Array.isArray(pastDue) && pastDue.length ? (
        <VStack gap={1}>
          <Title count={pastDue.length}>Overdue invoices</Title>
          <List hasDividers>{pastDue.map(billRow)}</List>
        </VStack>
      ) : null}
      {due.length ? (
        <VStack gap={1}>
          <Title count={due.length}>Tasks due</Title>
          <List hasDividers>{due.map(taskRow)}</List>
        </VStack>
      ) : null}
    </>
  );
  const quietList = quiet.length ? (
    <VStack gap={1}>
      <Title count={quiet.length}>Gone quiet</Title>
      <List hasDividers>
        {quiet.slice(0, SHOWN).map((l) => (
          <LeadRow
            key={l.id}
            l={l}
            open={open}
            right={
              <Text type="code" size="xsm" color="secondary" hasTabularNumbers>
                {ago(l.mail!.at)}
              </Text>
            }
          />
        ))}
      </List>
      {quiet.length > SHOWN ? <Button label="All leads" variant="ghost" onClick={() => show()} /> : null}
    </VStack>
  ) : null;

  if (top) {
    const owes = { bills: Array.isArray(pastDue) ? pastDue : [], tasks: due };
    if (feed) {
      const rows = (xs: LeadSummary[], wait?: boolean) => (
        <List hasDividers>
          {xs.map((l) => (
            <LeadRow key={l.id} l={l} open={open} waiting={wait} />
          ))}
        </List>
      );
      // The calendar has the bookings; a delivery, a reminder or a task has only its day, so it goes last in it.
      const dues: On[] = [
        ...daysOf(leads, today, AHEAD).flatMap(({ d, evs }) =>
          evs.filter((e) => e.ms === undefined && !e.due).map((e, i) => ({
            key: `${d} ${e.l.id} ${i}`,
            day: d,
            ms: instant(d, 1439),
            chip: { top: e.small.startsWith("Delivery") ? "Delivery" : "Reminder", ...(e.small.endsWith("late") ? { sub: "late" } : {}) },
            title: e.who ?? e.text,
            text: e.text,
            lead: e.l.id,
            late: e.small.endsWith("late"),
          })),
        ),
        ...due.filter((t) => t.due! > today).map((t) => ({ key: `task ${t.lead} ${t.id}`, day: t.due!, ms: instant(t.due!, 1439), chip: { top: "Due" }, title: t.name, text: t.text, lead: t.lead })),
      ];
      return (
        <Layout
          height="fill"
          content={
            <LayoutContent role="main" label="Today" padding={0}>
              <DayToday
                {...top}
                feed={feed}
                phone={size === "phone"}
                solo={solo || size === "phone"}
                leads={leads}
                due={owes}
                dues={dues}
                open={open}
                loading={loading}
                folds={[
                  ["Overdue invoices", owes.bills.length, <List key="b" hasDividers>{owes.bills.map(billRow)}</List>],
                  ["Tasks due", due.length, <List key="t" hasDividers>{due.map(taskRow)}</List>],
                  ["Waiting on them", waiting.length, rows(waiting, true)],
                  ["Gone quiet", quiet.length, rows(quiet)],
                ]}
                foot={
                  <>
                    {typeof pastDue === "string" ? <FailedRetry what="overdue invoices" rows={0} onRetry={retry} /> : null}
                    {typeof taskRows === "string" ? <FailedRetry what="tasks" rows={0} onRetry={retry} /> : null}
                    {figures}
                  </>
                }
              />
            </LayoutContent>
          }
        />
      );
    }
    return (
      <Layout
        height="fill"
        content={
          <LayoutContent role="main" label="Today" padding={4}>
            <div className="jgc-day">
              <ColorHero {...top} phone={size === "phone"} leads={leads} due={owes} open={open} loading={loading} />
              <div className="jgc-two">
                <div>
                  {loading ? null : (
                    <>
                      <ColorJobs leads={leads} due={owes} open={open} all={() => show()} />
                      {owedLists}
                      {waitingList}
                      {quietList}
                    </>
                  )}
                </div>
                <div>
                  {nextUp}
                  {rail}
                  {figures}
                </div>
              </div>
            </div>
          </LayoutContent>
        }
      />
    );
  }

  return (
    <Layout
      height="fill"
      defaultHasDividers
      header={
        <PageHead
          title={day ? "Day" : "Today"}
          meta={
            <>
              <Meta>{headLine}</Meta>
              <RefreshNote />
            </>
          }
          actions={
            day?.back ? (
              <>
                <Button label="Your move" variant="ghost" size="sm" onClick={day.back} />
                <RefreshButton />
              </>
            ) : find ? (
              <>
                <Button label="Search" variant="secondary" size={size === "phone" ? "lg" : "sm"} onClick={find} />
                <RefreshButton />
              </>
            ) : (
              <RefreshButton />
            )
          }
        />
      }
      content={
        <LayoutContent role={day && !day.back ? undefined : "main"} label={day ? "Day" : "Today"} padding={4}>
          <VStack gap={6}>
            {/* Three equal cards and a wider fourth; on a phone three across and the fourth under them. Astryx's Grid
                only does equal tracks, so this one row is a plain CSS grid. */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: size === "phone" ? "repeat(3, minmax(0, 1fr))" : "repeat(3, minmax(0, 1fr)) minmax(0, 1.35fr)",
                gap: size === "phone" ? 8 : 12,
              }}
            >
              <Glance
                label="Replies owed"
                name={`${owedReplies.length} ${owedReplies.length === 1 ? "reply" : "replies"} owed`}
                phone={size === "phone"}
                loading={loading}
                onClick={() => show()}
                big={owedReplies.length}
                sub={oldest ? `oldest ${ago(oldest.mail!.at)}, ${(oldest.name || oldest.email).split(/\s+/)[0]}` : "all answered"}
              />
              <Glance
                label="Late"
                late
                name={`${late} late`}
                phone={size === "phone"}
                loading={loading}
                onClick={() => show()}
                big={late}
                sub="past the reply time"
              />
              <Glance
                label="New"
                dot
                name={`${unread} new`}
                phone={size === "phone"}
                loading={loading}
                onClick={() => show()}
                big={unread}
                sub="unread since last visit"
              />
              <div style={{ gridColumn: size === "phone" ? "1 / -1" : undefined, minWidth: 0 }}>
                {nextUp}
              </div>
            </div>
            {figures}
            {size === "phone" && !day ? rail : null}
            {/* Loading: Your move's header and grey rows, nothing under them. The real sections then mount as new
                elements, so however many rows land, nothing that was on screen moves (a layout shift counts only
                elements that were there before). */}
            {loading ? (
              <VStack key="wait" gap={1}>
                <HStack vAlign="center">
                  <StackItem size="fill">
                    <Title>Your move</Title>
                  </StackItem>
                  <Button label="All leads" variant="ghost" onClick={() => show()} />
                </HStack>
                <SkeletonRows n={2} />
              </VStack>
            ) : (
              <React.Fragment key="ready">
                {day ? (
                  <>
                    {owedLists}
                    {side}
                  </>
                ) : (
                // One queue: everything waiting on him, grouped, each row with one button.
                <VStack gap={3}>
                  <HStack vAlign="center">
                    <StackItem size="fill">
                      {keys ? (
                        <div ref={home} tabIndex={-1} data-key-home="">
                          <Heading level={2}>Your move: {queued}</Heading>
                        </div>
                      ) : (
                        <Heading level={2}>Your move: {queued}</Heading>
                      )}
                    </StackItem>
                    <Button label="All leads" variant="ghost" onClick={() => show()} />
                  </HStack>
                  {keys ? <KeyHints /> : null}
                  {typeof pastDue === "string" ? (
                    <FailedRetry
                      what="overdue invoices"
                      rows={0}
                      onRetry={retry}
                    />
                  ) : null}
                  {queued ? (
                    QUEUES.map(([q, name], i) => {
                      const ls = byQueue[i];
                      const bills = q === "money" && Array.isArray(pastDue) ? pastDue : [];
                      const jobs = q === "steps" ? due : [];
                      if (!ls.length && !bills.length && !jobs.length) return null;
                      return (
                        <VStack key={q} gap={1}>
                          <Eyebrow>{name}</Eyebrow>
                          <List hasDividers>
                            {ls.map(row)}
                            {bills.map(billRow)}
                            {jobs.map(taskRow)}
                          </List>
                        </VStack>
                      );
                    })
                  ) : (
                    <Text type="supporting" color="secondary">
                      Nothing waiting on you.
                    </Text>
                  )}
                </VStack>
                )}
                {quietList}
              </React.Fragment>
            )}
          </VStack>
        </LayoutContent>
      }
      end={
        size === "phone" || day ? undefined : (
          <LayoutPanel width={size === "wide" ? 340 : 320} hasDivider label="This week">
            {side}
          </LayoutPanel>
        )
      }
    />
  );
}
