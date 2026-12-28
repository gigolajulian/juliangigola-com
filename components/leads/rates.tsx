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
import { adminCall } from "@/lib/admin/admin-call";
import type { ContractTemplate } from "@/lib/contracts/contract";
import { deskCall, type Size } from "@/lib/leads/lead-desk";
import type { Template } from "@/lib/leads/lead-crm";
import { forDrafts, type Rate } from "@/lib/leads/own";
import { FAR_MILES, fineId, FREE_MILES, ownRate, PLACES, SITE_RATES, strays, usd, type DeskRate, type Words } from "@/lib/leads/rates";

const GROUPS: [DeskRate["group"], string][] = [
  ["Sessions", "Sessions"],
  ["Extras", "Extras. They go on the balance, never the deposit"],
  ["Travel", `Travel. Free to ${FREE_MILES} miles, quoted past ${FAR_MILES}`],
];
const cost = (r: DeskRate) => (r.price === null ? "By quote" : usd(r.price));

function Row({ r, on, pick }: { r: DeskRate; on: boolean; pick: () => void }) {
  return (
    <button type="button" id={`rate-${r.id}`} className="jgr-row" aria-pressed={on} onClick={pick}>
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

function OwnForm({
  rate,
  set,
  size,
  focus,
  end,
}: {
  rate: Rate;
  set: (r: Rate) => void;
  size: "sm" | "lg";
  focus: boolean;
  end: React.ReactNode;
}) {
  const over = !!rate.deposit && !!rate.price && rate.deposit > rate.price;
  const text = (k: "photos" | "length" | "back") => (v: string) => set({ ...rate, [k]: v.slice(0, 60) || undefined });
  return (
    <div className="jgr-form">
      <TextInput label="Name" size={size} hasAutoFocus={focus} value={rate.name} onChange={(v) => set({ ...rate, name: v.slice(0, 60) })} />
      <div className="jgr-two">
        <NumberInput
          label="Price, $"
          size={size}
          min={0}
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
        description="Off, no draft is given it."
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
  const own = useOwn("rate", "setting");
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
  const [up, setUp] = React.useState(false);
  /** The private rate the sheet still shows while it slides away. */
  const [last, setLast] = React.useState<Rate | null>(null);
  /** Save was pressed on a form that cannot be saved: say why. */
  const [tried, setTried] = React.useState(false);
  const mine = own.list("rate");
  const draft = useDraft<Rate>({ rows: mine, key: "rate" });
  const { form: f, typed } = draft;
  const open = !!f || up;
  const shown = f ?? (phone && !open ? last : null);
  const saved = mine.find((r) => r.id === shown?.id);

  const given = new Set(forDrafts(mine).map((r) => r.id));
  const all = [...SITE_RATES, ...mine.map((r) => ownRate(r))];
  const fine = new Set(own.list("setting").map((s) => s.id));
  const odd = words.data && own.ready ? strays(words.data, all).filter((o) => !fine.has(fineId(o))) : [];
  const site = SITE_RATES.find((r) => r.id === pick) ?? (phone ? undefined : SITE_RATES[0]);

  const show = (id: string, r?: Rate) => {
    setLast(null);
    setTried(false);
    if (r) draft.open(r);
    else draft.close();
    setPick(id);
    setUp(!r);
  };
  const choose = (id: string) => {
    if (f?.id === id) return;
    if (typed) return own.say({ text: "Save or cancel the one that is open first." });
    show(
      id,
      mine.find((x) => x.id === id),
    );
  };
  const add = () => {
    if (typed) return own.say({ text: "Save or cancel the one that is open first." });
    const r = blank();
    show(r.id, r);
  };
  const close = () => {
    // The panel beside the list goes with its form, so what he pressed in it hands the focus back. A sheet does that itself.
    if (!phone) document.getElementById(saved ? `rate-${saved.id}` : "rate-add")?.focus();
    setLast(f);
    draft.close();
    setUp(false);
    if (!phone) setPick(null);
  };
  const remove = (r: Rate) => {
    void own.drop("rate", r, `${r.name} removed.`);
    close();
    if (!phone) document.getElementById("rate-add")?.focus();
  };
  const wrong = !f?.name.trim()
    ? "The rate needs a name."
    : f.price <= 0
      ? "Type a price above zero."
      : (f.deposit ?? 0) > f.price
        ? "The deposit is more than the price."
        : "";
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f) return;
    if (!typed && saved) return phone ? close() : undefined;
    if (wrong) return setTried(true);
    const r = { ...f, name: f.name.trim() };
    setLast(r);
    setTried(false);
    draft.done(own.save("rate", r, `${r.name} saved.`), phone ? undefined : r);
  };

  const title = shown ? saved?.name || (f ? "New private rate" : shown.name) : (site?.name ?? "");
  const why = tried && wrong ? wrong : draft.why;
  const body = shown ? (
    <form onSubmit={save} noValidate>
      <OwnForm
        rate={shown}
        set={draft.set}
        size={phone ? "lg" : "sm"}
        focus={!saved && !phone}
        end={
          <>
            {why ? (
              <p className="jgr-why" role="alert">
                {why}
              </p>
            ) : null}
            <FormEnd size={phone ? "lg" : "sm"} ok cancel={close} drop={saved && (() => remove(saved))} />
          </>
        }
      />
      <Where r={ownRate(shown, !saved?.reply || given.has(saved.id))} />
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
                <span>
                  {o.from} says {o.said}.
                </span>
                <Button
                  label="Fine as is"
                  variant="ghost"
                  size={phone ? "lg" : "sm"}
                  onClick={() =>
                    void own.save(
                      "setting",
                      { id: fineId(o), at: new Date().toISOString(), value: 1 },
                      `${o.said} is not named again there.`,
                    )
                  }
                />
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
            end={
              <Button
                id="rate-add"
                label="Add a rate"
                variant="secondary"
                size={phone ? "lg" : "sm"}
                isDisabled={!own.ready}
                onClick={add}
              />
            }
          >
            <Text color="secondary">Kept locked on the desk. Never in the site&apos;s files, which are public.</Text>
            {own.failed ? (
              <FailedRetry what="your private rates" onRetry={own.retry} rows={2} />
            ) : !own.ready ? (
              <LoadingRows rows={2} />
            ) : mine.length ? (
              mine.map((r) => <Row key={r.id} r={ownRate(r, given.has(r.id))} on={!phone && f?.id === r.id} pick={() => choose(r.id)} />)
            ) : (
              <Text color="secondary">None yet. A half day, a full day or a year of usage would go here.</Text>
            )}
          </Panel>
        </div>
        {phone ? (
          <BottomSheet
            isOpen={open && !!body}
            onOpenChange={(o) => !o && (!typed || window.confirm("Close it? What you typed is not saved and will be lost.")) && close()}
            label={title}
            height="capped"
          >
            <HStack gap={2} vAlign="center">
              <Heading level={2}>{title}</Heading>
            </HStack>
            {body}
          </BottomSheet>
        ) : (
          <div className="jgr-side" key={f?.id ?? site?.id}>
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
.jgr-side{position:sticky;top:0;min-width:0;max-height:calc(100dvh - 157px);overflow-y:auto;scrollbar-width:thin;border-radius:20px}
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
.jgr-odd li{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center;justify-content:space-between}.jgr-why{margin:0;font:500 14px/1.45 var(--font-family-body);color:var(--color-text-primary)}
.jgr-form{display:grid;gap:12px}.jgr-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:start}
@media (prefers-reduced-motion:no-preference){.jgr-row{transition:background-color .16s}}`;
