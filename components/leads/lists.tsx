"use client";

/* ── Licences and Put aside on Astryx ─────────────────────────────
 * Licences, and the Put aside lists (Snoozed, Archived, Trash, Delivered,
 * Lost), as tables. Filtered by `inFilter` in lib/leads/lead-desk.ts; Empty
 * trash sends the DELETE and asks twice first.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Layout, LayoutContent, HStack, VStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Table } from "@astryxdesign/core/Table";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { PageHead } from "@/components/leads/page-head";
import { endDay } from "@/lib/leads/lead-desk";
import { errorText } from "@/lib/utils";
import { renewDue, type LeadSummary } from "@/lib/leads/leads";
import { dayLabel, deskCall, inFilter, isFilter, stageLabel, type Filter } from "@/lib/leads/lead-desk";

type Row = LeadSummary & Record<string, unknown>;
export const ASIDE: [Filter, string][] = [
  ["snoozed", "Snoozed"],
  ["archived", "Archived"],
  ["trash", "Trash"],
  ["Delivered", "Delivered"],
  ["Lost", "Lost"],
  ["tests", "Tests"],
];

/** A desk page: the page head (`title` is the menu word, `meta` one line under it, `tabs` under that) over its content, in a stack (`gap`, `maxWidth`), or as given with `bare`. */
export function Page({
  meta,
  title,
  tabs,
  children,
  gap = 4,
  maxWidth,
  bare,
}: {
  meta?: string;
  title: string;
  tabs?: React.ReactNode;
  children: React.ReactNode;
  gap?: 4 | 6;
  maxWidth?: number;
  bare?: boolean;
}) {
  return (
    <Layout
      height="fill"
      defaultHasDividers
      header={<PageHead title={title} meta={meta} tabs={tabs} />}
      content={
        <LayoutContent role="main" label={title} padding={4}>
          {bare ? (
            children
          ) : (
            <VStack gap={gap} maxWidth={maxWidth}>
              {children}
            </VStack>
          )}
        </LayoutContent>
      }
    />
  );
}

const nameCol = (open: (l: LeadSummary) => void) => ({
  key: "name",
  header: "Lead",
  renderCell: (l: Row) => <Button label={l.name || l.email} variant="ghost" size="sm" onClick={() => open(l)} />,
});

export function LicencesDesk({ leads, open }: { leads: LeadSummary[]; open: (l: LeadSummary) => void }) {
  const [now] = React.useState(() => Date.now());
  const list = leads.filter((l) => l.licence).sort((a, b) => a.licence!.end.localeCompare(b.licence!.end)) as Row[];
  return (
    <Page meta={`${list.length} on the desk`} title="Money">
      {list.length ? (
        <Table<Row>
          data={list}
          idKey="id"
          textOverflow="truncate"
          columns={[
            nameCol(open),
            { key: "use", header: "Use", renderCell: (l) => l.licence?.use || "Licence" },
            {
              key: "end",
              header: "Ends",
              renderCell: (l) =>
                renewDue(l, now) ? <Badge label={`Renew · ${endDay(l.licence!.end)}`} variant="teal" /> : endDay(l.licence!.end),
            },
          ]}
        />
      ) : (
        <Text color="secondary">No licences yet. Add one under Money on a lead.</Text>
      )}
    </Page>
  );
}

/** `top`: the desk's Open / Put aside switch, in the page head. `tab` null: the first list that has leads. */
export function AsideDesk({
  leads,
  open,
  done,
  tab,
  setTab,
  top,
}: {
  leads: LeadSummary[];
  open: (l: LeadSummary) => void;
  done: () => void;
  tab: Filter | null;
  setTab: (f: Filter) => void;
  top?: React.ReactNode;
}) {
  const [sure, setSure] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const cur = tab ?? ASIDE.find(([f]) => leads.some((l) => inFilter(l, f)))?.[0] ?? ASIDE[0][0];
  const rows = leads.filter((l) => inFilter(l, cur)) as Row[];
  const empty = () => {
    setBusy(true);
    deskCall({ method: "DELETE" })
      .then(done)
      .catch((e: unknown) => setNote(errorText(e)))
      .finally(() => {
        setBusy(false);
        setSure(false);
      });
  };
  return (
    <Page meta="Out of the way" title="Leads" tabs={top}>
      <TabList
        value={cur}
        onChange={(v) => {
          if (!isFilter(v)) return;
          setTab(v);
          setSure(false);
        }}
        hasDivider
        layout="hug"
      >
        {ASIDE.map(([f, label]) => (
          <Tab key={f} value={f} label={`${label} · ${leads.filter((l) => inFilter(l, f)).length}`} />
        ))}
      </TabList>
      {cur === "trash" && rows.length ? (
        sure ? (
          <Banner
            status="error"
            title={`Delete ${rows.length} for good?`}
            description="This cannot be undone."
            endContent={
              <HStack gap={2}>
                <Button label="Delete for good" variant="destructive" size="sm" isDisabled={busy} onClick={empty} />
                <Button label="Cancel" variant="ghost" size="sm" onClick={() => setSure(false)} />
              </HStack>
            }
          />
        ) : (
          <HStack>
            <Button label="Empty trash" variant="secondary" size="sm" onClick={() => setSure(true)} />
          </HStack>
        )
      ) : null}
      {note ? (
        <Text color="secondary" role="alert">
          {note}
        </Text>
      ) : null}
      {rows.length ? (
        <Table<Row>
          data={rows}
          idKey="id"
          textOverflow="truncate"
          columns={[
            nameCol(open),
            { key: "stage", header: "Stage", renderCell: (l) => stageLabel(l) },
            { key: "kind", header: "Shoot", renderCell: (l) => l.kind ?? "" },
            {
              key: "when",
              header: cur === "snoozed" ? "Back on" : "Last heard",
              renderCell: (l) => dayLabel(cur === "snoozed" && l.snoozeUntil ? l.snoozeUntil : l.lastAt),
            },
          ]}
        />
      ) : (
        <Text color="secondary">No leads here.</Text>
      )}
    </Page>
  );
}
