"use client";

/* ── Money on Astryx ──────────────────────────────────────────────
 * On top, one row of tiles (owed, paid this month, next payout, Stripe
 * balance, fees), then what each lead owes, paid by month and by session type
 * (the desk ledger, /api/leads/stats, and /api/money). Below, unchanged:
 * Payments and Transactions. Read-only, paged with Show more.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Layout, LayoutContent, HStack, VStack } from "@astryxdesign/core/Layout";
import { PageHead } from "@/components/leads/page-head";
import { Grid } from "@astryxdesign/core/Grid";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Table, proportional } from "@astryxdesign/core/Table";
import { centsLabel, dayLabel, deskCall, type Size } from "@/lib/leads/lead-desk";
import { EmptyLine, FailedRetry, LoadingRows } from "@/components/leads/states";
import { usd } from "@/lib/leads/invoice";
import type { Ledger, LedgerRow, OwedRow } from "@/lib/leads/lead-crm";
import { adminCall } from "@/lib/admin/admin-call";
import { StatTile } from "@/components/leads/numbers";
import { howPaid, type MoneyAnswer, type Payout, type Txn } from "@/lib/leads/money";

/** Stripe's types in his words. */
export const TXN_LABEL: Record<string, string> = {
  charge: "Payment",
  payment: "Payment",
  refund: "Refund",
  payment_refund: "Refund",
  payout: "Payout",
  stripe_fee: "Stripe fee",
  adjustment: "Adjustment",
  dispute: "Dispute",
};

type Row = Txn & Record<string, unknown>;
const kind = (t: Txn) => TXN_LABEL[t.type] ?? t.type.replace(/_/g, " ");

/** "Tue, Dec 8": a Stripe arrival date is midnight UTC, so it is read in UTC. */
const arrival = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const monthName = (ym: string, long = false) =>
  new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("en-US", { month: long ? "long" : "short", timeZone: "UTC" });
const short = (n: number) => (Math.abs(n) >= 1000 ? `$${(n / 1000).toFixed(1)}k` : usd(n).replace(/\.00$/, ""));
const whole = (n: number) => usd(n).replace(/\.00$/, "");
const PAYOUT_STATE: Record<string, { label: string; variant: "teal" | "neutral" | "error" }> = {
  paid: { label: "In the bank", variant: "teal" },
  in_transit: { label: "On the way", variant: "neutral" },
  pending: { label: "On the way", variant: "neutral" },
  failed: { label: "Failed", variant: "error" },
  canceled: { label: "Canceled", variant: "error" },
};

/** The one row of tiles on top: owed, paid this month, the payout, the Stripe balance and fees. `l` and `top` land on their own. */
function Tiles({
  l,
  top,
  payouts,
  fees,
  roomy,
}: {
  /** Off the phone the hints wrap in narrow tiles: each keeps two lines. On a phone a tile is full width and one line. */
  roomy?: boolean;
  l: Ledger | null;
  top: { available: number; pending: number } | null;
  payouts?: Payout[];
  fees?: { month: number; card: number };
}) {
  const next = payouts
    ?.filter((p) => p.status === "in_transit" || p.status === "pending")
    .sort((a, b) => a.arrives.localeCompare(b.arrives))[0];
  // Money on the way with no payout made yet is not "None": it is the balance that settles into the next one.
  const onWay = top?.pending ?? 0;
  const late = l?.owed.filter((r) => r.state.tone === "late").length ?? 0;
  const diff = l ? l.paidMonth - l.paidLastMonth : 0;
  const last = l?.byMonth.at(-2)?.month;
  return (
    <Grid columns={{ minWidth: 200 }} gap={3}>
      <StatTile
        twoLines={roomy}
        k="Owed to me"
        v={l ? whole(l.outstanding) : "..."}
        hint={
          !l
            ? "Asking the desk"
            : l.owed.length
              ? `${l.owed.length} lead${l.owed.length === 1 ? "" : "s"}${late ? `, ${late} past due` : ""}`
              : "Nothing owed"
        }
      />
      <StatTile
        twoLines={roomy}
        k="Paid this month"
        v={l ? whole(l.paidMonth) : "..."}
        hint={
          l
            ? `${diff === 0 ? "Even with" : `${whole(Math.abs(diff))} ${diff < 0 ? "under" : "over"}`} ${last ? monthName(last, true) : "last month"} (${whole(l.paidLastMonth)})`
            : "Asking the desk"
        }
      />
      <StatTile
        twoLines={roomy}
        k="Next payout"
        v={next ? centsLabel(next.amount) : onWay ? centsLabel(onWay) : payouts ? "None" : "..."}
        hint={
          next ? `${arrival(next.arrives)}, to your bank` : onWay ? "On the way, no date yet" : payouts ? "Nothing on the way" : "Asking Stripe"
        }
      />
      {/* Always in the grid: arriving late it pushed everything under it down on a phone (QA #2292). */}
      <StatTile twoLines={roomy} k="Stripe balance" v={top ? centsLabel(top.available) : "..."} hint={top ? "Ready to pay out" : "Asking Stripe"} />
      <StatTile
        twoLines={roomy}
        k="Stripe fees"
        v={fees ? centsLabel(fees.month) : "..."}
        hint={fees ? `This month${fees.card ? `, ${((fees.month / fees.card) * 100).toFixed(1)}% of card payments` : ""}` : "Asking Stripe"}
      />
    </Grid>
  );
}

/** What is under the tiles: owed by lead, paid by month, by session type, payouts. */
function Overview({ l, payouts }: { l: Ledger; payouts?: Payout[] }) {
  const topMonth = Math.max(1, ...l.byMonth.map((r) => r.paid));
  const topKind = Math.max(1, ...l.byKind.map((r) => r.paid));
  const year = l.byMonth.at(-1)?.month.slice(0, 4) ?? "";
  return (
    <VStack gap={6}>
      <VStack gap={2}>
        <Heading level={2}>Owed, by lead</Heading>
        {l.owed.length ? (
          <Table<OwedRow & Record<string, unknown>>
            data={l.owed as (OwedRow & Record<string, unknown>)[]}
            idKey="id"
            columns={[
              { key: "name", header: "Client", width: proportional(1.4, { minWidth: 120 }), renderCell: (r) => r.name },
              { key: "kind", header: "Session", renderCell: (r) => r.kind },
              { key: "when", header: "Shoot", renderCell: (r) => (r.when ? dayLabel(r.when) : "") },
              { key: "quote", header: "Quote", align: "end", renderCell: (r) => <Text type="code">{whole(r.quote)}</Text> },
              { key: "paid", header: "Paid", align: "end", renderCell: (r) => <Text type="code">{whole(r.paid)}</Text> },
              {
                key: "owed",
                header: "Owed",
                align: "end",
                renderCell: (r) => (
                  <Text type="code" weight="medium">
                    {whole(r.owed)}
                  </Text>
                ),
              },
              {
                key: "state",
                header: "State",
                width: proportional(2.2, { minWidth: 210 }),
                renderCell: (r) => (
                  <Badge
                    label={r.state.label}
                    variant={r.state.tone === "late" ? "error" : r.state.tone === "deposit" ? "teal" : "neutral"}
                  />
                ),
              },
            ]}
          />
        ) : (
          <Text type="supporting" color="secondary">
            Nobody owes anything on a booked job.
          </Text>
        )}
      </VStack>

      <Grid columns={{ minWidth: 320 }} gap={6}>
        <VStack gap={2}>
          <Heading level={2}>Paid by month</Heading>
          <div
            role="img"
            aria-label={l.byMonth.map((r) => `${monthName(r.month, true)}: ${whole(r.paid)}`).join(". ")}
            style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 150 }}
          >
            {l.byMonth.map((r, i) => {
              const now = i === l.byMonth.length - 1;
              return (
                <div
                  key={r.month}
                  style={{
                    flex: 1,
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "flex-end",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <Text type="code" size="xsm">
                    {short(r.paid)}
                  </Text>
                  <div
                    style={{
                      width: "100%",
                      height: `${(Math.max(0, r.paid) / topMonth) * 100}%`,
                      minHeight: 2,
                      borderRadius: "3px 3px 0 0",
                      background: now ? "var(--color-text, currentColor)" : "var(--color-border, currentColor)",
                      opacity: now ? 0.95 : i === l.byMonth.length - 2 ? 0.75 : 0.45,
                    }}
                  />
                  <Text type="code" size="xsm" color="secondary">
                    {monthName(r.month)}
                    {now ? " so far" : ""}
                  </Text>
                </div>
              );
            })}
          </div>
          <Text type="code" size="sm" color="secondary">
            Net of refunds.
          </Text>
        </VStack>
        <VStack gap={2}>
          <Heading level={2}>By session type, {year}</Heading>
          {l.byKind.length ? (
            <VStack gap={2}>
              {l.byKind.map((r) => (
                <div key={r.kind} style={{ display: "grid", gridTemplateColumns: "120px 1fr 80px", gap: 10, alignItems: "center" }}>
                  <Text>{r.kind}</Text>
                  <div
                    style={{
                      height: 10,
                      width: `${(r.paid / topKind) * 100}%`,
                      borderRadius: 2,
                      background: "var(--color-text, currentColor)",
                      opacity: 0.9,
                    }}
                  />
                  <div style={{ textAlign: "right" }}>
                    <Text type="code">{whole(r.paid)}</Text>
                  </div>
                </div>
              ))}
            </VStack>
          ) : (
            <Text type="supporting" color="secondary">
              Nothing paid this year yet.
            </Text>
          )}
        </VStack>
      </Grid>

      {payouts?.length ? (
        <VStack gap={2}>
          <Heading level={2}>Payouts</Heading>
          <Table<Payout & Record<string, unknown>>
            data={payouts as (Payout & Record<string, unknown>)[]}
            idKey="id"
            columns={[
              { key: "arrives", header: "Arrives", renderCell: (p) => arrival(p.arrives) },
              {
                key: "status",
                header: "State",
                renderCell: (p) => (
                  <Badge label={PAYOUT_STATE[p.status]?.label ?? p.status} variant={PAYOUT_STATE[p.status]?.variant ?? "neutral"} />
                ),
              },
              {
                key: "amount",
                header: "Amount",
                align: "end",
                renderCell: (p) => (
                  <Text type="code" weight="medium">
                    {centsLabel(p.amount)}
                  </Text>
                ),
              },
            ]}
          />
        </VStack>
      ) : null}
    </VStack>
  );
}

/** Every payment the desk knows, from the activity log: Stripe, invoices marked paid, money logged by hand, refunds. */
function Payments({ l }: { l: Ledger }) {
  return (
    <VStack gap={2}>
      <Heading level={2}>Payments</Heading>
      {l.rows.length ? (
        <Table<LedgerRow & Record<string, unknown>>
          data={l.rows.map((r, i) => ({ ...r, id: `${r.at}-${i}` })) as (LedgerRow & Record<string, unknown>)[]}
          idKey="id"
          textOverflow="truncate"
          columns={[
            { key: "at", header: "Date", renderCell: (r) => dayLabel(r.at) },
            { key: "name", header: "Client", renderCell: (r) => r.name },
            {
              key: "kind",
              header: "How",
              renderCell: (r) =>
                r.kind === "refund" ? "Refund" : r.kind === "invoice-paid" ? `Invoice ${r.note ?? ""}`.trim() : howPaid(r.note),
            },
            {
              key: "amount",
              header: "Amount",
              align: "end",
              renderCell: (r) => (
                <Text type="code" weight="medium" color={r.amount < 0 ? "secondary" : undefined}>
                  {usd(r.amount)}
                </Text>
              ),
            },
          ]}
        />
      ) : (
        <Text type="supporting" color="secondary">
          No payments yet.
        </Text>
      )}
    </VStack>
  );
}

/** `size`: the desk's own, so the loading blocks match what lands at that width (QA #2292). */
export function MoneyDesk({ size = "wide" }: { size?: Size }) {
  const [l, setL] = React.useState<Ledger | null>(null);
  const [lErr, setLErr] = React.useState(false);
  const [extra, setExtra] = React.useState<Pick<MoneyAnswer, "payouts" | "fees">>({});
  const loadLedger = React.useCallback(() => {
    deskCall<{ ledger: Ledger }>({ path: "/stats" })
      .then((o) => setL(o.ledger))
      .catch(() => setLErr(true));
  }, []);
  React.useEffect(() => loadLedger(), [loadLedger]);
  const [top, setTop] = React.useState<{ available: number; pending: number; test: boolean } | null>(null);
  const [txns, setTxns] = React.useState<Txn[]>([]);
  const [more, setMore] = React.useState(false);
  const [err, setErr] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const page = React.useCallback((after?: string) => {
    adminCall<MoneyAnswer>(`/api/money${after ? `?after=${after}` : ""}`)
      .then((o) => {
        if (o.available !== undefined) setTop({ available: o.available, pending: o.pending ?? 0, test: !!o.test });
        if (!after) setExtra({ payouts: o.payouts, fees: o.fees });
        setTxns((t) => (after ? [...t, ...o.txns] : o.txns));
        setMore(o.more);
      })
      .catch(() => setErr(true))
      .finally(() => setBusy(false));
  }, []);
  React.useEffect(() => page(), [page]);

  return (
    <Layout
      height="fill"
      defaultHasDividers
      header={
        <PageHead
          title="Money"
          meta={`Stripe${top ? (top.test ? " · test mode" : " · live") : ""}`}
          actions={
            <Button
              label="Refresh"
              variant="ghost"
              size="sm"
              isDisabled={busy}
              onClick={() => {
                setBusy(true);
                setErr(false);
                setLErr(false);
                loadLedger();
                page();
              }}
            />
          }
        />
      }
      content={
        <LayoutContent role="main" label="Money" padding={4}>
          <VStack gap={6}>
            {top?.test ? <Banner status="info" title="Stripe test mode" description="These are test payments." /> : null}
            <Tiles l={l} top={top} payouts={extra.payouts} fees={extra.fees} roomy={size !== "phone"} />
            {l ? <Overview l={l} payouts={extra.payouts} /> : null}
            {lErr ? (
              <FailedRetry
                what="payments"
                rows={3}
                onRetry={() => {
                  setLErr(false);
                  loadLedger();
                }}
              />
            ) : l ? (
              <Payments l={l} />
            ) : (
              // Stands in for the overview and the payments list together, measured at 1440 and 390 (QA #2292).
              <div style={{ minHeight: size === "phone" ? 528 : 448 }}>
                <LoadingRows kind="agenda" rows={7} />
              </div>
            )}
            {err && !top ? <FailedRetry
                what="Stripe"
                rows={3}
                onRetry={() => {
                  setErr(false);
                  page();
                }}
              /> : null}
            {!top && !err ? <LoadingRows kind="agenda" rows={3} /> : null}
            {top ? (
              <VStack gap={2}>
                <Heading level={2}>Transactions</Heading>
                {txns.length ? (
                  <Table<Row>
                    data={txns as Row[]}
                    idKey="id"
                    textOverflow="truncate"
                    columns={[
                      { key: "at", header: "Date", renderCell: (t) => dayLabel(t.at) },
                      {
                        key: "type",
                        header: "Type",
                        renderCell: (t) => (
                          <Badge label={kind(t)} variant={t.net < 0 ? "neutral" : t.type === "dispute" ? "error" : "teal"} />
                        ),
                      },
                      {
                        key: "what",
                        header: "What",
                        renderCell: (t) => `${t.what ? howPaid(t.what) : kind(t)}${t.status === "pending" ? " · on the way" : ""}`,
                      },
                      { key: "fee", header: "Stripe fee", align: "end", renderCell: (t) => (t.fee ? centsLabel(t.fee) : "") },
                      {
                        key: "net",
                        header: "Net",
                        align: "end",
                        renderCell: (t) => (
                          <Text type="code" weight="medium" color={t.net < 0 ? "secondary" : undefined}>
                            {centsLabel(t.net)}
                          </Text>
                        ),
                      },
                    ]}
                  />
                ) : (
                  <EmptyLine rows={1}>No transactions yet.</EmptyLine>
                )}
                {more ? (
                  <HStack>
                    <Button
                      label={busy ? "Loading" : "Show more"}
                      variant="ghost"
                      size="sm"
                      isDisabled={busy}
                      onClick={() => {
                        setBusy(true);
                        page(txns.at(-1)?.id);
                      }}
                    />
                  </HStack>
                ) : null}
                {err ? <FailedRetry
                what="more transactions"
                rows={1}
                onRetry={() => {
                  setErr(false);
                  page(txns.at(-1)?.id);
                }}
              /> : null}
                <Text type="supporting" color="secondary">
                  Net is after the Stripe fee. Payouts show as money leaving the balance.
                </Text>
              </VStack>
            ) : null}
          </VStack>
        </LayoutContent>
      }
    />
  );
}
