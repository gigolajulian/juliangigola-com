"use client";

/* ── Request deposit, on a lead's Money panel ─────────────────────
 * From the mock Julian approved 2026-12-31 ("Custom deposits"): an amount (half the quote by default, 30%, whole or
 * custom), what it is for, and up to four short lines of what it covers. Create link makes the ask
 * (`app/api/leads/asks`) and shows its pay link to copy or put in a Gmail draft. Paid, the webhook moves the lead
 * to Confirmed and the deposit comes off the invoice. A drawer on a computer, a bottom sheet on an iPhone.
 * ─────────────────────────────────────────────────────────────── */

import { mailable } from "@/lib/leads/lead-crm";
import * as React from "react";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Drawer } from "@astryxdesign/core/Drawer";
import { Layout, LayoutContent, LayoutFooter, LayoutHeader, VStack, HStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { askState, MAX_COVERS, payUrl, type DepositAsk } from "@/lib/leads/deposit-ask";
import { subtotal, usd } from "@/lib/leads/invoice";
import { dayLabel, deskCall, ymdPT } from "@/lib/leads/lead-desk";
import { adminCall } from "@/lib/admin/admin-call";
import { errorText } from "@/lib/utils";
import type { Lead } from "@/lib/leads/leads";

const PICKS: [string, number][] = [["Half", 0.5], ["30%", 0.3], ["Whole", 1]];
const cents = (n: number) => Math.round(n * 100) / 100;
const untilLabel = (ymd: string) => dayLabel(`${ymd}T12:00:00`);

/** The quote the ask comes from: the newest one not replaced, its total and number. */
function quoteOf(lead: Lead) {
  const q = [...(lead.quotes ?? [])].reverse().find((x) => !x.replacedBy && !x.canceledAt);
  return q ? { no: q.no, total: subtotal(q.lines), covers: q.lines.map((l) => l.desc).filter(Boolean).slice(0, 3) } : lead.quote ? { no: undefined, total: lead.quote, covers: [] } : null;
}

/** The Gmail draft's words, in his voice; his signature is added by the draft route. */
export function askMail(lead: Lead, a: DepositAsk, url: string) {
  const first = lead.name.split(/\s+/)[0] || lead.name;
  return [
    `Hi ${first},`,
    "",
    `Here's the link to pay the ${/^deposit\b/i.test(a.for) ? "d" + a.for.slice(1) : a.for}.`,
    ...(a.covers.length ? ["", "What it covers:", ...a.covers.map((c) => `- ${c}`)] : []),
    "",
    `Deposit today: ${usd(a.amount)}`,
    ...(a.rest ? [`Due after the shoot: ${usd(a.rest)}`] : []),
    "",
    `Pay the deposit: ${url}`,
    "",
    `The link is open until ${untilLabel(a.until)}. Card, Apple Pay or Google Pay, through Stripe.`,
  ].join("\n");
}

export const ASK_CSS = `
.jga-amt{display:flex;align-items:baseline;justify-content:center;gap:4px;padding:8px 0 0}
.jga-amt span{font-size:26px;color:var(--color-text-secondary)}
.jga-amt input{all:unset;width:6.2ch;font:500 56px/1 var(--font-family-body);letter-spacing:-.04em;font-variant-numeric:tabular-nums}
.jga-amt input:focus-visible{outline:2px solid var(--color-accent);outline-offset:4px;border-radius:6px}
.jga-picks{display:flex;flex-wrap:wrap;justify-content:center;gap:6px}
.jga-picks button{min-height:44px;padding:0 14px;border:0;border-radius:99px;background:var(--color-background-muted);color:var(--color-text-secondary);font:400 14px/1 var(--font-family-body);cursor:pointer}
.jga-picks button[aria-pressed=true]{background:var(--color-text-primary);color:light-dark(#fff,#111)}
.jga-of{text-align:center}
.jga-copy{all:unset;cursor:pointer;display:inline-flex;align-items:center;min-height:44px;text-decoration:underline;text-underline-offset:3px}
.jga-row{display:inline-flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;column-gap:12px}
.jga-copy:focus-visible{outline:2px solid var(--color-accent);outline-offset:2px;border-radius:4px}
.jga-link{display:block;padding:10px 12px;border-radius:12px;background:var(--color-background-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}
`;

function AskForm({ lead, id, take, close }: { lead: Lead; id: string; take: (l: Lead) => void; close: () => void }) {
  const q = React.useMemo(() => quoteOf(lead), [lead]);
  const [pick, setPick] = React.useState<number>(q ? 0.5 : 0);
  const [amount, setAmount] = React.useState(q ? cents(q.total / 2).toFixed(2) : "");
  const [what, setWhat] = React.useState(lead.shootOn ? `Deposit to hold ${dayLabel(`${lead.shootOn.slice(0, 10)}T12:00:00`)}` : "Deposit to hold your date");
  const [covers, setCovers] = React.useState((q?.covers ?? []).join("\n"));
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [made, setMade] = React.useState<DepositAsk | null>(null);
  const value = Number(amount.replace(/[^0-9.]/g, "")) || 0;
  const rest = q && value < q.total ? cents(q.total - value) : undefined;

  const create = async () => {
    setBusy(true);
    setNote(null);
    try {
      const body = { lead: id, amount: value, for: what, covers: covers.split("\n"), quote: q?.no, rest };
      const { lead: after } = await deskCall<{ lead: Lead }>({ path: "/asks", method: "POST", body: JSON.stringify(body) });
      take(after);
      setMade(after.asks!.at(-1)!);
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (made) return <Made lead={lead} id={id} a={made} close={close} />;
  return (
    <Layout
      header={
        <LayoutHeader>
          <Heading level={2}>Request deposit</Heading>
        </LayoutHeader>
      }
      content={
        <LayoutContent>
          <style>{ASK_CSS}</style>
          <VStack gap={4}>
            <label className="jga-amt">
              <span aria-hidden="true">$</span>
              <input
                inputMode="decimal"
                aria-label="Amount"
                value={amount}
                onChange={(e) => (setAmount(e.target.value), setPick(0))}
                onFocus={(e) => e.target.select()}
              />
            </label>
            {q ? (
              <>
                <div className="jga-picks" role="group" aria-label="Amount">
                  {PICKS.map(([label, p]) => (
                    <button key={label} type="button" aria-pressed={pick === p} onClick={() => (setPick(p), setAmount(cents(q.total * p).toFixed(2)))}>
                      {label}
                    </button>
                  ))}
                  <button type="button" aria-pressed={pick === 0} onClick={() => (setPick(0), setAmount(""))}>
                    Custom
                  </button>
                </div>
                <Text type="body" size="sm" color="secondary" className="jga-of">
                  {value > q.total ? `More than the quote, ${usd(q.total)}` : `${Math.round((value / q.total) * 100)}% of ${q.no ? `quote ${q.no}` : "the quote"}, ${usd(q.total)}`}
                </Text>
              </>
            ) : null}
            <TextInput label="What it's for" description="The client sees this on Stripe and in the email." value={what} onChange={setWhat} />
            <TextArea
              label="What it covers"
              description={`Up to ${MAX_COVERS} short lines, one per line.`}
              value={covers}
              onChange={setCovers}
              rows={3}
            />
            <Text type="body" size="sm" color="secondary">
              Paid, the lead moves to Confirmed and the deposit comes off the invoice. The link stays open 7 days.
            </Text>
            {note ? (
              <Text type="body" size="sm" color="secondary" role="alert">
                {note}
              </Text>
            ) : null}
          </VStack>
        </LayoutContent>
      }
      footer={
        <LayoutFooter>
          <HStack gap={2} hAlign="end">
            <Button label="Cancel" onClick={close} />
            <Button label={busy ? "Creating" : "Create link"} variant="primary" isDisabled={busy || value < 1 || !what.trim()} onClick={create} />
          </HStack>
        </LayoutFooter>
      }
    />
  );
}

function Made({ lead, id, a, close }: { lead: Lead; id: string; a: DepositAsk; close: () => void }) {
  const url = payUrl(id, a.id);
  const [copied, setCopied] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const copy = () =>
    navigator.clipboard.writeText(url).then(
      () => (setCopied(true), setTimeout(() => setCopied(false), 1400)),
      () => setNote("Copy failed. Select the link and copy it."),
    );
  const draft = async () => {
    setBusy(true);
    try {
      await adminCall("/api/leads/draft", { method: "POST", body: JSON.stringify({ to: lead.email, subject: a.for, text: askMail(lead, a, url) }) });
      setNote("Draft made in Gmail. Nothing is sent.");
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Layout
      header={
        <LayoutHeader>
          <Heading level={2}>Link ready</Heading>
        </LayoutHeader>
      }
      content={
        <LayoutContent>
          <style>{ASK_CSS}</style>
          <VStack gap={3}>
            <Text type="body">
              {usd(a.amount)} for “{a.for}”. Open until {untilLabel(a.until)}.
            </Text>
            <span className="jga-link">{url}</span>
            {note ? (
              <Text type="body" size="sm" color="secondary" role="status">
                {note}
              </Text>
            ) : null}
          </VStack>
        </LayoutContent>
      }
      footer={
        <LayoutFooter>
          <HStack gap={2} hAlign="end" wrap="wrap">
            <Button label="Done" onClick={close} />
            {mailable(lead.email) ? <Button label={busy ? "Drafting" : "Put in a draft"} isDisabled={busy} onClick={draft} /> : null}
            <Button label={copied ? "Copied" : "Copy link"} variant="primary" onClick={copy} />
          </HStack>
        </LayoutFooter>
      }
    />
  );
}

/** The lead's asks as rows under Money, and Request deposit. */
export function Asks({ lead, id, take, sheet }: { lead: Lead; id: string; take: (l: Lead) => void; sheet: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [copied, setCopied] = React.useState<string | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  const today = ymdPT();
  // Takes a link back: the client's page closes, and a Stripe tab already open runs out within the hour.
  const takeBack = (a: DepositAsk) =>
    deskCall<{ lead: Lead }>({ path: "/asks", method: "PATCH", body: JSON.stringify({ lead: id, id: a.id, cancel: true }) }).then(
      (o) => (take(o.lead), setNote(null)),
      (e: unknown) => setNote(errorText(e)),
    );
  const asks = [...(lead.asks ?? [])].reverse();
  const close = () => setOpen(false);
  const form = <AskForm lead={lead} id={id} take={take} close={close} />;
  return (
    <>
      <style>{ASK_CSS}</style>
      {asks.length ? (
        <dl className="jgo-dl">
          {asks.map((a) => {
            const s = askState(a, today);
            return (
              <div key={a.id}>
                <dt>Deposit asked {dayLabel(a.at)}</dt>
                <dd data-tone={s === "Paid" ? "good" : undefined}>
                  {s === "Waiting" ? (
                    <span className="jga-row">
                      {usd(a.amount)}, waiting
                      <button
                        type="button"
                        className="jga-copy"
                        onClick={() => navigator.clipboard.writeText(payUrl(id, a.id)).then(() => (setCopied(a.id), setTimeout(() => setCopied(null), 1400)), () => {})}
                      >
                        {copied === a.id ? "Copied" : "Copy link"}
                      </button>
                      <button type="button" className="jga-copy" onClick={() => takeBack(a)}>
                        Take back
                      </button>
                    </span>
                  ) : (
                    `${s === "Canceled" ? "Taken back" : s} ${usd(a.amount)}${a.paidAt ? `, ${dayLabel(a.paidAt)}` : ""}`
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      ) : null}
      {note ? (
        <Text type="body" size="sm" color="secondary" role="alert">
          {note}
        </Text>
      ) : null}
      <div className="jgo-act">
        <button type="button" onClick={() => setOpen(true)}>
          Request deposit
        </button>
      </div>
      {open ? (
        sheet ? (
          <BottomSheet isOpen onOpenChange={close} label="Request deposit" height="tall">
            {form}
          </BottomSheet>
        ) : (
          <Drawer isOpen onOpenChange={close} label="Request deposit" width={480} purpose="form" experimental={{ isFullWidthOnMobile: true }}>
            {form}
          </Drawer>
        )
      ) : null}
    </>
  );
}
