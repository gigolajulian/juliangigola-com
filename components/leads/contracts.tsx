"use client";

/* ── Contracts ────────────────────────────────────────────────────
 * The second tab of Rates and contracts, from the mock Julian approved 2026-12-28. Who needs one now, every contract, and one
 * beside the list (a sheet on a phone): its lines, with the numbers a rate gave it, and its text as the client reads it.
 * A draft is written and filled here; sending stays on the lead's page. One that is out, signed, or edited by hand there is
 * only read here. The text is written again from its lines (lib/contracts/fields.ts), here as he types and on the server.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CardFace } from "@/components/leads/color";
import { Page } from "@/components/leads/lists";
import { FormEnd, Panel, useDraft, useOwn, useRead } from "@/components/leads/own";
import { FailedRetry, LoadingRows } from "@/components/leads/states";
import { adminCall } from "@/lib/admin/admin-call";
import type { ContractRow, ContractTemplate } from "@/lib/contracts/contract";
import {
  fillText,
  fromRate,
  has,
  missing,
  depositOver,
  moved,
  takeRate,
  partsOf,
  sameWords,
  UNSET,
  withFields,
  type ContractFields,
  type Filled,
  type Part,
} from "@/lib/contracts/fields";
import { dayLabel, now, shootDay, type Size } from "@/lib/leads/lead-desk";
import { listStage, shootTag, type LeadSummary } from "@/lib/leads/leads";
import { ownRate, SITE_RATES, siteRateOf, usd, type DeskRate } from "@/lib/leads/rates";
import { leadColor, stageColor } from "@/lib/leads/stage-color";
import { errorText } from "@/lib/utils";

const DAY = 86_400_000;
/** Days with no signature before a contract that is out reads as late. */
const LATE_DAYS = 5;
const FILTERS = ["All", "Not sent", "Out", "Signed"] as const;
const stateOf = (c: ContractRow) => (c.signedAt ? "Signed" : c.sentAt ? "Out" : "Not sent");
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const outFor = (c: ContractRow) => Math.floor((now() - Date.parse(c.sentAt!)) / DAY);
const isLate = (c: ContractRow) => !!c.sentAt && !c.signedAt && outFor(c) >= LATE_DAYS;
const badgeOf = (c: ContractRow): { label: string; variant: "success" | "error" | "blue" | "neutral" } =>
  c.signedAt
    ? { label: `Signed ${dayLabel(c.signedAt)}`, variant: "success" }
    : c.sentAt
      ? { label: `Sent ${dayLabel(c.sentAt)}`, variant: isLate(c) ? "error" : "blue" }
      : { label: `Written ${dayLabel(c.updatedAt)}`, variant: "neutral" };
/** Why it needs him, in a few words. */
function whyOf(c: ContractRow, l: LeadSummary) {
  if (c.signs) return `Signed ${c.signs}`;
  if (c.sentAt) return outFor(c) > 0 ? `Not signed, ${days(outFor(c))}` : "Not signed, sent today";
  const n = sameWords(c) ? missing(c.filled).length : 0;
  if (n) return `Not sent, ${n} to fill`;
  const day = shootDay(l);
  const left = day ? Math.ceil((Date.parse(day) - now()) / DAY) : 0;
  return left > 0 ? `Not sent, ${days(left)} left` : "Not sent";
}

/** A draft's lines while they are open. */
type Edit = ContractFields & { id: string };
/* eslint-disable @typescript-eslint/no-unused-vars -- the named keys are what is left out */
const editOf = (c: ContractRow): Edit | undefined => {
  if (c.sentAt || c.signedAt || !sameWords(c)) return undefined;
  const { body: _body, client: _client, today: _today, ...fields } = c.filled;
  return { id: c.id, ...fields };
};
const filledOf = (c: ContractRow, { id: _id, ...fields }: Edit): Filled => ({ ...c.filled!, ...fields });
/* eslint-enable @typescript-eslint/no-unused-vars */

const SHORT = 15;
/** The text on paper. A field is tinted by where its value comes from, and one with none says so. */
function Paper({ parts }: { parts: Part[] }) {
  const [full, setFull] = React.useState(false);
  // One paragraph a line; a field never holds a line break.
  const lines: Part[][] = [[]];
  for (const p of parts)
    p.text.split("\n").forEach((text, i) => {
      if (i) lines.push([]);
      if (text) lines.at(-1)!.push({ ...p, text });
    });
  const said = lines.filter((l) => l.length);
  return (
    <div className="jgk-paper">
      {(full ? said : said.slice(0, SHORT)).map((line, i) => (
        <p key={i} data-h={i === 0 ? "1" : /^\d+\. /.test(line[0].text) ? "2" : undefined}>
          {line.map((p, k) =>
            p.from ? (
              <mark key={k} data-from={p.from}>
                {p.text}
              </mark>
            ) : (
              p.text
            ),
          )}
        </p>
      ))}
      {said.length > SHORT ? (
        <button type="button" onClick={() => setFull(!full)}>
          {full ? "Show less" : "Read the whole text"}
        </button>
      ) : null}
    </div>
  );
}

/** One line of a contract: what it is, its value or the field for it, and where the value comes from. */
const Kv = ({ k, from, children }: { k: string; from?: string; children: React.ReactNode }) => (
  <div className="jgk-kv">
    <span>{k}</span>
    <div>{children}</div>
    {from ? <em data-rate={from === "From Rates" ? "" : undefined}>{from}</em> : null}
  </div>
);

/** The lines the numbers of a rate fill, and the ones he types. */
const RATE_LINES = [
  ["photos", "Photos", "photos", "How many, and how finished"],
  ["length", "Length", "length", "For example, 4 hours"],
  ["back", "Delivered in", "delivery", "For example, 2 weeks"],
] as const;
const TYPED = [
  ["date", "Date", "date", "For example, February 6, 2027"],
  ["location", "Location", "location", "Where the shoot is"],
  ["due", "Final payment", "due", "When the rest is due"],
  ["usage", "Usage", "usage", "What they may use the photos for"],
] as const;

function Lines({
  f,
  saved,
  body,
  rate,
  rates,
  set,
  size,
}: {
  f: ContractFields;
  /** As stored: a line shows its field by what is missing there, so it does not go away while he types. */
  saved: ContractFields;
  body: string;
  rate?: DeskRate;
  rates: DeskRate[];
  /** None: only read. */ set?: (f: ContractFields) => void;
  size: "sm" | "lg";
}) {
  const given = rate && fromRate(rate);
  const tag = (money?: boolean) =>
    f.terms === "booked" ? "As booked" : f.terms === "quoted" && money ? "As quoted" : given ? "From Rates" : undefined;
  const amount = (k: "fee" | "deposit", label: string) => {
    if (!has(body, k)) return null;
    const known = given?.[k] !== undefined || f.terms === "booked" || (k === "fee" && f.terms === "quoted");
    const hole = (f.rate === saved.rate && saved[k] === undefined) || (k === "deposit" && depositOver(saved));
    return set && (hole || !known) ? (
      <Kv k={label}>
        <NumberInput
          label={label}
          isLabelHidden
          size={size}
          min={0}
          step={1}
          placeholder="In dollars"
          value={f[k] ?? null}
          onChange={(v) => set({ ...f, [k]: v === null || v === undefined || (k === "fee" && !v) ? undefined : Math.round(v) })}
        />
      </Kv>
    ) : (
      <Kv k={label} from={f[k] === undefined ? undefined : tag(k === "fee")}>
        <b>{f[k] === undefined ? "Not set" : usd(f[k])}</b>
      </Kv>
    );
  };
  const text = (k: "photos" | "length" | "back" | "date" | "location" | "due" | "usage", label: string, hint: string, fixed: boolean) =>
    set && !fixed ? (
      <Kv key={k} k={label}>
        <TextInput
          label={label}
          isLabelHidden
          size={size}
          placeholder={hint}
          value={f[k] ?? ""}
          onChange={(v) => set({ ...f, [k]: v.slice(0, 200) || undefined })}
          autoComplete="off"
        />
      </Kv>
    ) : (
      <Kv key={k} k={label} from={fixed && f[k] ? tag() : undefined}>
        <b>{f[k] ?? "Not set"}</b>
      </Kv>
    );
  return (
    <div>
      <Kv k="Rate">
        {set ? (
          <Selector
            label="Rate"
            isLabelHidden
            size={size}
            value={rate ? rate.id : undefined}
            placeholder={f.name ?? "Pick one"}
            options={rates.map((r) => ({ value: r.id, label: r.name }))}
            onChange={(v) => {
              const r = rates.find((x) => x.id === v);
              if (r && r.id !== f.rate) set(takeRate(f, r, saved));
            }}
          />
        ) : (
          <b>{f.name ?? "None"}</b>
        )}
      </Kv>
      {set && rate?.group === "Only you" ? <p className="jgk-soft">The client reads this rate&apos;s name in the contract.</p> : null}
      {amount("fee", "Price")}
      {amount("deposit", "Deposit")}
      {RATE_LINES.map(([k, label, field, hint]) => (has(body, field) ? text(k, label, hint, !!given?.[k] && !!f[k]) : null))}
      {TYPED.map(([k, label, field, hint]) => (has(body, field) ? text(k, label, hint, false) : null))}
    </div>
  );
}

type Tpl = { id: string; body: string };
const NEW = "new";

export function ContractsDesk({
  leads,
  open,
  size,
  toRates,
}: {
  leads: LeadSummary[];
  open: (l: LeadSummary) => void;
  size: Size;
  toRates?: () => void;
}) {
  const phone = size === "phone";
  const field = phone ? "lg" : "sm";
  const {
    data: rows,
    setData: setRows,
    failed,
    retry,
  } = useRead(() => adminCall<{ contracts: ContractRow[] }>("/api/contract?all").then((o) => o.contracts));
  const papers = useRead(() => adminCall<{ templates: ContractTemplate[] }>("/api/contract?templates").then((o) => o.templates));
  const own = useOwn("rate");
  const rates = [...SITE_RATES.filter((r) => r.group === "Sessions"), ...own.list("rate").map((r) => ownRate(r))];
  const edits = React.useMemo(() => (rows ?? []).flatMap((c) => editOf(c) ?? []), [rows]);
  const draft = useDraft<Edit>({ rows: edits, key: "contract" });
  const paper = useDraft<Tpl>({ key: "contract-template" });
  const [pick, setPick] = React.useState<string | null>(null);
  const [up, setUp] = React.useState(false);
  const [show, setShow] = React.useState<(typeof FILTERS)[number]>("All");
  const [busy, setBusy] = React.useState(false);
  const [nudge, setNudge] = React.useState<string | null>(null);
  const [made, setMade] = React.useState<{ lead?: string; rate?: string; /** He picked the rate himself. */ mine?: boolean; why?: string }>(
    {},
  );

  /** He typed in one that can no longer change here: it left the list, went out, or was edited on the lead's page. */
  const stray = rows && draft.typed && !edits.some((e) => e.id === draft.form!.id) ? draft.form! : null;
  const typed = (draft.typed && !stray) || paper.typed;
  // What he is typing in stays open, wherever he came back from.
  const at = (draft.typed && !stray && draft.form!.id) || (paper.form && `tpl:${paper.form.id}`) || pick;
  const tpl = papers.data?.find((t) => `tpl:${t.id}` === at);
  const c = at === NEW || tpl ? undefined : (rows?.find((r) => r.id === at) ?? (phone ? undefined : rows?.[0]));
  const byId = new Map(leads.map((l) => [l.id, l]));
  const lead = c && byId.get(c.lead);

  const choose = (id: string) => {
    if (id === at && (!phone || up)) return;
    if (typed && id !== at) return own.say({ text: "Save or cancel the one that is open first." });
    if (!typed) {
      if (!stray) draft.close();
      paper.close();
    }
    setNudge(null);
    setMade({});
    setPick(id);
    setUp(true);
  };
  const close = () => {
    if (!stray) draft.close();
    paper.close();
    setMade({});
    setUp(false);
    if (at === NEW) setPick(null);
  };

  /** The button he pressed goes with its form, so the focus goes to what it was about. */
  const here = () => document.getElementById("con-side")?.focus({ preventScroll: true });

  /* ── saving ── */
  const put = (row: ContractRow) => setRows((all) => (all ?? []).map((r) => (r.id === row.id ? row : r)));
  /** Sends only the lines that changed; the words show at once and go back when it fails. */
  const send = async (was: ContractRow, next: Edit): Promise<boolean> => {
    const before = editOf(was)!;
    const changed = (Object.keys({ ...before, ...next }) as (keyof Edit)[]).filter((k) => k !== "id" && before[k] !== next[k]);
    const filled = filledOf(was, next);
    put({ ...was, filled, text: fillText(filled) });
    setBusy(true);
    try {
      put(
        (
          await adminCall<{ row: ContractRow }>("/api/contract", {
            method: "PATCH",
            body: JSON.stringify({ id: was.id, fields: Object.fromEntries(changed.map((k) => [k, next[k] ?? null])) }),
          })
        ).row,
      );
      return true;
    } catch (e) {
      put(was);
      own.notSaved(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = (next: Edit, text: string) => {
    const before = c && editOf(c);
    if (!before || busy || next.id !== c.id) return;
    const filled = filledOf(c, next);
    const sending = send(c, next);
    // Undo waits for the save it takes back. What he has typed since stays.
    own.say({ text, undo: () => (own.say(null), void sending.then((ok) => ok && send({ ...c, filled, text: fillText(filled) }, before))) });
    draft.done(sending, next);
    here();
  };
  const write = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!made.lead || !made.rate) return setMade({ ...made, why: made.lead ? "Pick a rate." : "Pick who it is for." });
    setBusy(true);
    try {
      const { row } = await adminCall<{ row: ContractRow }>("/api/contract", {
        method: "POST",
        body: JSON.stringify({ lead: made.lead, rate: made.rate, fresh: true }),
      });
      setRows((all) => [row, ...(all ?? []).filter((r) => r.id !== row.id)]);
      setMade({});
      setShow("All");
      setPick(row.id);
      here();
      own.say({ text: `Draft written for ${row.name}.` });
    } catch (e2) {
      setMade({ ...made, why: errorText(e2) });
    } finally {
      setBusy(false);
    }
  };
  const putPaper = (t: Tpl, text: string) => {
    const from = papers.data!.find((x) => x.id === t.id)!.body;
    const go = async (was: string, body: string) => {
      setBusy(true);
      try {
        // The newest list: the whole of it is what is stored, and Settings or another device may have changed it meanwhile.
        const { templates } = await adminCall<{ templates: ContractTemplate[] }>("/api/contract?templates");
        const now = templates.find((x) => x.id === t.id)?.body;
        if (now !== was) {
          papers.setData(templates);
          throw new Error(
            now === undefined ? "This template is gone." : "This template changed somewhere else meanwhile. Check it, then press again.",
          );
        }
        const o = await adminCall<{ templates: ContractTemplate[] }>("/api/contract", {
          method: "PUT",
          body: JSON.stringify({ templates: templates.map((x) => (x.id === t.id ? { ...x, body } : x)) }),
        });
        papers.setData(o.templates);
        return true;
      } catch (e) {
        own.notSaved(e);
        return false;
      } finally {
        setBusy(false);
      }
    };
    const sending = go(from, t.body);
    own.say({ text, undo: () => (own.say(null), void sending.then((ok) => ok && go(t.body, from))) });
    paper.done(sending);
    here();
  };
  const copy = (words: Promise<string>, text: string) =>
    void words
      .then((w) => navigator.clipboard.writeText(w))
      .then(
        () => own.say({ text }),
        (e: unknown) => own.say({ text: errorText(e), bad: true }),
      );

  /* ── one contract ── */
  const contract = (c: ContractRow) => {
    const edit = editOf(c);
    const typing = !!edit && draft.typed && draft.form!.id === c.id;
    const form = edit && (draft.form?.id === c.id ? draft.form : edit);
    const f = form ? filledOf(c, form) : sameWords(c) ? c.filled : undefined;
    const rate = rates.find((r) => r.id === f?.rate);
    const change = form && moved(form, rate, lead?.quote);
    const left = f ? missing(f) : [];
    const state = stateOf(c);
    const step = ["Not sent", "Out", "Signed"].indexOf(state);
    const over = !!f && depositOver(f);
    const ready = state === "Not sent" && !over && !UNSET.test(f ? fillText(f) : c.text) && !typing;
    const differs = f?.terms === "booked" && rate && (rate.price !== f.fee || (rate.photos && rate.photos !== f.photos));
    const day = lead && shootDay(lead);
    return (
      <form
        className="jgk"
        onSubmit={(e) => {
          e.preventDefault();
          if (typing) save(draft.form!, `${c.name}'s contract saved.`);
        }}
      >
        <ol className="jgk-steps" aria-label="How far it is">
          {["Written", "Sent", "Signed"].map((w, i) => (
            <li key={w} data-on={i <= step ? "" : undefined} aria-current={i === step ? "step" : undefined}>
              {w}
            </li>
          ))}
        </ol>
        {differs ? (
          <p className="jgk-note">
            Booked before the rate changed, so it keeps {f.fee === undefined ? "its price" : usd(f.fee)}
            {f.photos ? ` and ${f.photos}` : ""}.
          </p>
        ) : null}
        {change?.say && form!.kept !== change.say ? (
          <div className="jgk-note">
            <p>
              <b>The numbers changed since you wrote this.</b> Now: {change.say}.
            </p>
            <HStack gap={2} wrap="wrap">
              <Button
                label="Use the new numbers"
                variant="primary"
                size={field}
                isDisabled={busy}
                onClick={() => save({ ...change.next, id: c.id }, "The new numbers are in the contract.")}
              />
              <Button
                label="Keep it as written"
                variant="secondary"
                size={field}
                isDisabled={busy}
                onClick={() => save({ ...form!, kept: change.say }, "Kept as written.")}
              />
            </HStack>
          </div>
        ) : null}
        <HStack gap={2} wrap="wrap">
          {lead ? (
            <Button
              label={ready ? "Open lead to send" : "Open lead"}
              variant={ready ? "primary" : "secondary"}
              size={field}
              onClick={() => open(lead)}
            />
          ) : null}
          {state === "Out" ? (
            <>
              <Button
                label="Write a nudge"
                variant="secondary"
                size={field}
                aria-expanded={nudge !== null}
                onClick={() =>
                  setNudge(
                    nudge === null
                      ? `Hi ${c.name.split(" ")[0]}, your contract${day ? ` for ${dayLabel(day)}` : ""} is ready to sign. It takes about two minutes. Tell me if anything in it needs a change.`
                      : null,
                  )
                }
              />
              <Button
                label="Copy link"
                variant="ghost"
                size={field}
                onClick={() =>
                  copy(
                    adminCall<{ url: string }>(`/api/contract?link=${c.id}`).then((o) => o.url),
                    "Link copied.",
                  )
                }
              />
            </>
          ) : null}
          {state === "Signed" ? <Button label="Signed copy" variant="ghost" size={field} href={`/api/contract?copy=${c.id}`} /> : null}
          {toRates && rate ? <Button label="See rates" variant="ghost" size={field} onClick={toRates} /> : null}
        </HStack>
        {nudge !== null && state === "Out" ? (
          <div className="jgk-note">
            <TextArea label="Nudge" description="Nothing sends from here." value={nudge} onChange={setNudge} rows={4} />
            <Button label="Copy words" variant="secondary" size={field} onClick={() => copy(Promise.resolve(nudge), "Copied.")} />
          </div>
        ) : null}
        {state === "Not sent" ? (
          <p className="jgk-soft" role="status">
            {!lead
              ? "Their lead is not on the desk any more, so this one stays as it is."
              : !f
                ? UNSET.test(c.text)
                  ? 'Some lines still say "to be set". Fill them on the lead\'s page.'
                  : "You edited these words by hand. Change them on the lead's page."
                : left.length
                  ? `To fill before it can go out: ${left.join(", ")}.`
                  : over
                    ? "The deposit is more than the price. Change one of them before it goes out."
                    : UNSET.test(fillText(f))
                      ? 'Some lines of the template still say "to be set". Fill them on the lead\'s page.'
                      : "Every line is filled. Sending stays on the lead's page."}
          </p>
        ) : null}
        {f ? (
          <Lines
            f={form ?? f}
            body={f.body}
            rate={rate}
            rates={rates}
            size={field}
            saved={edit ?? f}
            set={form && !stray ? (x) => draft.set({ ...x, id: c.id }) : undefined}
          />
        ) : null}
        {typing ? (
          <div className="jgk-end">
            {draft.why ? (
              <p className="jgk-why" role="alert">
                {draft.why}
              </p>
            ) : null}
            <FormEnd size={field} ok={!busy} cancel={() => (draft.close(), here())} />
          </div>
        ) : null}
        <Paper key={c.id} parts={f ? partsOf(f.body, f) : [{ text: c.text }]} />
      </form>
    );
  };

  const taken = new Set((rows ?? []).filter((r) => !r.signedAt).map((r) => r.lead));
  const people = leads.filter((l) => l.id && !taken.has(l.id) && !l.trashedAt && !l.archivedAt && !l.outcome);
  const newForm = (
    <form className="jgk" onSubmit={(e) => void write(e)}>
      <Selector
        label="Who for"
        size={field}
        hasSearch
        placeholder="Pick a lead"
        value={made.lead}
        options={people.map((l) => ({ value: l.id!, label: l.name || l.email }))}
        onChange={(v) =>
          setMade({ lead: v ?? undefined, rate: made.mine ? made.rate : siteRateOf(byId.get(v ?? "")?.kind)?.id, mine: made.mine })
        }
      />
      <Selector
        label="Rate"
        size={field}
        placeholder="Pick a rate"
        value={made.rate}
        options={rates.map((r) => ({ value: r.id, label: `${r.name}, ${r.price === null ? "by quote" : usd(r.price)}` }))}
        onChange={(v) => setMade({ ...made, rate: v ?? undefined, mine: !!v, why: undefined })}
      />
      <p className="jgk-soft">
        The price, deposit, photo count and delivery time come from the rate. A price you quoted them, or what they booked, comes first. You
        add the rest.
      </p>
      {made.why ? (
        <p className="jgk-why" role="alert">
          {made.why}
        </p>
      ) : null}
      <HStack gap={2}>
        <Button label="Write the draft" variant="primary" size={field} type="submit" isDisabled={busy} />
        <Button label="Cancel" variant="ghost" size={field} onClick={close} />
      </HStack>
    </form>
  );

  const template = (t: ContractTemplate) => {
    const f = paper.form;
    const better = withFields(t.body);
    return (
      <form
        className="jgk"
        onSubmit={(e) => {
          e.preventDefault();
          if (f && paper.typed && f.body.trim()) putPaper(f, "Template saved. New contracts use it.");
        }}
      >
        <p className="jgk-soft">The numbers fill themselves in. Contracts already written keep their own text.</p>
        {!f && better !== t.body ? (
          <div className="jgk-note">
            <p>
              <b>This template leaves lines &ldquo;to be set&rdquo; that can fill in.</b> The session, photos, length, delivery, location
              and final payment.
            </p>
            <Button
              label="Fill them in"
              variant="primary"
              size={field}
              isDisabled={busy}
              onClick={() => putPaper({ id: t.id, body: better }, "The template fills those lines now.")}
            />
          </div>
        ) : null}
        {f ? (
          <>
            <TextArea
              label="Template text"
              value={f.body}
              onChange={(v) => paper.set({ ...f, body: v })}
              rows={phone ? 14 : 22}
              hasSpellCheck={false}
            />
            {paper.why ? (
              <p className="jgk-why" role="alert">
                {paper.why}
              </p>
            ) : null}
            <FormEnd size={field} ok={!!f.body.trim() && paper.typed && !busy} cancel={() => (paper.close(), here())} />
          </>
        ) : (
          <>
            <p className="jgk-key">
              <span data-from="rate">From Rates</span>
              <span data-from="lead">From the lead, or typed by you</span>
            </p>
            <HStack gap={2}>
              <Button
                label="Edit text"
                variant="secondary"
                size={field}
                isDisabled={busy}
                onClick={() => paper.open({ id: t.id, body: t.body })}
              />
            </HStack>
            <Paper key={t.id} parts={partsOf(t.body)} />
          </>
        )}
      </form>
    );
  };

  /* ── the page ── */
  const count = (s: string) => (rows ?? []).filter((r) => s === "All" || stateOf(r) === s).length;
  const need = (rows ?? []).flatMap((r) => {
    const l = byId.get(r.lead);
    return l && !r.signedAt ? [{ r, l }] : [];
  });
  const list = (rows ?? []).filter((r) => show === "All" || stateOf(r) === show);
  const title = at === NEW ? "New contract" : tpl ? tpl.name : c ? c.name || "No name yet" : "";
  const body = at === NEW ? newForm : tpl ? template(tpl) : c ? contract(c) : null;
  const end = c && at !== NEW && !tpl ? <Badge {...badgeOf(c)} /> : undefined;
  return (
    <Page
      title="Rates and contracts"
      meta={
        rows
          ? `${count("Out") ? `${count("Out")} waiting for a signature` : "None waiting for a signature"}, ${count("Not sent")} not sent`
          : "Contracts"
      }
    >
      <style>{CONTRACTS_CSS}</style>
      {failed ? (
        <FailedRetry what="your contracts" onRetry={retry} rows={4} />
      ) : !rows ? (
        <LoadingRows rows={4} />
      ) : (
        <>
          {stray ? (
            <section aria-label="Not saved" className="jgk jgk-note jgk-stray">
              <p>
                <b>What you typed in {rows.find((r) => r.id === stray.id)?.name || "a contract"} is not saved.</b> It can no longer change
                here: it went out, was edited on the lead&apos;s page, or left the list.
              </p>
              <ul>
                {(["fee", "deposit", ...RATE_LINES.map(([k]) => k), ...TYPED.map(([k]) => k)] as const)
                  .filter((k) => stray[k] !== undefined && stray[k] !== draft.from?.[k])
                  .map((k) => (
                    <li key={k}>{typeof stray[k] === "number" ? usd(stray[k]) : stray[k]}</li>
                  ))}
              </ul>
              <Button label="Drop these words" variant="secondary" size={field} onClick={() => draft.close()} />
            </section>
          ) : null}
          {need.length ? (
            <section aria-label="Needs you" className="jgk-need">
              <Heading level={2}>Needs you</Heading>
              <div className="jgc-wall">
                {need.map(({ r, l }, i) => (
                  <div
                    key={r.id}
                    className="jgc"
                    style={
                      {
                        "--s": isLate(r) ? leadColor(l, now(), true) : stageColor(listStage(l)),
                        "--i": Math.min(i, 14),
                      } as React.CSSProperties
                    }
                  >
                    <button type="button" className="jgc-face" data-tilt="" onClick={() => choose(r.id)}>
                      <CardFace l={l} tag={stateOf(r)} late={isLate(r)} reason={whyOf(r, l)} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
          <div className="jgk-cols" data-size={size}>
            <div className="jgk-lists">
              <Panel
                title="All contracts"
                end={<Button label="New contract" variant="secondary" size={field} onClick={() => choose(NEW)} />}
              >
                {rows.length ? (
                  <div className="jgk-seg">
                    <SegmentedControl label="Show" value={show} onChange={(v) => setShow(v as typeof show)}>
                      {FILTERS.map((s) => (
                        <SegmentedControlItem key={s} value={s} label={`${s} ${count(s)}`} />
                      ))}
                    </SegmentedControl>
                  </div>
                ) : null}
                {list.map((r) => {
                  const l = byId.get(r.lead);
                  const day = l && shootDay(l);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      className="jgk-row"
                      aria-pressed={!phone && r.id === c?.id}
                      aria-labelledby={`con-${r.id}`}
                      aria-describedby={`con-${r.id}-s`}
                      onClick={() => choose(r.id)}
                    >
                      <span>
                        <b id={`con-${r.id}`}>{r.name || "No name yet"}</b>
                        <small id={`con-${r.id}-s`}>
                          {r.filled?.name ?? shootTag(l?.kind) ?? "Contract"}, {day ? dayLabel(day) : "no date yet"}
                        </small>
                      </span>
                      <span className="jgk-end2">
                        {sameWords(r) && r.filled.fee ? <b>{usd(r.filled.fee)}</b> : null}
                        <Badge {...badgeOf(r)} />
                      </span>
                    </button>
                  );
                })}
                {list.length ? null : (
                  <Text color="secondary">
                    {rows.length
                      ? "Nothing here."
                      : "No contracts yet. A new one takes its numbers from a rate, and you send it from the lead's page."}
                  </Text>
                )}
              </Panel>
              <Panel title={papers.data && papers.data.length > 1 ? "Templates" : "Template"}>
                {papers.failed ? (
                  <FailedRetry what="your contract templates" onRetry={papers.retry} rows={1} />
                ) : (
                  (papers.data ?? []).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="jgk-row"
                      aria-pressed={!phone && t === tpl}
                      onClick={() => choose(`tpl:${t.id}`)}
                    >
                      <span>
                        <b>{t.name}</b>
                        <small>{t === papers.data![0] ? "Every new contract starts from this" : "Pick it on the lead's page"}</small>
                      </span>
                    </button>
                  ))
                )}
              </Panel>
            </div>
            {phone ? (
              <BottomSheet
                isOpen={(up || typed || !!paper.form) && !!body}
                onOpenChange={(o) => !o && (!typed || window.confirm("Close it? What you typed is not saved and will be lost.")) && close()}
                label={title}
                height="tall"
              >
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Heading level={2}>{title}</Heading>
                  {end}
                </HStack>
                <div id="con-side" tabIndex={-1} role="group" aria-label={title}>
                  {body}
                </div>
              </BottomSheet>
            ) : body ? (
              <div className="jgk-side" id="con-side" tabIndex={-1} role="group" aria-label={title}>
                <Panel title={title} end={end}>
                  {body}
                </Panel>
              </div>
            ) : null}
          </div>
        </>
      )}
    </Page>
  );
}

const VEIL = "var(--veil,light-dark(rgb(0 0 0/.05),rgb(255 255 255/.07)))";
const CONTRACTS_CSS = `
.jgk-need{margin-bottom:22px}.jgk-need .jgc-wall{margin-top:10px;grid-template-columns:repeat(auto-fill,minmax(200px,236px))}
.jgk-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.35fr);gap:14px;align-items:start}
.jgk-cols[data-size=phone]{grid-template-columns:minmax(0,1fr)}
.jgk-side{position:sticky;top:0;min-width:0;max-height:calc(100dvh - 157px);overflow-y:auto;scrollbar-width:thin;border-radius:20px}.jgk-cols [role=group][tabindex]{outline:0}
.jgk-lists{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;min-width:0}.jgk-seg{max-width:100%;overflow-x:auto;scrollbar-width:none}
.jgk-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 14px;align-items:center;width:100%;min-height:56px;padding:8px;border:0;border-radius:12px;background:none;color:var(--color-text-primary);font:400 14px/1.4 var(--font-family-body);letter-spacing:0;text-align:start;cursor:pointer}
.jgk-row b{display:block;font-size:16px;font-weight:500;overflow-wrap:anywhere}.jgk-row small{display:block;font-size:13px;color:var(--color-text-secondary)}
.jgk-end2{display:grid;gap:4px;justify-items:end;font-variant-numeric:tabular-nums}
.jgk-row[aria-pressed=true]{background:light-dark(rgb(0 0 0/.12),rgb(255 255 255/.14))}.jgk-row:focus-visible{outline:2px solid var(--color-accent);outline-offset:-2px}
@media (hover:hover){.jgk-row:not([aria-pressed=true]):hover{background:light-dark(rgb(0 0 0/.05),rgb(255 255 255/.07))}}
.jgk{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;font:400 14px/1.5 var(--font-family-body);letter-spacing:0;color:var(--color-text-primary)}.jgk p{margin:0}.jgk b{font-weight:500}
.jgk-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:0;padding:0;list-style:none;font-size:13px;color:var(--color-text-secondary)}
.jgk-steps li::before{content:"";display:block;height:4px;margin-bottom:7px;border-radius:9px;background:light-dark(rgb(0 0 0/.14),rgb(255 255 255/.16))}.jgk-steps [data-on]{color:var(--color-text-primary)}.jgk-steps [data-on]::before{background:var(--color-text-primary)}
.jgk-note{display:grid;gap:10px;justify-items:start;padding:12px 14px;border-radius:12px;background:${VEIL};color:var(--color-text-secondary)}.jgk-note b{color:var(--color-text-primary)}.jgk p.jgk-note{display:block}.jgk-note>:has(textarea){width:100%}
.jgk-stray{margin-bottom:18px}.jgk-stray ul{margin:0;padding-left:18px}
.jgk-soft{color:var(--color-text-secondary)}.jgk-why{font-weight:500}.jgk-end{display:grid;gap:8px}
.jgk-kv{display:grid;grid-template-columns:104px minmax(0,1fr) auto;gap:2px 12px;align-items:center;min-height:44px;padding-block:4px}.jgk-kv>span{color:var(--color-text-secondary)}.jgk-kv>div{min-width:0;overflow-wrap:anywhere}
.jgk-kv em{font-style:normal;font-size:13px;color:var(--color-text-secondary)}.jgk-kv em[data-rate]{color:var(--color-text-accent)}
.jgk-key{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:13px;color:var(--color-text-secondary)}.jgk-key span::before{content:"";display:inline-block;width:12px;height:12px;margin-right:7px;border-radius:4px;vertical-align:-1px;background:#cfccc4}.jgk-key [data-from=rate]::before{background:oklch(.8 .09 160)}
.jgk-paper{padding:clamp(18px,3cqw,32px);border-radius:16px;background:#f7f5f0;color:#161616;font-size:15px;line-height:1.55}.jgk-paper p{color:inherit;font-size:inherit;max-width:70ch;margin:0 0 8px;overflow-wrap:anywhere}.jgk-paper [data-h]{font-weight:500}.jgk-paper [data-h="1"]{font-size:20px;letter-spacing:-.01em}.jgk-paper [data-h="2"]{margin-top:16px}
.jgk-paper mark{padding:1px 5px;border-radius:5px;color:inherit;background:#dfdcd4;box-decoration-break:clone;-webkit-box-decoration-break:clone}.jgk-paper mark[data-from=rate]{background:oklch(.87 .07 160)}.jgk-paper mark[data-from=unset]{background:#f3c9c1;color:#6d150c}
.jgk-paper button{min-height:44px;margin-top:8px;padding:0 16px;border:0;border-radius:11px;background:rgb(0 0 0/.09);color:#161616;font:500 14px/1 var(--font-family-body);cursor:pointer}.jgk-paper button:focus-visible{outline:2px solid #161616;outline-offset:2px}
@media (prefers-reduced-motion:no-preference){.jgk-row{transition:background-color .16s}}
@media (max-width:760px){.jgk-need .jgc-wall{grid-template-columns:repeat(2,minmax(0,1fr))}.jgk-kv{grid-template-columns:96px minmax(0,1fr)}.jgk-kv em{grid-column:2}}`;
