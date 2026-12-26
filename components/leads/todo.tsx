"use client";

/* ── To do: everything he owes someone, or himself ────────────────
 * His own lines (kind `todo`), the open tasks on his leads (ticked on the lead itself), and today's calendar beside them.
 * A line's day decides its panel: today or past, this week, or later (no day set).
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { glyph } from "@/components/desk/chrome";
import type { Month } from "@/components/leads/calendar";
import { itemsOf, monthDay, plus, span, weekday } from "@/components/leads/desk-calendar/model";
import { Page } from "@/components/leads/lists";
import { FormEnd, Line, newId, Panel, Panels, Tick, useDraft, useOwn, useRead } from "@/components/leads/own";
import { EmptyLine, FailedRetry, LoadingRows } from "@/components/leads/states";
import { adminCall } from "@/lib/admin/admin-call";
import { deskCall, now, sendLeadPatch, ymdPT, type Size } from "@/lib/leads/lead-desk";
import type { Lead, LeadSummary, TaskRow } from "@/lib/leads/leads";
import { AREAS, type Area, type Todo } from "@/lib/leads/own";

export const DropGlyph = glyph(<path d="M6 6l12 12M18 6L6 18" />);
const WHEN = ["Today", "This week", "Later"] as const;
const EMPTY = { Today: "Nothing due today.", "This week": "Nothing due this week.", Later: "Things with no day yet." };
type When = (typeof WHEN)[number];
/** The Sunday that ends this week, or tomorrow's week end when today is that Sunday. */
const weekEnd = (today: string) => plus(today, (7 - weekday(today)) % 7 || 7);

type Row = { key: string; text: string; sub: string; due?: string; area: Area; own?: Todo; task?: TaskRow };

export function TodoDesk({ leads, size, open, changed }: { leads: LeadSummary[]; size: Size; open: (l: LeadSummary) => void; changed: (l: Lead) => void }) {
  const own = useOwn("todo");
  const draft = useDraft<Todo>();
  const [area, setArea] = React.useState<Area | "All">("All");
  const [showDone, setShowDone] = React.useState(false);
  const [text, setText] = React.useState("");
  const [when, setWhen] = React.useState<When>("Today");
  const [kind, setKind] = React.useState<Area>("Mine");
  const { data: tasks, setData: setTasks, failed: tasksFailed, retry: loadTasks } = useRead(() => deskCall<{ tasks: TaskRow[] }>({ path: "/tasks" }).then((o) => o.tasks ?? []));
  const today = ymdPT(now());

  const lead = (id: string) => leads.find((l) => l.id === id);
  const soon = (d?: string) => (!d || d < today ? "" : d === today ? "Today" : monthDay(d));
  const all: Row[] = [
    ...own.list("todo").filter((t) => !t.doneAt).map((t) => ({ key: t.id, text: t.text, sub: [t.area, soon(t.due)].filter(Boolean).join(", "), due: t.due, area: t.area, own: t })),
    ...(tasks ?? [])
      .filter((t) => lead(t.lead))
      .map((t) => ({ key: `${t.lead}/${t.id}`, text: t.text, sub: [t.name, soon(t.due)].filter(Boolean).join(", "), due: t.due, area: "Clients" as const, task: t })),
  ].sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"));
  const rows = all.filter((r) => area === "All" || r.area === area);
  const done = own.list("todo").filter((t) => t.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));
  const end = weekEnd(today);
  const inPanel = (w: When) => rows.filter((r) => (r.due && r.due <= today ? "Today" : r.due && r.due <= end ? "This week" : "Later") === w);

  const tickTask = async (t: TaskRow) => {
    setTasks((ts) => ts?.filter((x) => x !== t) ?? null);
    try {
      // The list on the lead may have changed since: read it, tick this one, and send it with the version just read.
      const { lead: l } = await deskCall<{ lead: Lead }>({ path: `?id=${encodeURIComponent(t.lead)}` });
      changed(await sendLeadPatch(t.lead, { tasks: (l.tasks ?? []).map((x) => (x.id === t.id ? { ...x, doneAt: new Date().toISOString() } : x)) }, l.rev));
      own.say({ text: `Done, on ${t.name}'s page too.` });
    } catch (e) {
      setTasks((ts) => [...(ts ?? []), t]);
      own.notSaved(e);
    }
  };
  const add = () => {
    const words = text.trim();
    if (!words) return;
    setText("");
    // Added under a filter that would hide it: show it.
    if (area !== "All" && area !== kind) setArea("All");
    void own.save("todo", { id: newId(), at: new Date().toISOString(), text: words, area: kind, ...(when === "Later" ? {} : { due: when === "Today" ? today : end }) }).then((ok) => ok || setText((t) => t || words));
  };
  const field = size === "phone" ? "lg" : "md";
  const count = all.filter((r) => r.due && r.due <= today).length;
  const panel = (w: When) => (
    <Panel key={w} title={w} end={String(inPanel(w).length || "")}>
      {inPanel(w).length ? (
        inPanel(w).map((r) => r.own && draft.form?.id === r.own.id ? (
          <TodoForm key={r.key} t={draft.form} set={draft.set} size={field} cancel={draft.close} save={() => draft.done(own.save("todo", draft.form!, "Saved."))} drop={() => (draft.close(), void own.drop("todo", r.own!, "Removed."))} />
        ) : (
          <Tick
            key={r.key}
            text={r.text}
            sub={r.sub}
            late={r.due && r.due < today ? `${monthDay(r.due)}, late` : undefined}
            onOpen={() => (r.own ? draft.open(r.own) : open(lead(r.task!.lead)!))}
            on={false}
            set={() => (r.own ? void own.save("todo", { ...r.own, doneAt: new Date().toISOString() }, "Done.") : void tickTask(r.task!))}
          />
        ))
      ) : (
        <Text color="secondary">{EMPTY[w]}</Text>
      )}
    </Panel>
  );
  return (
    <Page title="To do" meta={own.failed || tasksFailed ? "Not loaded" : own.ready && tasks ? (count ? `${count} for today` : "Today is done") : "Loading"}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <HStack gap={2} vAlign="end" wrap="wrap">
          <StackItem size="fill" style={{ minWidth: 200 }}>
            <TextInput label="Add something" size={field} value={text} onChange={(v) => setText(v.slice(0, 200))} placeholder="Pick up the coat" autoComplete="off" />
          </StackItem>
          <Selector label="When" size={field} value={when} options={WHEN.map((w) => ({ value: w, label: w }))} onChange={(v) => setWhen(v as When)} />
          <Selector label="For" size={field} value={kind} options={AREAS.map((a) => ({ value: a, label: a }))} onChange={(v) => setKind(v as Area)} />
          <Button label="Add" variant="primary" size={field} type="submit" isDisabled={!text.trim()} />
        </HStack>
      </form>
      <div className="jg-tabscroll">
        <SegmentedControl label="Show" size={size === "phone" ? "lg" : "sm"} value={area} onChange={(v) => setArea(v as Area | "All")}>
          {["All", ...AREAS].map((a) => (
            <SegmentedControlItem key={a} value={a} label={a} />
          ))}
        </SegmentedControl>
      </div>
      {tasksFailed ? <FailedRetry what="the tasks on your leads" onRetry={loadTasks} rows={1} /> : null}
      {own.failed ? (
        <FailedRetry what="your list" onRetry={own.retry} />
      ) : !own.ready ? (
        <LoadingRows rows={4} />
      ) : (
        <Panels>
          {panel("Today")}
          <VStack gap={3}>
            {panel("This week")}
            {panel("Later")}
            {done.length ? (
              <HStack>
                <Button label={`${showDone ? "Hide" : "Show"} ${done.length} done`} variant="ghost" size="sm" onClick={() => setShowDone((v) => !v)} />
              </HStack>
            ) : null}
            {showDone && done.length ? (
              <Panel title="Done">
                {done.slice(0, 50).map((t) => (
                  <Tick key={t.id} text={t.text} sub={monthDay(ymdPT(Date.parse(t.doneAt!)))} on set={() => void own.save("todo", { ...t, doneAt: undefined }, "Back on the list.")} />
                ))}
              </Panel>
            ) : null}
          </VStack>
          <MyDay today={today} leads={leads} open={open} />
        </Panels>
      )}
    </Page>
  );
}

function TodoForm({ t, set, size, save, cancel, drop }: { t: Todo; set: (t: Todo) => void; size: "lg" | "md"; save: () => void; cancel: () => void; drop: () => void }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (t.text.trim()) save();
      }}
    >
      <HStack gap={2} vAlign="end" wrap="wrap">
        <div style={{ flexBasis: "100%" }}>
          <TextInput label="What" size={size} value={t.text} onChange={(v) => set({ ...t, text: v.slice(0, 200) })} autoComplete="off" hasAutoFocus />
        </div>
        <DateInput label="Day" size={size} value={(t.due || undefined) as never} onChange={(v) => set({ ...t, due: v ?? undefined })} />
        <Selector label="For" size={size} value={t.area} options={AREAS.map((a) => ({ value: a, label: a }))} onChange={(v) => set({ ...t, area: v as Area })} />
        <FormEnd size={size} ok={!!t.text.trim()} cancel={cancel} drop={drop} />
      </HStack>
    </form>
  );
}

/** Today from the calendar: bookings, blocked time and shifts, in order. */
function MyDay({ today, leads, open }: { today: string; leads: LeadSummary[]; open: (l: LeadSummary) => void }) {
  const { data: month, failed, retry: load } = useRead(() => adminCall<Month>(`/api/calendar?from=${today}&to=${plus(today, 1)}`), today);
  const items = itemsOf(month, leads).filter((i) => i.day === today);
  return (
    <Panel title="My day" end={monthDay(today)}>
      {failed ? (
        <FailedRetry what="the calendar" onRetry={load} rows={1} />
      ) : !month ? (
        <LoadingRows rows={2} kind="agenda" />
      ) : items.length ? (
        items.map((i) => (
          <Line
            key={`${i.id}${i.s}`}
            name={i.title}
            sub={i.allDay ? "All day" : span(i.s, i.e)}
            onOpen={i.lead ? () => open(i.lead!) : undefined}
            end={i.kind === "shoot" ? <Badge label="Shoot" variant="neutral" /> : i.kind === "call" ? <Badge label="Call" variant="neutral" /> : null}
          />
        ))
      ) : (
        <EmptyLine rows={1}>Nothing on the calendar.</EmptyLine>
      )}
    </Panel>
  );
}
