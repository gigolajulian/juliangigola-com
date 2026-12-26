"use client";

/* ── Calendar on Astryx ───────────────────────────────────────────
 * One Calendar page, two tabs.
 * Bookings: the week from the picked day, his leads' calls and sessions
 * beside the rest of hello@ and the calendars it reads (as LeadUpcoming).
 * Availability: pick a day or a run of days, block them or some hours,
 * unblock, see what is open and the Portraits starts left, and manage the
 * calendars it reads (as LeadCalendar). Both talk to /api/calendar.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Layout, LayoutContent, LayoutPanel, HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { PageHead } from "@/components/leads/page-head";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TimeInput } from "@astryxdesign/core/TimeInput";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { List, ListItem } from "@astryxdesign/core/List";
import { Calendar, type DateRange, type ISODateString } from "@astryxdesign/core/Calendar";
import { Token } from "@astryxdesign/core/Token";
import { Divider } from "@astryxdesign/core/Divider";
import { EVENTS, windowOn, type Hours } from "@/lib/booking/rules";
import { TZ, DAY_MS } from "@/lib/time-zone";
import { startsFor, instantIn } from "@/lib/booking/slots";
import type { LeadSummary } from "@/lib/leads/leads";
import { shootIso } from "@/lib/leads/shoot-day";
import { stageLabel, type Size } from "@/lib/leads/lead-desk";
import { iosPhone, LeadRow } from "@/components/leads/lead-row";
import { adminCall } from "@/lib/admin/admin-call";
import { errorText } from "@/lib/utils";
import { EmptyLine, FailedRetry, LoadingRows } from "@/components/leads/states";
import { DeskCalendar } from "@/components/leads/desk-calendar/page";
import { deskCalOn } from "@/lib/flags/deskcal";

/* The calendar's data and day maths. */
export type Ev = {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  block: boolean;
  booking: boolean;
  free: boolean;
};
export type Busy = { label: string; start: string; end: string };
export type Extra = { label: string; src: string; ics: boolean; failed: boolean };
export type Month = { events: Ev[]; busy: Busy[]; extras: Extra[] };

/** The days `[start, end)` touches, in Pacific. */
export function daysOf(start: string, end: string) {
  const out: string[] = [];
  const last = dayOf(Date.parse(end) - 1);
  for (let d = dayOf(Date.parse(start)); d <= last; d = plus(d, 1)) out.push(d);
  return out;
}

/** The open stretches of `day` within Julian's saved hours, minus what is busy. */
export function openSpans(day: string, busy: { start: number; end: number }[], now: number, hours: Hours) {
  const h = windowOn(hours, day, weekday(day));
  if (!h) return [];
  let spans = [[instantIn(...ymd(day), h[0]), instantIn(...ymd(day), h[1])]];
  for (const b of busy)
    spans = spans.flatMap(([a, z]) =>
      b.end <= a || b.start >= z
        ? [[a, z]]
        : [
            [a, b.start],
            [b.end, z],
          ].filter(([x, y]) => y > x),
    );
  return spans.filter(([a, z]) => z > Math.max(a, now));
}

/** A request to /api/calendar: `path` is the query ("?from=...&to=..."), "" for a POST. */
export const calendarCall = <T = Record<string, unknown>,>({ path = "", ...init }: RequestInit & { path?: string } = {}) =>
  adminCall<T>(`/api/calendar${path}`, init);

const dayOf = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(ms);
const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const ymd = (day: string) => day.split("-").map(Number) as [number, number, number];
const time = (ms: number) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(ms).replace(":00", "");
const range = (a: number, b: number) => `${time(a)} to ${time(b)}`;
const spoken = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const iso = (d: string) => d as ISODateString;

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <Text type="code" size="xsm" color="secondary" weight="medium">
      {children}
    </Text>
  );
}

/** What /api/calendar has between two days, refetched on `tick`. */
function useRange(from: string, to: string, tick: number) {
  const [data, setData] = React.useState<Month | null>(null);
  const [error, setError] = React.useState(false);
  const [again, setAgain] = React.useState(0);
  React.useEffect(() => {
    let live = true;
    calendarCall<Month>({ path: `?from=${from}&to=${to}` }).then(
      (o) => live && (setData(o), setError(false)),
      () => live && setError(true),
    );
    return () => void (live = false);
  }, [from, to, tick, again]);
  const byDay = React.useMemo(() => {
    const m = new Map<string, { events: Ev[]; busy: Busy[] }>();
    const at = (d: string) => m.get(d) ?? (m.set(d, { events: [], busy: [] }), m.get(d)!);
    for (const e of data?.events ?? []) for (const d of daysOf(e.start, e.end)) at(d).events.push(e);
    for (const b of data?.busy ?? []) for (const d of daysOf(b.start, b.end)) at(d).busy.push(b);
    return m;
  }, [data]);
  return { data, error, byDay, retry: () => (setError(false), setAgain((n) => n + 1)) };
}

/** The Calendar page: the new one, or the one below on `?deskcal=0`. */
export function CalendarDesk({ toShoot, ...props }: React.ComponentProps<typeof ClassicCalendar> & { toShoot?: () => void }) {
  return deskCalOn() ? <DeskCalendar {...props} toShoot={toShoot} Reads={Calendars} /> : <ClassicCalendar {...props} />;
}

function ClassicCalendar({
  leads,
  size,
  open,
  tab,
  setTab,
  failed,
}: {
  leads: LeadSummary[];
  size: Size;
  open: (l: LeadSummary) => void;
  tab: "bookings" | "availability";
  setTab: (t: "bookings" | "availability") => void;
  /** Set when the leads did not load: said over the week, which still has the calendar's own events. */
  failed?: React.ReactNode;
}) {
  const [now] = React.useState(() => Date.now());
  const today = dayOf(now);
  return (
    <Layout
      height="fill"
      defaultHasDividers
      header={
        <PageHead
          title="Calendar"
          meta={tab === "bookings" ? "Calls and sessions · Pacific" : "What the booking page offers"}
          tabs={
            <TabList value={tab} onChange={(v) => setTab(v as typeof tab)} hasDivider layout="hug">
              <Tab value="bookings" label="Bookings" />
              <Tab value="availability" label="Availability" />
            </TabList>
          }
        />
      }
      content={
        tab === "bookings" ? (
          <Bookings leads={leads} size={size} open={open} today={today} failed={failed} />
        ) : (
          <Availability size={size} today={today} now={now} />
        )
      }
    />
  );
}

/* ── Bookings: the week from the picked day ─────────────────────── */

type Item = {
  at: number;
  end: number;
  lead?: LeadSummary;
  /** A shoot date set by hand; `timed` when it has an hour. */ hand?: { timed: boolean };
  ev?: Ev;
  busy?: Busy;
};

function Bookings({
  leads,
  size,
  open,
  today,
  failed,
}: {
  leads: LeadSummary[];
  size: Size;
  open: (l: LeadSummary) => void;
  today: string;
  failed?: React.ReactNode;
}) {
  const [pick, setPick] = React.useState(today);
  const to = plus(pick, 6);
  const { error, data, byDay, retry } = useRange(pick, to, 0);
  const week = Array.from({ length: 7 }, (_, i) => plus(pick, i));
  // A booking's own calendar event is the lead's: shown once, as the lead.
  const items = (d: string): Item[] => {
    const mine = leads
      .filter((l) => l.when && dayOf(Date.parse(l.when)) === d)
      .map((l) => ({ at: Date.parse(l.when!), end: Date.parse(l.when!), lead: l }));
    const taken = new Set(mine.map((i) => Math.round(i.at / 6e4)));
    // A date set by hand has no calendar event of its own, so it hides none.
    const byHand = leads
      .filter((l) => l.shootOn?.startsWith(d))
      .map((l) => ({
        at: Date.parse(shootIso(l.shootOn!)),
        end: Date.parse(shootIso(l.shootOn!)),
        lead: l,
        hand: { timed: l.shootOn!.includes("T") },
      }));
    const on = byDay.get(d);
    const evs = (on?.events ?? [])
      .filter((e) => !taken.has(Math.round(Date.parse(e.start) / 6e4)))
      .map((e) => ({ at: Date.parse(e.start), end: Date.parse(e.end), ev: e }));
    const busy = (on?.busy ?? []).map((b) => ({ at: Date.parse(b.start), end: Date.parse(b.end), busy: b }));
    return ([...mine, ...byHand, ...evs, ...busy] as Item[]).sort((a, b) => Number(!a.ev?.allDay) - Number(!b.ev?.allDay) || a.at - b.at);
  };
  const picker = (
    <VStack gap={3}>
      <Calendar value={iso(pick)} onChange={(d: ISODateString) => setPick(d)} hasVariableRowCount />
      <HStack>
        <Button label="Today" variant="ghost" size="sm" onClick={() => setPick(today)} />
      </HStack>
      <Text type="supporting" color="secondary">
        Your leads in the accent; the rest of hello@ and the calendars it reads in grey.
      </Text>
    </VStack>
  );
  const list = (
    <VStack gap={5}>
      {failed}
      {error ? <FailedRetry what="the calendar" rows={1} onRetry={retry} /> : null}
      {!data && !error ? <LoadingRows kind="agenda" rows={5} /> : null}
      {(!data && !error ? [] : week).map((d) => {
        const its = items(d);
        return (
          <VStack key={d} gap={1}>
            <Eyebrow>
              {spoken(d).toUpperCase()}
              {d === today ? " · TODAY" : ""}
            </Eyebrow>
            {its.length ? (
              <List hasDividers>
                {its.map((it, i) =>
                  it.lead && iosPhone(size) ? (
                    <LeadRow
                      key={`l${it.lead.id}${it.hand ? "h" : ""}`}
                      l={it.lead}
                      open={open}
                      right={
                        <Text type="code" size="sm" color="accent">
                          {it.hand && !it.hand.timed ? "Shoot" : time(it.at)}
                        </Text>
                      }
                      meta={`${it.lead.stage === "Call booked" && !it.hand ? "Call" : (it.lead.kind ?? "Session")} · ${stageLabel(it.lead)}`}
                    />
                  ) : it.lead ? (
                    <ListItem
                      key={`l${it.lead.id}${it.hand ? "h" : ""}`}
                      onClick={() => open(it.lead!)}
                      startContent={
                        <Text type="code" size="sm" color="accent">
                          {it.hand && !it.hand.timed ? "Shoot" : time(it.at)}
                        </Text>
                      }
                      label={it.lead.name || it.lead.email}
                      description={`${it.lead.stage === "Call booked" && !it.hand ? "Call" : (it.lead.kind ?? "Session")} · ${stageLabel(it.lead)}`}
                    />
                  ) : it.ev ? (
                    <ListItem
                      key={`e${i}`}
                      startContent={
                        <Text type="code" size="sm" color="secondary">
                          {it.ev.allDay ? "All day" : time(it.at)}
                        </Text>
                      }
                      label={<Text color="secondary">{it.ev.title}</Text>}
                      description={it.ev.block ? "Blocked by you" : it.ev.booking ? "Booked on the site" : "On hello@"}
                    />
                  ) : (
                    <ListItem
                      key={`b${i}`}
                      startContent={
                        <Text type="code" size="sm" color="secondary">
                          {time(it.at)}
                        </Text>
                      }
                      label={<Text color="secondary">Busy</Text>}
                      description={`${it.busy!.label} · to ${time(it.end)}`}
                    />
                  ),
                )}
              </List>
            ) : (
              <Text type="supporting" color="secondary">
                Nothing
              </Text>
            )}
          </VStack>
        );
      })}
    </VStack>
  );
  return size === "wide" ? (
    <Layout
      height="fill"
      content={
        <LayoutContent role="main" label="Bookings" padding={4}>
          {list}
        </LayoutContent>
      }
      end={
        <LayoutPanel width={340} hasDivider label="Pick a day">
          {picker}
        </LayoutPanel>
      }
    />
  ) : (
    <LayoutContent role="main" label="Bookings" padding={4}>
      <VStack gap={5}>
        {picker}
        {list}
      </VStack>
    </LayoutContent>
  );
}

/* ── Availability: block days or hours, the calendars it reads ──── */

function Availability({ size, today, now }: { size: Size; today: string; now: number }) {
  const [sel, setSel] = React.useState<DateRange>({ start: iso(today), end: iso(today) });
  const [start, setStart] = React.useState("10:00");
  const [end, setEnd] = React.useState("18:00");
  const [note, setNote] = React.useState("");
  const [tick, setTick] = React.useState(0);
  const [working, setWorking] = React.useState(false);
  const [fail, setFail] = React.useState<string | null>(null);
  // The picked month and the next, so blocks across a month end still list.
  const month = sel.start.slice(0, 7);
  const from = `${month}-01`;
  const to = plus(`${plus(`${month}-01`, 62).slice(0, 7)}-01`, -1);
  const { data, error: calError, byDay, retry } = useRange(from, to, tick);
  // The hours the booking page offers, never the defaults in the code.
  const [hours, setHours] = React.useState<Hours | null>(null);
  const [hoursError, setHoursError] = React.useState(false);
  const readHours = React.useCallback(
    () =>
      adminCall<{ hours?: Hours }>("/api/booking/hours").then(
        (o) => (o.hours ? (setHours(o.hours), setHoursError(false)) : setHoursError(true)),
        () => setHoursError(true),
      ),
    [],
  );
  React.useEffect(() => void readHours(), [readHours]);
  const error = calError || hoursError;
  const day = sel.start;
  const many = sel.end > sel.start;
  const past = day < today;

  const post = async (body: unknown) => {
    setWorking(true);
    setFail(null);
    try {
      await calendarCall({ method: "POST", body: JSON.stringify(body) });
      setTick((t) => t + 1);
      return true;
    } catch (e) {
      setFail(errorText(e));
      return false;
    } finally {
      setWorking(false);
    }
  };

  const on = byDay.get(day);
  const events = on?.events ?? [];
  const busy = [
    ...events.filter((e) => !e.free).map((e) => ({ start: Date.parse(e.start), end: Date.parse(e.end) })),
    ...(on?.busy ?? []).map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) })),
  ];
  const spans = hours ? openSpans(day, busy, now, hours) : [];
  const startOf = (d: string) => instantIn(...ymd(d), 0);
  const starts = hours ? startsFor(EVENTS.portraits, busy, startOf(day), startOf(plus(day, 1)), now, hours) : [];
  const blocks = (data?.events ?? []).filter((e) => e.block).sort((a, b) => a.start.localeCompare(b.start));
  const status = past
    ? "Past"
    : hours && !windowOn(hours, day, weekday(day))
      ? "Closed"
      : spans.length
        ? `Open ${spans.map(([a, b]) => range(a, b)).join(", ")}`
        : "Nothing open";

  const picked = (
    <VStack gap={3}>
      <Eyebrow>{many ? `${spoken(sel.start).toUpperCase()} TO ${spoken(sel.end).toUpperCase()}` : spoken(day).toUpperCase()}</Eyebrow>
      {many ? null : (
        <Text type="code" size="sm" color={status.startsWith("Open") ? "accent" : "secondary"}>
          {data && hours ? status : error ? "Could not read this day" : "Reading the calendar"}
        </Text>
      )}
      {!many && (events.length || on?.busy.length) ? (
        <List hasDividers>
          {events.map((e) => (
            <ListItem
              key={e.id}
              startContent={
                <Text type="code" size="sm" color="secondary">
                  {e.allDay ? "All day" : time(Date.parse(e.start))}
                </Text>
              }
              label={e.title}
              description={e.block ? "Blocked from here" : e.booking ? "Booked on the site" : e.free ? "Marked free" : "On hello@"}
              endContent={
                e.block ? (
                  <Button label="Unblock" variant="ghost" size="sm" isDisabled={working} onClick={() => post({ unblock: e.id })} />
                ) : undefined
              }
            />
          ))}
          {on?.busy.map((b, i) => (
            <ListItem
              key={`b${i}`}
              startContent={
                <Text type="code" size="sm" color="secondary">
                  {time(Date.parse(b.start))}
                </Text>
              }
              label="Busy"
              description={`${b.label} · read only, to ${time(Date.parse(b.end))}`}
            />
          ))}
        </List>
      ) : null}
      {past ? null : (
        <VStack gap={3}>
          <TextInput
            label="Note"
            isOptional
            size="sm"
            value={note}
            onChange={(v) => setNote(v.slice(0, 80))}
            placeholder="Only you see it"
          />
          <HStack gap={2} wrap="wrap">
            <Button
              label={many ? "Block the days" : "Block the day"}
              variant="primary"
              size="sm"
              isDisabled={working}
              onClick={() => post({ block: { from: sel.start, to: sel.end, note: note || undefined } }).then((ok) => ok && setNote(""))}
            />
          </HStack>
          {many ? null : (
            <HStack gap={2} vAlign="end" wrap="wrap">
              <TimeInput label="From" size="sm" increment={15} value={start as never} onChange={(v) => setStart(v ?? "")} />
              <TimeInput label="To" size="sm" increment={15} value={end as never} onChange={(v) => setEnd(v ?? "")} />
              <Button
                label="Block these hours"
                variant="secondary"
                size="sm"
                isDisabled={working || !start || !end || end <= start}
                onClick={() => post({ block: { from: day, start, end, note: note || undefined } }).then((ok) => ok && setNote(""))}
              />
            </HStack>
          )}
        </VStack>
      )}
      {data && !past && !many && starts.length ? (
        <VStack gap={2}>
          <Eyebrow>PORTRAITS STARTS LEFT</Eyebrow>
          <HStack gap={1} wrap="wrap">
            {starts.map((s) => (
              <Token key={s} label={time(s)} size="sm" />
            ))}
          </HStack>
        </VStack>
      ) : null}
      {fail ? (
        <Text color="secondary" role="alert">
          {fail}
        </Text>
      ) : null}
    </VStack>
  );

  const reads = <Calendars extras={data?.extras} post={post} working={working} />;
  const main = (
    <VStack gap={6}>
      {calError ? <FailedRetry what="the calendar" rows={1} onRetry={retry} /> : null}
      {hoursError ? <FailedRetry what="your hours" rows={1} onRetry={readHours} /> : null}
      <HStack gap={6} vAlign="start" wrap="wrap">
        <Calendar
          mode="range"
          value={sel}
          onChange={(r: DateRange) => setSel(r)}
          min={iso(today)}
          numberOfMonths={size === "wide" ? 2 : 1}
        />
        <StackItem size="fill">{picked}</StackItem>
      </HStack>
      <VStack gap={1}>
        <Eyebrow>BLOCKED BY YOU · {blocks.length}</Eyebrow>
        {blocks.length ? (
          <List hasDividers>
            {blocks.map((e) => (
              <ListItem
                key={e.id}
                label={
                  e.allDay
                    ? daysOf(e.start, e.end)
                        .map(spoken)
                        .filter((_, i, a) => i === 0 || i === a.length - 1)
                        .join(" to ")
                    : `${spoken(dayOf(Date.parse(e.start)))}, ${range(Date.parse(e.start), Date.parse(e.end))}`
                }
                description={e.title}
                endContent={
                  <Button label="Unblock" variant="ghost" size="sm" isDisabled={working} onClick={() => post({ unblock: e.id })} />
                }
              />
            ))}
          </List>
        ) : !data && !calError ? (
          <LoadingRows kind="agenda" rows={1} />
        ) : calError ? null : (
          <EmptyLine rows={1}>Nothing blocked these two months.</EmptyLine>
        )}
      </VStack>
      {size === "wide" ? null : reads}
    </VStack>
  );
  return size === "wide" ? (
    <Layout
      height="fill"
      content={
        <LayoutContent role="main" label="Availability" padding={4}>
          {main}
        </LayoutContent>
      }
      end={
        <LayoutPanel width={340} hasDivider label="Calendars it reads">
          {reads}
        </LayoutPanel>
      }
    />
  ) : (
    <LayoutContent role="main" label="Availability" padding={4}>
      {main}
    </LayoutContent>
  );
}

function Calendars({ extras, post, working }: { extras?: Month["extras"]; post: (b: unknown) => Promise<boolean>; working: boolean }) {
  const [label, setLabel] = React.useState("");
  const [src, setSrc] = React.useState("");
  return (
    <VStack gap={4}>
      <Heading level={2}>Calendars it reads</Heading>
      <List hasDividers>
        <ListItem label="hello@juliangigola.com" description="Google · bookings and blocks go here" />
        {extras?.map((x) => (
          <ListItem
            key={x.label}
            label={x.label}
            description={`${x.ics ? "ICS" : "Google"} · ${x.failed ? "could not read it, skipped" : "read only"}`}
            endContent={<Button label="Remove" variant="ghost" size="sm" isDisabled={working} onClick={() => post({ drop: x.label })} />}
          />
        ))}
      </List>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          post({ extra: { label, src } }).then((ok) => ok && (setLabel(""), setSrc("")));
        }}
      >
        <VStack gap={2}>
          <TextInput label="Name" size="sm" value={label} onChange={(v) => setLabel(v.slice(0, 40))} />
          <TextInput label="Google calendar id or ICS link" size="sm" value={src} onChange={setSrc} />
          <HStack>
            <Button label="Add" variant="secondary" size="sm" type="submit" isDisabled={working || !label.trim() || !src.trim()} />
          </HStack>
        </VStack>
      </form>
      <Divider />
      <Text type="supporting" color="secondary">
        A Google calendar needs sharing with hello@ (free/busy is enough). These only take times away; nothing is written to them.
      </Text>
    </VStack>
  );
}
