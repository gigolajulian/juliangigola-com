"use client";

/* ── Keep in touch and Pitches ────────────────────────────────────
 * Keep in touch is worked out from the leads (lib/leads/touch.ts); Done puts one off for a while (kind `touch`).
 * Pitches are his own (kind `pitch`): who he wrote to first, where it stands, and the day to write again. Nothing here sends.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { HStack, StackItem } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { monthDay, plus } from "@/components/leads/desk-calendar/model";
import { Page } from "@/components/leads/lists";
import { FormEnd, Line, newId, Panel, Panels, useDraft, useOwn } from "@/components/leads/own";
import { EmptyLine, FailedRetry, LoadingRows } from "@/components/leads/states";
import { now, ymdPT, type Size } from "@/lib/leads/lead-desk";
import type { LeadSummary } from "@/lib/leads/leads";
import { PITCH_STEPS, type Pitch, type PitchStep } from "@/lib/leads/own";
import { TOUCH_DAYS, touches } from "@/lib/leads/touch";

export function TouchDesk({ leads, open, top, size }: { leads: LeadSummary[]; open: (l: LeadSummary) => void; top?: React.ReactNode; size: Size }) {
  const own = useOwn("touch");
  const today = ymdPT(now());
  const rows = touches(leads, new Map(own.list("touch").map((t) => [t.id, t.until])), today, now());
  const btn = size === "phone" ? "lg" : "sm";
  return (
    <Page title="Leads" meta="People who already know my work, and why to write now" tabs={top}>
      {own.failed ? (
        <FailedRetry what="who you wrote to" onRetry={own.retry} />
      ) : !own.ready ? (
        <LoadingRows rows={4} />
      ) : rows.length ? (
        <Panel title="Write to them" end={String(rows.length)}>
          {rows.map(({ l, why }) => (
            <Line
              key={l.id}
              name={l.name || l.email}
              sub={why}
              onOpen={() => open(l)}
              end={
                <>
                  <Button label="Open lead" variant="secondary" size={btn} onClick={() => open(l)} />
                  <Button
                    label="Done"
                    variant="ghost"
                    size={btn}
                    onClick={() => void own.save("touch", { id: l.id!, at: new Date().toISOString(), until: plus(today, TOUCH_DAYS) }, `${l.name || l.email} is off this list for ${TOUCH_DAYS} days.`)}
                  />
                </>
              }
            />
          ))}
        </Panel>
      ) : (
        <EmptyLine rows={3}>No one to write to right now. People show here a week after delivery, five months later, and before a license ends.</EmptyLine>
      )}
    </Page>
  );
}

const OPEN: PitchStep[] = ["To write", "Waiting", "Answered"];
const EMPTY: Record<string, string> = { "To write": "Brands and magazines to write to first.", Waiting: "Pitches you sent, with the day to write again.", Answered: "Anyone who wrote back." };

export function PitchesDesk({ top, size }: { top?: React.ReactNode; size: Size }) {
  const own = useOwn("pitch");
  const { form, set: setForm, open: openForm, close, done } = useDraft<Pitch>();
  const [closed, setClosed] = React.useState(false);
  const today = ymdPT(now());
  const all = own.list("pitch").sort((a, b) => (a.next ?? "9").localeCompare(b.next ?? "9"));
  const btn = size === "phone" ? "lg" : "sm";
  const draw = (p: Pitch) =>
    form?.id === p.id ? (
      <PitchForm key={p.id} p={form} size={size} set={setForm} close={close} save={() => done(own.save("pitch", form, "Saved."))} drop={() => (void own.drop("pitch", p, `${p.who} removed.`), close())} />
    ) : (
      <Line
        key={p.id}
        name={p.who}
        sub={p.what}
        onOpen={() => openForm(p)}
        end={
          <>
            {p.next && p.step !== "Closed" ? <Badge label={p.next <= today ? `Write now, ${monthDay(p.next)}` : `Write ${monthDay(p.next)}`} variant={p.next <= today ? "warning" : "neutral"} /> : null}
            {p.link ? <Button label="Link" variant="ghost" size={btn} href={p.link} target="_blank" rel="noopener noreferrer" /> : null}
            {p.step === "To write" || (p.step === "Waiting" && p.next && p.next <= today) ? (
              <Button label="I wrote" variant="secondary" size={btn} onClick={() => void own.save("pitch", { ...p, step: "Waiting", next: plus(today, 14) }, `Write to ${p.who} again on ${monthDay(plus(today, 14))}.`)} />
            ) : null}
          </>
        }
      />
    );
  const isNew = form && !all.some((p) => p.id === form.id);
  return (
    <Page title="Leads" meta="Brands, magazines and jobs I write to first" tabs={top}>
      {isNew ? (
        <Panel title="New pitch">
          <PitchForm p={form} size={size} set={setForm} close={close} save={() => done(own.save("pitch", form, "Added."))} />
        </Panel>
      ) : (
        <HStack>
          <Button label="Add a pitch" variant="primary" size={size === "phone" ? "lg" : "md"} onClick={() => openForm({ id: newId(), at: new Date().toISOString(), who: "", what: "", step: "To write" })} />
        </HStack>
      )}
      {own.failed ? (
        <FailedRetry what="your pitches" onRetry={own.retry} />
      ) : !own.ready ? (
        <LoadingRows rows={4} />
      ) : (
        <Panels min={280}>
          {OPEN.map((s) => {
            const rows = all.filter((p) => p.step === s);
            return (
              <Panel key={s} title={s} end={String(rows.length || "")}>
                {rows.length ? rows.map(draw) : <Text color="secondary">{EMPTY[s]}</Text>}
              </Panel>
            );
          })}
        </Panels>
      )}
      {all.some((p) => p.step === "Closed") ? (
        <HStack>
          <Button label={closed ? "Hide closed" : `Show ${all.filter((p) => p.step === "Closed").length} closed`} variant="ghost" size={btn} onClick={() => setClosed((v) => !v)} />
        </HStack>
      ) : null}
      {closed ? <Panel title="Closed">{all.filter((p) => p.step === "Closed").map(draw)}</Panel> : null}
    </Page>
  );
}

function PitchForm({ p, set, save, close, drop, size }: { p: Pitch; set: (p: Pitch) => void; close: () => void; save: () => void; drop?: () => void; size: Size }) {
  const f = size === "phone" ? "lg" : "sm";
  const badLink = !!p.link && !/^https?:\/\/\S+$/i.test(p.link.trim());
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (p.who.trim() && !badLink) save();
      }}
    >
      <HStack gap={2} vAlign="end" wrap="wrap">
        <StackItem size="fill" style={{ minWidth: 180 }}>
          <TextInput label="Who" size={f} value={p.who} onChange={(who) => set({ ...p, who: who.slice(0, 100) })} placeholder="A magazine or a brand" autoComplete="off" hasAutoFocus />
        </StackItem>
        <StackItem size="fill" style={{ minWidth: 180 }}>
          <TextInput label="What to show" size={f} value={p.what} onChange={(what) => set({ ...p, what: what.slice(0, 200) })} autoComplete="off" />
        </StackItem>
        <StackItem size="fill" style={{ minWidth: 180 }}>
          <TextInput
            label="Link"
            size={f}
            value={p.link ?? ""}
            onChange={(link) => set({ ...p, link: link || undefined })}
            placeholder="https://"
            autoComplete="off"
            {...(badLink ? { status: { type: "error" as const, message: "Start it with https://" } } : {})}
          />
        </StackItem>
        <Selector label="Where it stands" size={f} value={p.step} options={PITCH_STEPS.map((s) => ({ value: s, label: s }))} onChange={(v) => set({ ...p, step: v as PitchStep })} />
        <DateInput label="Write on" size={f} value={(p.next || undefined) as never} onChange={(v) => set({ ...p, next: v ?? undefined })} />
        <FormEnd size={f} ok={!!p.who.trim() && !badLink} cancel={close} drop={drop} />
      </HStack>
    </form>
  );
}
