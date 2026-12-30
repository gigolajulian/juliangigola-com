"use client";

/* ── Money > Invoices on Astryx ───────────────────────────────────
 * Every invoice and quote across leads, from `/api/leads/invoices` (they live
 * on full leads, never in the list's summaries). Each row's state is worked
 * out by `stateChip`; the three tiles by `deskTotals`, invoices only, so a
 * quote is never money owed. New invoice picks the lead and
 * opens the same design B sheet the lead page uses (PaperSheet), whose
 * page sits beside the form once the content is 760 wide.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack, StackItem, Card, VStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, pixel, type TableColumn } from "@astryxdesign/core/Table";
import { Link } from "@astryxdesign/core/Link";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Grid } from "@astryxdesign/core/Grid";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Page } from "@/components/leads/lists";
import { StatTile } from "@/components/leads/numbers";
import { Deliver, makePdf, StateChip } from "@/components/leads/invoice";
import { PAPER_CSS } from "@/components/leads/paper-css";
import { PaperSheet } from "@/components/leads/paper-sheet";
import { kindOf } from "@/components/leads/shared";
import { balance, deskTotals, isOpen, isQuote, isSettled, overdue, stateChip, subtotal, usd, type Invoice } from "@/lib/leads/invoice";
import { EmptyLine, FailedRetry, LoadingRows } from "@/components/leads/states";
import { dayLabel, deskCall, sendLeadPatch, stageLabel, ymdPT, type Patch } from "@/lib/leads/lead-desk";
import { paperName } from "@/lib/leads/paper";
import { statusOf } from "@/lib/http";
import { errorText } from "@/lib/utils";
import type { Lead, LeadSummary } from "@/lib/leads/leads";

/** One invoice or quote as `/invoices` answers it: the document, its lead's id and name. */
export type InvoiceRow = Invoice & { lead: string; name: string; invoicedAs?: string; replacedBy?: string };
type Row = InvoiceRow & Record<string, unknown>;
type Show = "all" | "unpaid" | "overdue" | "quotes";
// The phone table keeps No., Client, Left and State, as the approved mock did, so each cell reads whole at 390.
// The client opens the lead there and wraps rather than cut; PDF stays on the lead page.
const PHONE_HIDES = new Set(["shoot", "date", "total", "do"]);
const count = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Off the table: still in All, dimmed, and in no total. */
const isOff = (r: InvoiceRow) => !!r.canceledAt || (!r.invoicedAs && !!r.replacedBy);
const dim = (r: InvoiceRow, v: string) => (isOff(r) ? <Text color="secondary">{v}</Text> : v);

/** The rows a filter shows: invoices and quotes together for All, newest first. */
export function shown(invoices: InvoiceRow[], quotes: InvoiceRow[], show: Show, today: string) {
  if (show === "quotes") return quotes;
  if (show === "unpaid") return invoices.filter(isOpen);
  if (show === "overdue") return invoices.filter((r) => overdue(r, today));
  return [...invoices, ...quotes].sort((a, b) => b.at.localeCompare(a.at));
}

export function InvoicesDesk({
  leads,
  open,
  changed,
}: {
  leads: LeadSummary[];
  open: (l: LeadSummary) => void;
  changed: (l: Lead) => void;
}) {
  const [docs, setDocs] = React.useState<{ invoices: InvoiceRow[]; quotes: InvoiceRow[] } | null>(null);
  const [show, setShow] = React.useState<Show>("all");
  const [note, setNote] = React.useState<string | null>(null);
  const [made, setMade] = React.useState<{ inv: Invoice; l: LeadSummary; file: File } | null>(null);
  // null: the table. "": picking the lead. An id: that lead's sheet, once `full` is in.
  const [making, setMaking] = React.useState<string | null>(null);
  const [full, setFull] = React.useState<Lead | null>(null);
  const [failed, setFailed] = React.useState(false);
  const load = React.useCallback(() => {
    deskCall<{ invoices: InvoiceRow[]; quotes?: InvoiceRow[] }>({ path: "/invoices" })
      .then((o) => setDocs({ invoices: o.invoices, quotes: o.quotes ?? [] }))
      .catch(() => setFailed(true));
  }, []);
  React.useEffect(load, [load]);

  const byId = (id: string) => leads.find((l) => l.id === id);
  const lead = (id: string) => deskCall<{ lead: Lead }>({ path: `?id=${encodeURIComponent(id)}` }).then((o) => o.lead);
  const pdf = (r: InvoiceRow) => {
    const l = byId(r.lead);
    if (!l) return;
    setNote(null);
    lead(r.lead)
      .then((f) => makePdf(r, l, f))
      .then(
        (file) => setMade({ inv: r, l, file }),
        (e: unknown) => setNote(errorText(e)),
      );
  };
  const pick = (id: string) => {
    setMaking(id);
    setFull(null);
    lead(id).then(setFull, (e: unknown) => setNote(errorText(e)));
  };
  // Read at send time: a save waiting on a newer read goes out with that one.
  const rev = React.useRef<number | undefined>(undefined);
  React.useLayoutEffect(() => {
    rev.current = full?.rev;
  }, [full]);
  const patch: Patch = async (body) => {
    const next = await sendLeadPatch(making!, body, rev.current).catch(async (e: unknown) => {
      // Another screen wrote first: hold the stored lead, so the next press goes through. The sheet keeps what was typed.
      if (statusOf(e) === 409)
        await lead(making!)
          .then((l) => (setFull(l), changed(l)))
          .catch(() => {});
      throw e;
    });
    setFull(next);
    changed(next);
    return next;
  };

  const isPhone = useMediaQuery("(max-width: 760px)"); // the desk's own phone line
  const today = ymdPT();
  const rows = docs ? shown(docs.invoices, docs.quotes, show, today) : null;
  const t = docs ? deskTotals(docs.invoices, today) : null;
  const picked = making ? byId(making) : undefined;
  const month = new Date(`${today}T12:00:00`).toLocaleDateString("en-US", { month: "short" });
  return (
    <Page meta={docs ? `${count(docs.invoices.length, "invoice")} · ${count(docs.quotes.length, "quote")}` : "Loading"} title="Money">
      {t ? (
        <Grid columns={{ minWidth: 180 }} gap={3}>
          <StatTile k="Left to pay" v={usd(t.left)} hint="On open invoices" />
          <StatTile k="Overdue" v={usd(t.over)} hint="Past their due day" />
          <StatTile k={`Paid ${month}`} v={usd(t.paid)} hint="On invoices, since the 1st" />
        </Grid>
      ) : null}
      {docs ? (
        <HStack>
          <SegmentedControl label="Show" size="sm" value={show} onChange={(v) => setShow(v as Show)}>
            <SegmentedControlItem value="all" label="All" />
            <SegmentedControlItem value="unpaid" label="Unpaid" />
            <SegmentedControlItem value="overdue" label="Overdue" />
            <SegmentedControlItem value="quotes" label="Quotes" />
          </SegmentedControl>
        </HStack>
      ) : null}
      {making === null ? (
        <HStack>
          <Button label="New invoice" variant="secondary" size="sm" onClick={() => setMaking("")} />
        </HStack>
      ) : null}
      {making === "" ? (
        <HStack gap={2} vAlign="end">
          <StackItem size="fill">
            <Selector
              label="Who is it for"
              hasSearch
              placeholder="Pick a lead"
              value={null as never}
              onChange={pick}
              options={leads
                .filter((l) => l.id)
                .map((l) => ({
                  value: l.id!,
                  label: l.name || l.email,
                  description: [kindOf(l.kind), stageLabel(l)].filter(Boolean).join(" · "),
                }))}
            />
          </StackItem>
          <Button label="Cancel" variant="ghost" size="sm" onClick={() => setMaking(null)} />
        </HStack>
      ) : null}
      {making && picked ? (
        full ? (
          <PaperSheet
            l={picked}
            full={full}
            patch={patch}
            onLead={(after) => {
              if (!after) return;
              setFull(after);
              changed(after);
            }}
            done={() => {
              setMaking(null);
              load();
            }}
          />
        ) : (
          <Text color="secondary">Opening {picked.name}</Text>
        )
      ) : null}
      {made ? (
        <Card padding={4}>
          <VStack gap={3}>
            <HStack vAlign="center">
              <StackItem size="fill">
                <Text weight="semibold">
                  {paperName(made.inv)}, {made.l.name}
                </Text>
              </StackItem>
              <Button label="Close" variant="ghost" size="sm" onClick={() => setMade(null)} />
            </HStack>
            <style>{PAPER_CSS}</style>
            <div className="pp">
              <div className="pp-act">
                <Deliver file={made.file} />
              </div>
            </div>
          </VStack>
        </Card>
      ) : null}
      {note ? (
        <Text color="secondary" role="alert">
          {note}
        </Text>
      ) : null}
      {rows?.length ? (
        <Table<Row>
          data={rows as Row[]}
          idKey="no"
          textOverflow={isPhone ? "wrap" : "truncate"}
          density={isPhone ? "compact" : undefined} // the mock's phone table: tighter cells and type
          columns={(
            [
              {
                key: "no",
                header: "No.",
                width: isPhone ? pixel(78) : undefined,
                renderCell: (r) => (
                  // Phone: one line, 12 px as in the mock; 78 holds "Q1226-12".
                  <Text type="code" size={isPhone ? "xsm" : undefined} textWrap="nowrap" color={isOff(r) ? "secondary" : undefined}>
                    {r.no}
                  </Text>
                ),
              },
              {
                key: "name",
                header: "Client",
                renderCell: (r) => {
                  if (!isPhone) return dim(r, r.name);
                  // Two lines at most, broken between words (the table's wrap breaks anywhere), then an ellipsis.
                  const name = (
                    <Text size="sm" maxLines={2} wordBreak="break-word" color={isOff(r) ? "secondary" : "inherit"}>
                      {/* Small type fits an 11-letter name whole at 375; a longer word breaks at a syllable where the browser hyphenates. */}
                      <span className="hyphens-auto">{r.name}</span>
                    </Text>
                  );
                  return byId(r.lead) ? <Link onClick={() => open(byId(r.lead)!)}>{name}</Link> : name;
                },
              },
              { key: "shoot", header: "Shoot", renderCell: (r) => dim(r, kindOf(byId(r.lead)?.kind) ?? "") },
              { key: "date", header: "Date", renderCell: (r) => dim(r, dayLabel(`${r.date}T12:00:00`)) },
              { key: "total", header: "Total", renderCell: (r) => <Text type="code" color={isOff(r) ? "secondary" : undefined}>{usd(subtotal(r.lines))}</Text> },
              {
                key: "balance",
                header: "Left",
                // 84 holds $10,000.00 in the same 12 px code type; money never wraps.
                width: isPhone ? pixel(84) : undefined,
                renderCell: (r) =>
                  isQuote(r) || r.canceledAt ? "" : (
                    <Text type="code" size={isPhone ? "xsm" : undefined} textWrap="nowrap">
                      {usd(isSettled(r) ? 0 : Math.max(0, balance(r)))}
                    </Text>
                  ),
              },
              {
                key: "status",
                header: "State",
                width: isPhone ? pixel(116) : undefined,
                renderCell: (r) => {
                  const c = stateChip(r, today, dayLabel);
                  // Phone: the state word alone ("Overdue"), which fits whole; the day is on the lead page.
                  return <StateChip s={c.s} label={isPhone ? c.s : c.label} />;
                },
              },
              {
                key: "do",
                header: "",
                renderCell: (r) => (
                  <HStack gap={1}>
                    <Button label="PDF" variant="ghost" size="sm" isDisabled={!byId(r.lead)} onClick={() => pdf(r)} />
                    <Button label="Open" variant="ghost" size="sm" isDisabled={!byId(r.lead)} onClick={() => open(byId(r.lead)!)} />
                  </HStack>
                ),
              },
            ] satisfies TableColumn<Row>[]
          ).filter((c) => !(isPhone && PHONE_HIDES.has(c.key)))}
        />
      ) : rows ? (
        <EmptyLine>{show === "all" ? "No invoices yet. New invoice makes one from a lead." : "None here."}</EmptyLine>
      ) : failed ? (
        <FailedRetry
          what="invoices"
          onRetry={() => {
            setFailed(false);
            load();
          }}
        />
      ) : (
        <LoadingRows kind="agenda" rows={4} />
      )}
    </Page>
  );
}
