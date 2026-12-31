"use client";

/* ── Money > Deposits ──────────────────────────────────────────────
 * Every deposit asked for by link, across leads, newest first (`app/api/leads/asks`), from the mock Julian approved
 * 2026-12-31: three tiles, a filter, and one row each with the client, what it is for, the amount, its state, and the
 * days it was asked and paid. A waiting one copies its link; an expired or taken-back one is sent again from here.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Text } from "@astryxdesign/core/Text";
import { Link } from "@astryxdesign/core/Link";
import { Grid } from "@astryxdesign/core/Grid";
import { Table, pixel, type TableColumn } from "@astryxdesign/core/Table";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Page } from "@/components/leads/lists";
import { StatTile } from "@/components/leads/numbers";
import { EmptyLine, FailedRetry, LoadingRows } from "@/components/leads/states";
import { askState, payUrl, type AskState, type DepositAsk } from "@/lib/leads/deposit-ask";
import { usd } from "@/lib/leads/invoice";
import { dayLabel, deskCall, ymdPT } from "@/lib/leads/lead-desk";
import { errorText } from "@/lib/utils";
import type { Lead, LeadSummary } from "@/lib/leads/leads";

type Row = DepositAsk & { lead: string; name: string; state: AskState } & Record<string, unknown>;
type Show = "all" | AskState;
const BADGE: Record<AskState, "blue" | "success" | "neutral"> = { Waiting: "blue", Paid: "success", Expired: "neutral", Canceled: "neutral" };
const PHONE_HIDES = new Set(["for", "at", "paidAt"]);

export function AsksDesk({ leads, open, changed }: { leads: LeadSummary[]; open: (l: LeadSummary) => void; changed: (l: Lead) => void }) {
  const [asks, setAsks] = React.useState<(DepositAsk & { lead: string; name: string })[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [show, setShow] = React.useState<Show>("all");
  const [note, setNote] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState<string | null>(null);
  const load = React.useCallback(() => {
    deskCall<{ asks: (DepositAsk & { lead: string; name: string })[] }>({ path: "/asks" }).then((o) => setAsks(o.asks), () => setFailed(true));
  }, []);
  React.useEffect(load, [load]);

  const isPhone = useMediaQuery("(max-width: 760px)"); // the desk's own phone line
  const today = ymdPT();
  const all: Row[] | null = asks ? asks.map((a) => ({ ...a, state: askState(a, today) })) : null;
  const rows = all ? all.filter((r) => show === "all" || r.state === show) : null;
  const month = today.slice(0, 7);
  const sum = (f: (r: Row) => boolean) => (all ?? []).filter(f).reduce((t, r) => t + r.amount, 0);
  const byId = (id: string) => leads.find((l) => l.id === id);
  const copy = (r: Row) =>
    navigator.clipboard.writeText(payUrl(r.lead, r.id)).then(
      () => (setCopied(r.id), setTimeout(() => setCopied(null), 1400)),
      () => setNote("Copy failed."),
    );
  const again = (r: Row, cancel = false) =>
    deskCall<{ lead: Lead }>({ path: "/asks", method: "PATCH", body: JSON.stringify({ lead: r.lead, id: r.id, cancel }) }).then(
      (o) => (changed(o.lead), load(), setNote(cancel ? `${r.name}'s link is taken back.` : `${r.name}'s link is open again for 7 days.`)),
      (e: unknown) => setNote(errorText(e)),
    );

  return (
    <Page meta={all ? `${all.length} asked` : "Loading"} title="Deposits">
      {all ? (
        <Grid columns={{ minWidth: 180 }} gap={3}>
          <StatTile k="Waiting" v={usd(sum((r) => r.state === "Waiting"))} hint={((n) => `${n} ${n === 1 ? "link" : "links"} open`)(all.filter((r) => r.state === "Waiting").length)} />
          <StatTile k="Paid this month" v={usd(sum((r) => r.state === "Paid" && ymdPT(new Date(r.paidAt!)).startsWith(month)))} hint="Since the 1st" />
          <StatTile k="Expired" v={String(all.filter((r) => r.state === "Expired").length)} hint="Open again or drop" />
        </Grid>
      ) : null}
      {all ? (
        <HStack>
          <SegmentedControl label="Show" size="sm" value={show} onChange={(v) => setShow(v as Show)}>
            <SegmentedControlItem value="all" label="All" />
            <SegmentedControlItem value="Waiting" label="Waiting" />
            <SegmentedControlItem value="Paid" label="Paid" />
            <SegmentedControlItem value="Expired" label="Expired" />
            <SegmentedControlItem value="Canceled" label="Taken back" />
          </SegmentedControl>
        </HStack>
      ) : null}
      {note ? (
        <Text color="secondary" role="status">
          {note}
        </Text>
      ) : null}
      {rows?.length ? (
        <Table<Row>
          data={rows}
          idKey="id"
          textOverflow={isPhone ? "wrap" : "truncate"}
          density={isPhone ? "compact" : undefined}
          columns={(
            [
              {
                key: "name",
                header: "Client",
                renderCell: (r) => (byId(r.lead) ? <Link onClick={() => open(byId(r.lead)!)}>{r.name}</Link> : r.name),
              },
              { key: "for", header: "What it's for", renderCell: (r) => r.for },
              {
                key: "amount",
                header: "Amount",
                width: isPhone ? pixel(90) : undefined,
                renderCell: (r) => (
                  <Text type="code" size={isPhone ? "xsm" : undefined} textWrap="nowrap">
                    {usd(r.amount)}
                  </Text>
                ),
              },
              { key: "state", header: "State", width: isPhone ? pixel(96) : undefined, renderCell: (r) => <Badge label={r.state === "Canceled" ? "Taken back" : r.state} variant={BADGE[r.state]} /> },
              { key: "at", header: "Asked", renderCell: (r) => dayLabel(r.at) },
              { key: "paidAt", header: "Paid", renderCell: (r) => (r.paidAt ? dayLabel(r.paidAt) : "") },
              {
                key: "do",
                header: "",
                // Phone: one short word, so the button reads whole at 390.
                width: isPhone ? pixel(84) : undefined,
                renderCell: (r) =>
                  r.state === "Waiting" ? (
                    isPhone ? (
                      <Button label={copied === r.id ? "Copied" : "Copy"} variant="ghost" size="sm" onClick={() => copy(r)} />
                    ) : (
                      <HStack gap={1}>
                        <Button label={copied === r.id ? "Copied" : "Copy link"} variant="ghost" size="sm" onClick={() => copy(r)} />
                        <Button label="Take back" variant="ghost" size="sm" onClick={() => again(r, true)} />
                      </HStack>
                    )
                  ) : r.state === "Expired" || r.state === "Canceled" ? (
                    <Button label={isPhone ? "Reopen" : "Open again"} variant="ghost" size="sm" onClick={() => again(r)} />
                  ) : null,
              },
            ] satisfies TableColumn<Row>[]
          ).filter((c) => !(isPhone && PHONE_HIDES.has(c.key)))}
        />
      ) : rows ? (
        <EmptyLine>{show === "all" ? "No deposits yet. Request deposit on a lead's Money panel makes one." : "None here."}</EmptyLine>
      ) : failed ? (
        <FailedRetry what="deposits" onRetry={() => (setFailed(false), load())} />
      ) : (
        <LoadingRows kind="agenda" rows={4} />
      )}
    </Page>
  );
}
