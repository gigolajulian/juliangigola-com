"use client";

/* ── Rates ────────────────────────────────────────────────────────
 * Every rate in one place, from the mock Julian approved 2026-12-28 ("Rates and contracts"). On the site: what this build
 * charges, and what each place says of it (lib/leads/rates.ts). Only you: his private rates (kind `rate`), sealed, written
 * and changed here, and in a reply draft only with their switch on. A number typed by hand in his saved words that matches
 * no rate is named at the top. Nothing here sends to a client.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Switch } from "@astryxdesign/core/Switch";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Page } from "@/components/leads/lists";
import { FormEnd, newId, Panel, useDraft, useOwn, useRead } from "@/components/leads/own";
import { FailedRetry, LoadingRows } from "@/components/leads/states";
import { useUnsaved } from "@/components/leads/unsaved";
import { adminCall } from "@/lib/admin/admin-call";
import type { ContractTemplate } from "@/lib/contracts/contract";
import { deskCall, type Size } from "@/lib/leads/lead-desk";
import type { Template } from "@/lib/leads/lead-crm";
import type { Rate } from "@/lib/leads/own";
import { FAR_MILES, FREE_MILES, ownRate, PLACES, SITE_RATES, strays, usd, type DeskRate, type Words } from "@/lib/leads/rates";

const GROUPS: [DeskRate["group"], string][] = [
  ["Sessions", "Sessions"],
  ["Extras", "Extras. They go on the balance, never the deposit"],
  ["Travel", `Travel. Free to ${FREE_MILES} miles, quoted past ${FAR_MILES}`],
];
const cost = (r: DeskRate) => (r.price === null ? "By quote" : usd(r.price));

function Row({ r, on, pick }: { r: DeskRate; on: boolean; pick: () => void }) {
  return (
    <button type="button" className="jgr-row" aria-pressed={on} onClick={pick}>
      <span>
        <b>{r.name}</b>
        {r.sub ? <small>{r.sub}</small> : null}
      </span>
      <span className="jgr-cost">
        <b>{cost(r)}</b>
        {r.deposit ? <small>{usd(r.deposit)} deposit</small> : null}
      </span>
    </button>
  );
}

function Where({ r }: { r: DeskRate }) {
  return (
    <>
      <h3 className="jgr-h">Where it shows</h3>
      <dl className="jgr-where">
        {PLACES.map((p) => (
          <div key={p}>
            <dt>{p}</dt>
            <dd data-no={r.says[p] ? undefined : ""}>{r.says[p] ?? "Never here"}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function SiteRate({ r }: { r: DeskRate }) {
  return (
    <>
      <p className="jgr-big">{cost(r)}</p>
      <Text color="secondary">
        {r.price === null
          ? "No price on the site. Each one is set on the lead."
          : r.deposit
            ? `${usd(r.price - r.deposit)} left after the deposit. On the site now.`
            : "On the site now."}
      </Text>
      <Where r={r} />
      {r.includes?.length ? (
        <>
          <h3 className="jgr-h">What they get</h3>
          <ul className="jgr-gets">
            {[...r.includes, ...(r.back ? [`Ready in ${r.back}`] : [])].map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

function OwnForm({ rate, set, size, end }: { rate: Rate; set: (r: Rate) => void; size: "sm" | "lg"; end: React.ReactNode }) {
  const over = !!rate.deposit && !!rate.price && rate.deposit > rate.price;
  const text = (k: "photos" | "length" | "back") => (v: string) => set({ ...rate, [k]: v || undefined });
  return (
    <div className="jgr-form">
      <TextInput label="Name" size={size} value={rate.name} onChange={(v) => set({ ...rate, name: v })} />
      <div className="jgr-two">
        <NumberInput
          label="Price, $"
          size={size}
          min={1}
          step={1}
          value={rate.price || null}
          onChange={(v) => set({ ...rate, price: Math.round(v ?? 0) })}
        />
        <NumberInput
          label="Deposit, $"
          size={size}
          min={0}
          step={1}
          value={rate.deposit ?? null}
          status={over ? { type: "error", message: `More than the price, ${usd(rate.price)}.` } : undefined}
          onChange={(v) => set({ ...rate, deposit: v ? Math.round(v) : undefined })}
        />
        <TextInput label="Photos" size={size} placeholder="12 retouched photos" value={rate.photos ?? ""} onChange={text("photos")} />
        <TextInput label="Length" size={size} placeholder="4 hours" value={rate.length ?? ""} onChange={text("length")} />
      </div>
      <TextInput label="Delivered in" size={size} placeholder="2 weeks" value={rate.back ?? ""} onChange={text("back")} />
      <Switch
        label="Reply drafts may mention it"
        description="Off, no draft ever sees it."
        value={!!rate.reply}
        onChange={(on) => set({ ...rate, reply: on || undefined })}
      />
      {end}
    </div>
  );
}

const blank = (): Rate => ({ id: newId(), at: new Date().toISOString(), name: "", price: 0 });

export function RatesDesk({ size, toTemplates }: { size: Size; toTemplates: () => void }) {
  const phone = size === "phone";
  const own = useOwn("rate");
  const words = useRead<Words[]>(async () => {
    const [mail, papers] = await Promise.all([
      deskCall<{ templates: Template[] }>({ path: "/templates" }),
      adminCall<{ templates: ContractTemplate[] }>("/api/contract?templates"),
    ]);
    return [
      ...mail.templates.map((t) => ({ from: `Your reply "${t.name}"`, text: `${t.subject}\n${t.body}` })),
      ...papers.templates.map((t) => ({ from: `Your contract "${t.name}"`, text: t.body })),
    ];
  });
  const [pick, setPick] = React.useState<string | null>(null);
  // Kept while the sheet slides away, so it does not empty on the way down.
  const [up, setUp] = React.useState(false);
  const draft = useDraft<Rate>();
  const mine = own.list("rate");
  const saved = mine.find((r) => r.id === draft.form?.id);
  useUnsaved(draft.form, saved ?? (draft.form ? { ...draft.form, name: "", price: 0 } : draft.form));

  const all = [...SITE_RATES, ...mine.map(ownRate)];
  const odd = words.data && own.ready ? strays(words.data, all) : [];
  const site = SITE_RATES.find((r) => r.id === pick) ?? (phone ? undefined : SITE_RATES[0]);
  const typed = !!draft.form && JSON.stringify(draft.form) !== JSON.stringify(saved ?? { ...draft.form, name: "", price: 0 });

  const choose = (id: string) => {
    if (typed && draft.form!.id !== id) return own.say({ text: "Save or cancel the one that is open first." });
    const r = mine.find((x) => x.id === id);
    if (r) draft.open(r);
    else draft.close();
    setPick(id);
    setUp(true);
  };
  const add = () => {
    if (typed) return own.say({ text: "Save or cancel the one that is open first." });
    const r = blank();
    draft.open(r);
    setPick(r.id);
    setUp(true);
  };
  const close = () => {
    draft.close();
    setUp(false);
    setPick(null);
  };
  const f = draft.form;
  const ok = !!f && !!f.name.trim() && f.price > 0 && (f.deposit ?? 0) <= f.price;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f || !ok) return;
    const r = { ...f, name: f.name.trim() };
    const sent = own.save("rate", r, `${r.name} saved.`);
    draft.done(sent);
    // A save that fails brings the words back, and the place to see them in.
    void sent.then((went) => went || (setPick(r.id), setUp(true)));
    setUp(false);
    setPick(null);
  };

  const title = f ? saved?.name || "New private rate" : (site?.name ?? "");
  const body = f ? (
    <form onSubmit={save}>
      <OwnForm
        rate={f}
        set={draft.set}
        size={phone ? "lg" : "sm"}
        end={
          <FormEnd
            size={phone ? "lg" : "sm"}
            ok={ok && typed}
            cancel={close}
            drop={saved && (() => (void own.drop("rate", saved, `${saved.name} removed.`), close()))}
          />
        }
      />
      <Where r={ownRate(f)} />
    </form>
  ) : site ? (
    <SiteRate r={site} />
  ) : null;

  return (
    <Page title="Rates and contracts" meta="One place for every price">
      <style>{RATES_CSS}</style>
      {words.failed ? (
        <FailedRetry what="your saved replies, to check their prices" onRetry={words.retry} rows={1} />
      ) : odd.length ? (
        <Panel
          title={odd.length === 1 ? "1 number matches no rate" : `${odd.length} numbers match no rate`}
          end={<Button label="Open templates" variant="secondary" size={phone ? "lg" : "sm"} onClick={toTemplates} />}
        >
          <ul className="jgr-odd">
            {odd.map((o) => (
              <li key={o.from + o.said}>
                {o.from} says {o.said}.
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <div className="jgr" data-size={size}>
        <div className="jgr-lists">
          <Panel title="On the site" end="Anyone can see these">
            {GROUPS.map(([g, label]) => (
              <section key={g} aria-label={g}>
                <p className="jgr-g">{label}</p>
                {SITE_RATES.filter((r) => r.group === g).map((r) => (
                  <Row key={r.id} r={r} on={!phone && !f && site?.id === r.id} pick={() => choose(r.id)} />
                ))}
              </section>
            ))}
          </Panel>
          <Panel
            title="Only you"
            end={<Button label="Add a rate" variant="secondary" size={phone ? "lg" : "sm"} isDisabled={!own.ready} onClick={add} />}
          >
            <Text color="secondary">Kept locked on the desk. Never in the site&apos;s files, which are public.</Text>
            {own.failed ? (
              <FailedRetry what="your private rates" onRetry={own.retry} rows={2} />
            ) : !own.ready ? (
              <LoadingRows rows={2} />
            ) : mine.length ? (
              mine.map((r) => <Row key={r.id} r={ownRate(r)} on={!phone && f?.id === r.id} pick={() => choose(r.id)} />)
            ) : (
              <Text color="secondary">None yet. A half day, a full day or a year of usage would go here.</Text>
            )}
          </Panel>
        </div>
        {phone ? (
          <BottomSheet isOpen={up && !!body} onOpenChange={(o) => !o && close()} label={title} height="capped">
            <HStack gap={2} vAlign="center">
              <Heading level={2}>{title}</Heading>
            </HStack>
            {body}
          </BottomSheet>
        ) : (
          <div className="jgr-side">
            <Panel title={title}>{body}</Panel>
          </div>
        )}
      </div>
    </Page>
  );
}

const RATES_CSS = `
.jgr{display:grid;grid-template-columns:minmax(0,1fr) 400px;gap:14px;align-items:start}
.jgr[data-size=mid]{grid-template-columns:minmax(0,1fr) 340px}
.jgr[data-size=phone]{grid-template-columns:minmax(0,1fr)}
.jgr-lists{display:grid;gap:14px;min-width:0}
.jgr-side{position:sticky;top:0;min-width:0}
.jgr-g{margin:0;padding:12px 8px 4px;font-size:13px;color:var(--color-text-secondary)}
.jgr-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 14px;align-items:center;width:100%;min-height:56px;padding:8px;border:0;border-radius:12px;background:none;color:var(--color-text-primary);font:400 14px/1.4 var(--font-family-body);letter-spacing:0;text-align:start;cursor:pointer}
.jgr-row b{display:block;font-size:16px;font-weight:500;overflow-wrap:anywhere}.jgr-row small{display:block;font-size:13px;color:var(--color-text-secondary)}
.jgr-cost{text-align:end;font-variant-numeric:tabular-nums}
.jgr-row[aria-pressed=true]{background:light-dark(rgb(0 0 0/.12),rgb(255 255 255/.14))}
.jgr-row:focus-visible{outline:2px solid var(--color-accent);outline-offset:-2px}
@media (hover:hover){.jgr-row:not([aria-pressed=true]):hover{background:light-dark(rgb(0 0 0/.05),rgb(255 255 255/.07))}}
.jgr-big{margin:0;font:500 46px/1.1 var(--font-family-heading);letter-spacing:-.03em}
.jgr-h{margin:14px 0 2px;font:500 16px/1.4 var(--font-family-body);letter-spacing:0;color:var(--color-text-primary)}
.jgr-where{margin:0;font:400 14px/1.45 var(--font-family-body)}
.jgr-where>div{display:grid;grid-template-columns:126px minmax(0,1fr);gap:12px;padding:8px 0}
.jgr-where dt{color:var(--color-text-secondary)}.jgr-where dd{margin:0;color:var(--color-text-primary);overflow-wrap:anywhere}.jgr-where dd[data-no]{color:var(--color-text-secondary)}
.jgr-gets,.jgr-odd{margin:0;padding:0;list-style:none;display:grid;gap:4px;font:400 14px/1.45 var(--font-family-body);color:var(--color-text-primary)}
.jgr-form{display:grid;gap:12px}.jgr-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:start}
@media (prefers-reduced-motion:no-preference){.jgr-row{transition:background-color .16s}}`;
