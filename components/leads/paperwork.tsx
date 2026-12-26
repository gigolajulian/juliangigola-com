"use client";

/* ── Contracts, Costs, Gear ───────────────────────────────────────
 * Contracts: every one in a list with its text beside it; writing and sending stay on the lead's page.
 * Costs: his own (kind `cost`) against what the ledger says came in, with the share he puts aside for tax.
 * Gear: what he owns, who has it, and what renews (kinds `gear`, `renewal`).
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack, StackItem } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { monthDay, monthYear, plus } from "@/components/leads/desk-calendar/model";
import { Page } from "@/components/leads/lists";
import { StatTile } from "@/components/leads/numbers";
import { Line, newId, Panel, Panels, SaidLine, useOwn, useRead } from "@/components/leads/own";
import { EmptyLine, FailedRetry, LoadingRows } from "@/components/leads/states";
import { adminCall } from "@/lib/admin/admin-call";
import type { ContractRow } from "@/lib/contracts/contract";
import { centsLabel, dayLabel, deskCall, now, ymdPT, type Size } from "@/lib/leads/lead-desk";
import type { Ledger } from "@/lib/leads/lead-crm";
import type { LeadSummary } from "@/lib/leads/leads";
import { costsCsv, EVERY, kept, nextRenewal, TAX_SHARE, type Cost, type Every, type Gear, type Renewal } from "@/lib/leads/own";
import { errorText } from "@/lib/utils";

const btn = (size: Size) => (size === "phone" ? "lg" : "sm");

/* ── Contracts ── */

const stateOf = (c: ContractRow): { label: string; variant: "success" | "blue" | "neutral" } =>
  c.signedAt
    ? { label: `Signed ${dayLabel(c.signedAt)}`, variant: "success" }
    : c.sentAt
      ? { label: `Sent ${dayLabel(c.sentAt)}`, variant: "blue" }
      : { label: "Draft", variant: "neutral" };

export function ContractsDesk({ leads, open, size }: { leads: LeadSummary[]; open: (l: LeadSummary) => void; size: Size }) {
  const { data: rows, failed, retry: load } = useRead(() => adminCall<{ contracts: ContractRow[] }>("/api/contract?all").then((o) => o.contracts));
  const [pick, setPick] = React.useState<string | null>(null);
  const [note, setNote] = React.useState("");
  // A phone shows the list first; a wider screen opens the newest beside it.
  const c = rows?.find((r) => r.id === pick) ?? (size === "phone" ? undefined : rows?.[0]);
  const lead = c && leads.find((l) => l.id === c.lead);
  const text = React.useRef<HTMLDivElement>(null);
  const copy = () =>
    adminCall<{ url: string }>(`/api/contract?link=${c!.id}`)
      .then((o) => navigator.clipboard.writeText(o.url))
      .then(
        () => setNote("Link copied."),
        (e: unknown) => setNote(errorText(e)),
      );
  const waiting = rows?.filter((r) => r.sentAt && !r.signedAt).length ?? 0;
  return (
    <Page title="Money" meta={rows ? `Contracts. ${waiting ? `${waiting} waiting for a signature` : "None waiting for a signature"}` : "Contracts"}>
      {failed ? (
        <FailedRetry what="your contracts" onRetry={load} rows={4} />
      ) : !rows ? (
        <LoadingRows rows={4} />
      ) : !rows.length ? (
        <EmptyLine rows={3}>No contracts yet. Write one on a lead&apos;s page.</EmptyLine>
      ) : (
        <Panels min={340}>
          <Panel title="Contracts" end={String(rows.length)}>
            {rows.map((r) => (
              <Line
                key={r.id}
                name={r.name || "No name yet"}
                sub={r.id === c?.id ? "Open beside this list" : `Changed ${dayLabel(r.updatedAt)}`}
                onOpen={() => {
                  setPick(r.id);
                  setNote("");
                  if (size === "phone") requestAnimationFrame(() => text.current?.scrollIntoView({ block: "start" }));
                }}
                end={<Badge {...stateOf(r)} />}
              />
            ))}
          </Panel>
          {c ? (
            <div ref={text}>
              <Panel title={c.name || "No name yet"} end={<Badge {...stateOf(c)} />}>
                <HStack gap={2} wrap="wrap">
                  {lead ? <Button label="Open lead" variant="secondary" size={btn(size)} onClick={() => open(lead)} /> : null}
                  {c.sentAt && !c.signedAt ? <Button label="Copy link" variant="ghost" size={btn(size)} onClick={() => void copy()} /> : null}
                  {c.signedAt ? <Button label="Signed copy" variant="ghost" size={btn(size)} href={`/api/contract?copy=${c.id}`} /> : null}
                </HStack>
                <div role="status">{note ? <Text color="secondary">{note}</Text> : null}</div>
                <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxWidth: "68ch", lineHeight: 1.55 }}>{c.text}</div>
              </Panel>
            </div>
          ) : null}
        </Panels>
      )}
    </Page>
  );
}

/* ── Costs ── */

const PICKED = ["Gear", "Rentals", "Travel", "Location", "Team", "Software", "Prints", "Other"];

export function CostsDesk({ leads, size }: { leads: LeadSummary[]; size: Size }) {
  const own = useOwn("cost", "setting");
  const today = ymdPT(now());
  const [month, setMonth] = React.useState(today.slice(0, 7));
  const [form, setForm] = React.useState<Cost | null>(null);
  const { data: ledger, failed, retry: load } = useRead(() => deskCall<{ ledger: Ledger }>({ path: "/stats" }).then((o) => o.ledger));
  const all = own.list("cost").sort((a, b) => b.on.localeCompare(a.on));
  const share = own.list("setting").find((s) => s.id === "tax-share");
  const pct = share?.value ?? TAX_SHARE;
  const rows = all.filter((c) => c.on.startsWith(month));
  const income = ledger?.byMonth.find((m) => m.month === month)?.paid;
  const sum = kept(income ?? 0, rows, pct);
  // The ledger counts the last six months; an older month with costs shows its costs alone.
  const months = [...new Set([today.slice(0, 7), ...(ledger?.byMonth ?? []).map((m) => m.month), ...all.map((c) => c.on.slice(0, 7))])].sort().reverse();
  const nameOf = (id?: string) => leads.find((l) => l.id === id)?.name || leads.find((l) => l.id === id)?.email;
  const jobs = [...new Set(rows.map((c) => c.lead))].map((id) => leads.find((l) => l.id === id)).filter((l): l is LeadSummary => !!l?.quote);
  const download = () => {
    const url = URL.createObjectURL(new Blob([`\uFEFF${costsCsv(all, new Map(leads.map((l) => [l.id!, l.name || l.email])))}`], { type: "text/csv;charset=utf-8" }));
    Object.assign(document.createElement("a"), { href: url, download: `costs-${today}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const money = (n: number) => (failed ? "Not loaded" : !ledger || !own.ready ? "–" : income === undefined ? "Not counted" : centsLabel(n));
  const f = btn(size);
  const isNew = form && !all.some((c) => c.id === form.id);
  const formFor = (c?: Cost) => (
    <CostForm
      c={form!}
      set={setForm}
      size={size}
      leads={leads}
      save={() => (void own.save("cost", form!, "Saved."), setMonth(form!.on.slice(0, 7)), setForm(null))}
      drop={c && (() => (void own.drop("cost", c, `${c.what} removed.`), setForm(null)))}
    />
  );
  return (
    <Page title="Money" meta="Costs">
      <HStack gap={2} vAlign="end" wrap="wrap">
        <Selector label="Month" size={f} value={month} options={months.map((m) => ({ value: m, label: monthYear(`${m}-01`) }))} onChange={(v) => setMonth(v)} />
        <Button label="Add a cost" variant="primary" size={f} onClick={() => setForm({ id: newId(), at: new Date().toISOString(), what: "", amount: 0, on: today })} />
        <Button label="Download all costs" variant="ghost" size={f} isDisabled={!all.length} onClick={download} />
      </HStack>
      {failed ? <FailedRetry what="what came in" onRetry={load} rows={1} /> : null}
      <Grid columns={{ minWidth: 150 }} gap={3}>
        <StatTile k="Came in" v={money(sum.income)} hint="Payments less refunds" />
        <StatTile k="Costs" v={own.ready ? centsLabel(sum.spent) : "–"} hint={sum.miles ? `And ${sum.miles} miles` : "This month"} />
        <StatTile k="For tax" v={money(sum.aside)} hint={`${pct}% of what is left after costs`} />
        <StatTile k="Yours" v={money(sum.left)} hint="After costs and tax" />
      </Grid>
      <SaidLine said={own.said} />
      {isNew ? <Panel title="New cost">{formFor()}</Panel> : null}
      {own.failed ? (
        <FailedRetry what="your costs" onRetry={own.retry} />
      ) : !own.ready ? (
        <LoadingRows rows={4} />
      ) : (
        <Panels>
          <Panel title={monthYear(`${month}-01`)} end={String(rows.length || "")}>
            {rows.length ? (
              rows.map((c) =>
                form?.id === c.id ? (
                  <React.Fragment key={c.id}>{formFor(c)}</React.Fragment>
                ) : (
                  <Line
                    key={c.id}
                    name={c.about ? `${c.what}, ${c.about}` : c.what}
                    sub={[monthDay(c.on), nameOf(c.lead), c.miles && c.amount ? `${c.miles} miles` : ""].filter(Boolean).join(", ")}
                    onOpen={() => setForm(c)}
                    end={
                      <>
                        {c.receipt || !c.amount ? null : <Badge label="No receipt" variant="warning" />}
                        <span style={{ fontVariantNumeric: "tabular-nums" }}>{c.amount ? centsLabel(c.amount) : `${c.miles} miles`}</span>
                      </>
                    }
                  />
                ),
              )
            ) : (
              <Text color="secondary">No costs this month.</Text>
            )}
          </Panel>
          <Panel title="Per shoot">
            {jobs.length ? (
              jobs.map((l) => {
                const spent = all.filter((c) => c.lead === l.id).reduce((n, c) => n + c.amount, 0);
                return <Line key={l.id} name={l.name || l.email} sub={`Quoted ${centsLabel(l.quote! * 100)}, cost ${centsLabel(spent)}`} end={<b style={{ fontVariantNumeric: "tabular-nums" }}>{centsLabel(l.quote! * 100 - spent)}</b>} />;
              })
            ) : (
              <Text color="secondary">Pick the shoot when you add a cost to see what it leaves you.</Text>
            )}
          </Panel>
          <Panel title="Tax share">
            <NumberInput
              label="Percent to put aside"
              size={f}
              width={150}
              min={0}
              max={100}
              value={pct}
              onChange={(v) => v !== null && v !== undefined && void own.save("setting", { id: "tax-share", at: new Date().toISOString(), value: Math.min(100, Math.max(0, Math.round(v))) })}
            />
            <Text color="secondary" size="sm">
              {share ? "Your own number. Ask whoever does your taxes what it should be." : `${TAX_SHARE}% is only a starting number. Ask whoever does your taxes what yours should be.`}
            </Text>
          </Panel>
        </Panels>
      )}
    </Page>
  );
}

function CostForm({ c, set, save, drop, leads, size }: { c: Cost; set: (c: Cost | null) => void; save: () => void; drop?: () => void; leads: LeadSummary[]; size: Size }) {
  const f = btn(size);
  const ok = !!c.what && !!c.on && (c.amount > 0 || !!c.miles);
  const jobs = leads.filter((l) => l.id && (l.quote || l.id === c.lead));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) save();
      }}
    >
      <HStack gap={2} vAlign="end" wrap="wrap">
        <Selector label="What" size={f} value={c.what || undefined} placeholder="Pick one" options={PICKED.map((p) => ({ value: p, label: p }))} onChange={(v) => set({ ...c, what: v ?? "" })} />
        <StackItem size="fill" style={{ minWidth: 160 }}>
          <TextInput label="Details" size={f} value={c.about ?? ""} onChange={(v) => set({ ...c, about: v.slice(0, 100) || undefined })} autoComplete="off" />
        </StackItem>
        <NumberInput label="Amount, $" size={f} width={120} min={0} step={0.01} value={c.amount ? c.amount / 100 : null} onChange={(v) => set({ ...c, amount: Math.round((v ?? 0) * 100) })} />
        <NumberInput label="Miles" size={f} width={100} min={0} value={c.miles ?? null} onChange={(v) => set({ ...c, miles: v || undefined })} />
        <DateInput label="Day" size={f} value={(c.on || undefined) as never} onChange={(v) => set({ ...c, on: v ?? "" })} />
        {jobs.length ? (
          <Selector
            label="Shoot"
            size={f}
            value={c.lead ?? ""}
            options={[{ value: "", label: "None" }, ...jobs.map((l) => ({ value: l.id!, label: l.name || l.email }))]}
            onChange={(v) => set({ ...c, lead: v || undefined })}
          />
        ) : null}
        <CheckboxInput label="I have the receipt" value={!!c.receipt} onChange={(on) => set({ ...c, receipt: on || undefined })} />
        <Button label="Save" variant="primary" size={f} type="submit" isDisabled={!ok} />
        <Button label="Cancel" variant="ghost" size={f} onClick={() => set(null)} />
        {drop ? <Button label="Remove" variant="ghost" size={f} onClick={drop} /> : null}
      </HStack>
    </form>
  );
}

/* ── Gear and renewals ── */

const EVERY_WORD: Record<Every, string> = { once: "Once", month: "Every month", year: "Every year" };
const SOON_DAYS = 30;

export function GearDesk({ size }: { size: Size }) {
  const own = useOwn("gear", "renewal");
  const [gear, setGear] = React.useState<Gear | null>(null);
  const [ren, setRen] = React.useState<Renewal | null>(null);
  const today = ymdPT(now());
  const f = btn(size);
  const items = own.list("gear");
  const renewals = own
    .list("renewal")
    .map((r) => ({ r, on: nextRenewal(r, today) }))
    .sort((a, b) => a.on.localeCompare(b.on));
  const blank = () => ({ id: newId(), at: new Date().toISOString(), name: "" });
  const gearForm = (was?: Gear) => (
    <form
      key={gear!.id}
      onSubmit={(e) => {
        e.preventDefault();
        if (!gear!.name.trim()) return;
        void own.save("gear", gear!, "Saved.");
        setGear(null);
      }}
    >
      <HStack gap={2} vAlign="end" wrap="wrap">
        <StackItem size="fill" style={{ minWidth: 160 }}>
          <TextInput label="Name" size={f} value={gear!.name} onChange={(v) => setGear({ ...gear!, name: v.slice(0, 100) })} autoComplete="off" hasAutoFocus />
        </StackItem>
        <StackItem size="fill" style={{ minWidth: 160 }}>
          <TextInput label="Note" size={f} value={gear!.note ?? ""} onChange={(v) => setGear({ ...gear!, note: v.slice(0, 200) || undefined })} placeholder="Serial number, warranty" autoComplete="off" />
        </StackItem>
        <TextInput label="Lent to" size={f} value={gear!.lent ?? ""} onChange={(v) => setGear({ ...gear!, lent: v.slice(0, 100) || undefined })} autoComplete="off" />
        <Button label="Save" variant="primary" size={f} type="submit" isDisabled={!gear!.name.trim()} />
        <Button label="Cancel" variant="ghost" size={f} onClick={() => setGear(null)} />
        {was ? <Button label="Remove" variant="ghost" size={f} onClick={() => (void own.drop("gear", was, `${was.name} removed.`), setGear(null))} /> : null}
      </HStack>
    </form>
  );
  const renForm = (was?: Renewal) => (
    <form
      key={ren!.id}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ren!.name.trim() || !ren!.on) return;
        void own.save("renewal", ren!, "Saved.");
        setRen(null);
      }}
    >
      <HStack gap={2} vAlign="end" wrap="wrap">
        <StackItem size="fill" style={{ minWidth: 160 }}>
          <TextInput label="Name" size={f} value={ren!.name} onChange={(v) => setRen({ ...ren!, name: v.slice(0, 100) })} placeholder="Insurance, a domain, an app" autoComplete="off" hasAutoFocus />
        </StackItem>
        <DateInput label="Renews on" size={f} value={(ren!.on || undefined) as never} onChange={(v) => setRen({ ...ren!, on: v ?? "" })} />
        <Selector label="How often" size={f} value={ren!.every} options={EVERY.map((e) => ({ value: e, label: EVERY_WORD[e] }))} onChange={(v) => setRen({ ...ren!, every: v as Every })} />
        <NumberInput label="Price, $" size={f} width={120} min={0} step={0.01} value={ren!.amount ? ren!.amount / 100 : null} onChange={(v) => setRen({ ...ren!, amount: v ? Math.round(v * 100) : undefined })} />
        <Button label="Save" variant="primary" size={f} type="submit" isDisabled={!ren!.name.trim() || !ren!.on} />
        <Button label="Cancel" variant="ghost" size={f} onClick={() => setRen(null)} />
        {was ? <Button label="Remove" variant="ghost" size={f} onClick={() => (void own.drop("renewal", was, `${was.name} removed.`), setRen(null))} /> : null}
      </HStack>
    </form>
  );
  return (
    <Page title="Settings" meta="Gear and renewals">
      <SaidLine said={own.said} />
      {own.failed ? (
        <FailedRetry what="your gear" onRetry={own.retry} rows={4} />
      ) : !own.ready ? (
        <LoadingRows rows={4} />
      ) : (
        <Panels>
          <Panel title="Gear" end={<Button label="Add gear" variant="secondary" size={f} onClick={() => setGear(blank())} />}>
            {gear && !items.some((g) => g.id === gear.id) ? gearForm() : null}
            {items.map((g) => (gear?.id === g.id ? gearForm(g) : <Line key={g.id} name={g.name} sub={g.note} onOpen={() => setGear(g)} end={g.lent ? <Badge label={`With ${g.lent}`} variant="warning" /> : null} />))}
            {items.length || gear ? null : <Text color="secondary">List your cameras, lenses and lights, and who has one while it is lent.</Text>}
          </Panel>
          <Panel title="Renewals" end={<Button label="Add a renewal" variant="secondary" size={f} onClick={() => setRen({ ...blank(), on: "", every: "year" })} />}>
            {ren && !renewals.some(({ r }) => r.id === ren.id) ? renForm() : null}
            {renewals.map(({ r, on }) =>
              ren?.id === r.id ? (
                renForm(r)
              ) : (
                <Line
                  key={r.id}
                  name={r.name}
                  sub={[EVERY_WORD[r.every], r.amount ? centsLabel(r.amount) : ""].filter(Boolean).join(", ")}
                  onOpen={() => setRen(r)}
                  end={<Badge label={on < today ? `Ended ${monthDay(on)}` : `${monthDay(on)}, ${on.slice(0, 4)}`} variant={on <= plus(today, SOON_DAYS) ? "warning" : "neutral"} />}
                />
              ),
            )}
            {renewals.length || ren ? null : <Text color="secondary">Insurance, domains and apps, with the day each one renews.</Text>}
          </Panel>
        </Panels>
      )}
    </Page>
  );
}
