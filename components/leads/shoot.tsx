"use client";

/* ── Shoot day and Editing ────────────────────────────────────────
 * Shoot day: the next shoot from the lead's own plan (call sheet, shots), what goes in the bag, and what to do after.
 * Editing: what he promised and how far along it is, galleries by who is waiting, and delivered sets to post.
 * Shots are saved on the lead; the bag, edited counts and ticks are his own (lib/leads/own.ts, kinds `bag` and `edit`).
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack, StackItem } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { fullDay, monthDay } from "@/components/leads/desk-calendar/model";
import { Page } from "@/components/leads/lists";
import { Line, newId, Panel, Panels, Tick, useOwn, useRead } from "@/components/leads/own";
import { EmptyLine, FailedRetry, LoadingRows } from "@/components/leads/states";
import { DropGlyph } from "@/components/leads/todo";
import { deskCall, now, sendLeadPatch, shootDay, ymdPT, type Size } from "@/lib/leads/lead-desk";
import { isClosed, listStage, type Lead, type LeadSummary } from "@/lib/leads/leads";
import type { Edit } from "@/lib/leads/own";
import { pastCloseDate, proofApi, type ProofRow } from "@/lib/proofs/proof-desk";
import { DAY_MS } from "@/lib/time-zone";

const dayOf = (l: LeadSummary) => {
  const d = shootDay(l);
  return d ? ymdPT(Date.parse(d)) : undefined;
};
const inDays = (day: string, today: string) => {
  const n = Math.round((Date.parse(day) - Date.parse(today)) / DAY_MS);
  return n === 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`;
};

export function ShootDesk({ leads, open, changed, size }: { leads: LeadSummary[]; open: (l: LeadSummary) => void; changed: (l: Lead) => void; size: Size }) {
  const today = ymdPT(now());
  const coming = leads
    .filter((l) => l.id && !isClosed(l) && (dayOf(l) ?? "") >= today)
    .sort((a, b) => shootDay(a)!.localeCompare(shootDay(b)!));
  const [pick, setPick] = React.useState<string | null>(null);
  const l = coming.find((x) => x.id === pick) ?? coming[0];
  if (!l)
    return (
      <Page title="Calendar" meta="Shoot day">
        <EmptyLine rows={3}>No shoot on the calendar. Set a shoot date on a lead and it shows here.</EmptyLine>
      </Page>
    );
  const day = dayOf(l)!;
  return (
    <Page title="Calendar" meta={`Shoot day. ${inDays(day, today)}, ${fullDay(day)}`}>
      <HStack gap={2} vAlign="end" wrap="wrap">
        {coming.length > 1 ? (
          <Selector
            label="Shoot"
            size={size === "phone" ? "lg" : "md"}
            value={l.id!}
            options={coming.map((x) => ({ value: x.id!, label: `${monthDay(dayOf(x)!)}, ${x.name || x.email}` }))}
            onChange={(v) => setPick(v)}
          />
        ) : null}
        <Button label={`Open ${l.name || l.email}`} variant="secondary" size={size === "phone" ? "lg" : "md"} onClick={() => open(l)} />
      </HStack>
      <Shoot key={l.id} l={l} day={day} open={open} changed={changed} size={size} />
    </Page>
  );
}

function Shoot({ l, day, open, changed, size }: { l: LeadSummary; day: string; open: (l: LeadSummary) => void; changed: (l: Lead) => void; size: Size }) {
  const own = useOwn("bag", "edit");
  const { data: lead, setData: setLead, failed, retry: load } = useRead(() => deskCall<{ lead: Lead }>({ path: `?id=${encodeURIComponent(l.id!)}` }).then((o) => o.lead), l.id);
  const [text, setText] = React.useState("");
  const saving = React.useRef<Promise<unknown>>(Promise.resolve());
  const sheet = lead?.plan?.sheet ?? {};
  const shots = lead?.plan?.shots ?? [];
  const team = (lead?.people ?? []).filter((p) => sheet.team?.includes(p.email));
  const lines = (
    [
      ["Call", sheet.call],
      ["Shoot", sheet.window],
      ["Where", sheet.place],
      ["Team", team.map((p) => (p.role ? `${p.name}, ${p.role}` : p.name)).join("; ")],
      ["They bring", sheet.bring],
    ] as [string, string | undefined][]
  ).filter(([, v]) => v);
  // Shown at once; saved one after the other, each with the version the one before it left.
  const held = React.useRef<Lead | null>(null);
  const tickShot = (i: number, done: boolean) => {
    if (!lead) return;
    const tick = (l: Lead): Lead => ({ ...l, plan: { ...l.plan, shots: l.plan?.shots?.map((s, n) => (n === i ? { ...s, done } : s)) } });
    held.current ??= lead;
    setLead(tick(lead));
    saving.current = saving.current.then(async () => {
      try {
        const from = held.current!;
        const next = await sendLeadPatch(l.id!, { plan: tick(from).plan }, from.rev);
        held.current = next;
        changed(next);
      } catch (e) {
        held.current = null;
        own.notSaved(e);
        load();
      }
    });
  };
  const left = (lead?.tasks ?? []).filter((t) => !t.doneAt).sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"));
  const bag = own.list("bag");
  const packed = bag.filter((b) => b.packed === day).length;
  const edit: Edit = own.list("edit").find((e) => e.id === l.id) ?? { id: l.id!, at: new Date().toISOString() };
  const field = size === "phone" ? "lg" : "sm";
  return (
    <>
      <Panels>
        <Panel title="The day">
          {failed ? (
            <FailedRetry what="the plan" onRetry={load} />
          ) : !lead ? (
            <LoadingRows rows={3} />
          ) : lines.length ? (
            lines.map(([k, v]) => <Line key={k} name={v!} sub={k} />)
          ) : (
            <Text color="secondary">No call sheet yet. Make a plan on the lead&apos;s page.</Text>
          )}
        </Panel>
        <Panel title="Shots" end={shots.length ? `${shots.filter((s) => s.done).length} of ${shots.length}` : undefined}>
          {!lead && !failed ? <LoadingRows rows={3} /> : null}
          {lead && !shots.length ? <Text color="secondary">No shot list yet. Add one to the plan on the lead&apos;s page.</Text> : null}
          {shots.map((s, i) => (
            <Tick key={`${i}${s.text}`} text={s.text} on={!!s.done} set={(on) => tickShot(i, on)} />
          ))}
        </Panel>
        <Panel title="Still to sort">
          {lead && !left.length ? <Text color="secondary">No open tasks on this lead.</Text> : null}
          {left.map((t) => (
            <Line key={t.id} name={t.text} sub={t.due ? monthDay(t.due) : undefined} onOpen={() => open(l)} end={t.due && t.due < ymdPT(now()) ? <Badge label="Late" variant="warning" /> : null} />
          ))}
        </Panel>
        <Panel title="Bag" end={bag.length ? `${packed} of ${bag.length}` : undefined}>
          {own.failed ? <FailedRetry what="your bag" onRetry={own.retry} /> : !own.ready ? <LoadingRows rows={3} /> : null}
          {own.ready && !bag.length ? <Text color="secondary">List what you always bring. It starts unpacked for each shoot.</Text> : null}
          {bag.map((b) => (
            <Tick
              key={b.id}
              text={b.text}
              on={b.packed === day}
              set={(on) => void own.save("bag", { ...b, packed: on ? day : undefined })}
              end={<IconButton label={`Remove ${b.text}`} variant="ghost" size={field} icon={<Icon icon={DropGlyph} />} onClick={() => void own.drop("bag", b, `${b.text} removed from every shoot.`)} />}
            />
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim()) return;
              const words = text.trim();
              void own.save("bag", { id: newId(), at: new Date().toISOString(), text: words }).then((ok) => ok || setText((t) => t || words));
              setText("");
            }}
          >
            <HStack gap={2} vAlign="end">
              <StackItem size="fill">
                <TextInput label="Add to the bag" size={field} value={text} onChange={(v) => setText(v.slice(0, 100))} autoComplete="off" />
              </StackItem>
              <Button label="Add" variant="secondary" size={field} type="submit" isDisabled={!text.trim() || !own.ready} />
            </HStack>
          </form>
        </Panel>
        <Panel title="After">
          {own.ready ? <Tick text="Files copied twice" on={!!edit.backedUp} set={(on) => void own.save("edit", { ...edit, backedUp: on || undefined })} /> : null}
          <Line name={l.deliver?.due ? `Photos promised for ${monthDay(l.deliver.due)}` : "No delivery day promised yet"} sub="Set on the lead's page, under deliverables" />
        </Panel>
      </Panels>
    </>
  );
}

/** "8 of 24 edited, about 4 a day": the pace only while there is a day ahead to spread it over. */
const pace = (done: number, count: number, due: string | undefined, today: string) => {
  const left = count - done;
  const days = due ? Math.round((Date.parse(due) - Date.parse(today)) / DAY_MS) : 0;
  return `${done} of ${count} edited${left > 0 && days > 1 ? `, about ${Math.ceil(left / days)} a day` : ""}`;
};
/** Past the shoot and not delivered. */
const AFTER = ["Shot", "Invoiced", "Selecting"];
const POST_DAYS = 60;

export function EditingDesk({ leads, open, gallery, size }: { leads: LeadSummary[]; open: (l: LeadSummary) => void; gallery: (token: string) => void; size: Size }) {
  const own = useOwn("edit");
  const { data: proofs, failed, retry: load } = useRead(() => proofApi<{ proofs?: ProofRow[] }>({ path: "/list" }).then((o) => o.proofs ?? []));
  const today = ymdPT(now());
  const editOf = (l: LeadSummary): Edit => own.list("edit").find((e) => e.id === l.id) ?? { id: l.id!, at: new Date().toISOString() };
  const mine = leads
    .filter((l) => l.id && listStage(l) !== "Delivered" && !isClosed(l) && (l.deliver?.due || AFTER.includes(listStage(l))))
    .sort((a, b) => (a.deliver?.due ?? "9").localeCompare(b.deliver?.due ?? "9"));
  const live = (proofs ?? []).filter((p) => !p.offline && !p.deliveredAt);
  const picked = live.filter((p) => p.submittedAt);
  const waiting = live.filter((p) => p.sentAt && !p.submittedAt && !pastCloseDate(p));
  const post = leads.filter((l) => l.id && listStage(l) === "Delivered" && now() - Date.parse(l.stageAt) < POST_DAYS * DAY_MS && !editOf(l).posted);
  const row = (p: ProofRow, sub: string) => <Line key={p.token} name={p.name} sub={sub} onOpen={() => gallery(p.token)} />;
  const field = size === "phone" ? "lg" : "sm";
  return (
    <Page title="Proofs" meta={mine.length ? `Editing. ${mine.length} not delivered yet` : "Editing"}>
      <Panels>
        <Panel title="Promised" end={String(mine.length || "")}>
          {own.failed ? (
            <FailedRetry what="your counts" onRetry={own.retry} />
          ) : !own.ready ? (
            <LoadingRows rows={3} />
          ) : mine.length ? (
            mine.map((l) => {
              const e = editOf(l);
              const due = l.deliver?.due;
              const count = l.deliver?.count;
              return (
                <div key={l.id}>
                  <Line
                    name={l.name || l.email}
                    sub={count ? pace(e.edited ?? 0, count, due, today) : "Number of photos not set"}
                    onOpen={() => open(l)}
                    end={
                      <>
                        {due ? <Badge label={due < today ? `${monthDay(due)}, late` : monthDay(due)} variant={due < today ? "warning" : "neutral"} /> : <Badge label="No day promised" variant="neutral" />}
                        {count ? (
                          <NumberInput label={`Edited for ${l.name || l.email}`} isLabelHidden size={field} width={84} min={0} max={9999} value={e.edited ?? 0} onChange={(v) => void own.save("edit", { ...e, edited: v ?? undefined })} />
                        ) : null}
                      </>
                    }
                  />
                  {count ? (
                    <progress className="jg-meter" aria-label={`Edited for ${l.name || l.email}`} max={count} value={Math.min(e.edited ?? 0, count)} />
                  ) : null}
                  <Tick text="Files copied twice" on={!!e.backedUp} set={(on) => void own.save("edit", { ...e, backedUp: on || undefined })} />
                </div>
              );
            })
          ) : (
            <Text color="secondary">Nothing to edit. Jobs show here from Shot until Delivered.</Text>
          )}
        </Panel>
        <Panel title="Galleries">
          {failed ? <FailedRetry what="your galleries" onRetry={load} /> : !proofs ? <LoadingRows rows={3} /> : null}
          {picked.map((p) => row(p, `Picks are in, ${p.selects.length} to finish`))}
          {waiting.map((p) => row(p, `Waiting on their picks${p.closesAt ? `, closes ${monthDay(ymdPT(Date.parse(p.closesAt)))}` : ""}`))}
          {proofs && !picked.length && !waiting.length ? <Text color="secondary">No gallery is waiting on anyone.</Text> : null}
        </Panel>
        <Panel title="To post" end={own.ready ? String(post.length || "") : undefined}>
          {own.failed ? (
            <FailedRetry what="what you posted" onRetry={own.retry} rows={1} />
          ) : own.ready && post.length ? (
            post.map((l) => (
              <Tick key={l.id} text={l.name || l.email} sub={`Delivered ${monthDay(ymdPT(Date.parse(l.stageAt)))}`} on={false} set={() => void own.save("edit", { ...editOf(l), posted: true }, `${l.name || l.email} marked as posted.`)} />
            ))
          ) : (
            <Text color="secondary">Delivered work shows here until you tick it as posted.</Text>
          )}
        </Panel>
      </Panels>
    </Page>
  );
}
