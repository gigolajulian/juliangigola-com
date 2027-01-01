"use client";

/* ── Stats, Traffic and SEO on Astryx ─────────────────────────────
 * Stats reads `?stats` and shows tiles, 12 weeks of bars, sources,
 * lost reasons and stages. Traffic and SEO are the shared /admin panels, loaded lazily
 * inside an Astryx page: /admin uses them too, so they stay one copy.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { VStack, Card } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Table } from "@astryxdesign/core/Table";
import { Daylit } from "@/components/leads/page-head";
import { Heading, Text } from "@astryxdesign/core/Text";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { STAGES } from "@/lib/leads/leads";
import type { Stats } from "@/lib/leads/lead-crm";
import { LEAD_RULES } from "@/lib/flags/leadrules";
import { deskCall, dollarsLabel } from "@/lib/leads/lead-desk";
import { FailedRetry, LoadingRows } from "@/components/leads/states";
import { Page } from "@/components/leads/lists";
import { deskColorOn } from "@/lib/flags/deskcolor";

const AdminTraffic = React.lazy(() => import("@/components/admin/admin-traffic").then((m) => ({ default: m.AdminTraffic })));
const AdminSeo = React.lazy(() => import("@/components/admin/admin-seo").then((m) => ({ default: m.AdminSeo })));
/** "2026-11" as "Nov 2026". */
const monthLabel = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const hours = (h: number | null) =>
  h === null ? "None yet" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`;

/** One figure on the Stats and Money pages: a label, the value, a hint under it. */
/** `twoLines`: the hint keeps two lines of room, so a short "Asking the desk" growing into a long hint moves nothing (QA #2292). */
export function StatTile({ k, v, hint, twoLines }: { k: string; v: string; hint: string; twoLines?: boolean }) {
  const daylit = React.useContext(Daylit);
  const line = (
    <Text type="code" size="sm" color="secondary">
      {hint}
    </Text>
  );
  return (
    <Card padding={4}>
      <VStack gap={1}>
        <Text type="code" size="xsm" color="secondary" weight="medium">
          {daylit ? k : k.toUpperCase()}
        </Text>
        <Heading level={2}>{v}</Heading>
        {twoLines ? <div style={{ minHeight: "2lh" }}>{line}</div> : line}
      </VStack>
    </Card>
  );
}

export function StatsDesk() {
  const [s, setS] = React.useState<Stats | null>(null);
  const [failed, setFailed] = React.useState(false);
  const load = React.useCallback(() => {
    deskCall<{ stats: Stats }>({ path: "/stats" })
      .then((o) => setS(o.stats))
      .catch(() => setFailed(true));
  }, []);
  React.useEffect(load, [load]);
  const top = s ? Math.max(1, ...s.weeks.map((w) => w.inquiries)) : 1;
  return (
    <Page bare meta={s ? `${s.total} leads` : "The numbers"} title="Numbers">
      {failed ? (
        <FailedRetry
          what="the numbers"
          rows={4}
          onRetry={() => {
            setFailed(false);
            load();
          }}
        />
      ) : !s ? (
        <LoadingRows kind="agenda" rows={4} />
      ) : (
        <VStack gap={6} maxWidth={760}>
          <Grid columns={{ minWidth: 160 }} gap={3}>
            <StatTile
              k="Booked"
              v={s.bookedRate === null ? "None yet" : `${Math.round(s.bookedRate * 100)}%`}
              hint="of leads over a week old"
            />
            <StatTile k="First reply" v={hours(s.replyHours)} hint="median, inquiry to answer" />
            <StatTile k="Quoted, open" v={dollarsLabel(s.pipeline)} hint="waiting on an answer" />
            <StatTile k="Booked value" v={dollarsLabel(s.won)} hint="from the quotes you entered" />
            <StatTile k="Forecast" v={dollarsLabel(s.forecast)} hint="open balances, weighted by stage" />
            <StatTile k="Repeat clients" v={String(s.repeat)} hint="two or more sessions or calls" />
            <StatTile
              k="Lifetime value"
              v={s.lifetime === null ? "None yet" : dollarsLabel(Math.round(s.lifetime))}
              hint="average paid, less refunds"
            />
          </Grid>
          <VStack gap={2}>
            <Heading level={2}>Top clients by paid</Heading>
            {s.top.length ? (
              <Table<Stats["top"][number] & { id: number }>
                data={s.top.map((c, id) => ({ ...c, id }))}
                idKey="id"
                textOverflow="truncate"
                columns={[
                  { key: "name", header: "Client", renderCell: (c) => c.name },
                  { key: "sessions", header: "Sessions", align: "end", renderCell: (c) => String(c.sessions) },
                  {
                    key: "paid",
                    header: "Paid",
                    align: "end",
                    renderCell: (c) => (
                      <Text type="code" weight="medium">
                        {dollarsLabel(c.paid)}
                      </Text>
                    ),
                  },
                ]}
              />
            ) : (
              <Text color="secondary">No payments logged yet.</Text>
            )}
          </VStack>
          <VStack gap={2}>
            <Heading level={2}>Last 12 weeks</Heading>
            <div
              role="img"
              aria-label={s.weeks.map((w) => `Week of ${w.start}: ${w.inquiries} inquiries, ${w.booked} booked`).join(". ")}
              style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 128 }}
            >
              {s.weeks.map((w) => (
                <div
                  key={w.start}
                  title={`Week of ${w.start}: ${w.inquiries} in, ${w.booked} booked`}
                  style={{ position: "relative", flex: 1, height: "100%", display: "flex", alignItems: "flex-end" }}
                >
                  <div
                    style={{
                      width: "100%",
                      height: `${(w.inquiries / top) * 100}%`,
                      borderRadius: "3px 3px 0 0",
                      background: "var(--color-border, currentColor)",
                      opacity: 0.5,
                    }}
                  />
                  <div
                    style={{
                      position: "absolute",
                      bottom: 0,
                      width: "100%",
                      height: `${(Math.min(w.booked, w.inquiries || w.booked) / top) * 100}%`,
                      borderRadius: "3px 3px 0 0",
                      background: "var(--color-accent)",
                    }}
                  />
                </div>
              ))}
            </div>
            <Text type="code" size="sm" color="secondary">
              Grey: inquiries. {deskColorOn() ? "In color" : "Teal"}: booked.
            </Text>
          </VStack>
          <VStack gap={2}>
            <Heading level={2}>Paid by month</Heading>
            <MetadataList>
              {[...s.paidByMonth].reverse().map((r) => (
                <MetadataListItem key={r.month} label={monthLabel(r.month)}>
                  <Text type="code" color={r.paid ? undefined : "secondary"}>
                    {dollarsLabel(r.paid)}
                  </Text>
                </MetadataListItem>
              ))}
            </MetadataList>
          </VStack>
          <VStack gap={2}>
            <Heading level={2}>Where they came from</Heading>
            {s.sources.length ? (
              <MetadataList>
                {s.sources.map((r) => (
                  <MetadataListItem key={r.source} label={r.source}>
                    {r.leads} in · {r.booked} booked{r.paid ? ` · ${dollarsLabel(r.paid)} paid` : ""}
                  </MetadataListItem>
                ))}
              </MetadataList>
            ) : (
              <Text color="secondary">Nothing yet.</Text>
            )}
          </VStack>
          <VStack gap={2}>
            <Heading level={2}>Why they were lost</Heading>
            {s.lost.length ? (
              <MetadataList>
                {s.lost.map((r) => (
                  <MetadataListItem key={r.reason} label={r.reason}>
                    {r.n}
                  </MetadataListItem>
                ))}
              </MetadataList>
            ) : (
              <Text color="secondary">None lost.</Text>
            )}
          </VStack>
          {LEAD_RULES && s.dropped ? (
            <VStack gap={2}>
              <Heading level={2}>Where they dropped off</Heading>
              {s.dropped.length ? (
                <MetadataList>
                  {s.dropped.map((r) => (
                    <MetadataListItem key={r.stage} label={r.stage}>
                      {r.lost} lost · {r.declined} declined
                    </MetadataListItem>
                  ))}
                </MetadataList>
              ) : (
                <Text color="secondary">None lost.</Text>
              )}
            </VStack>
          ) : null}
          <VStack gap={2}>
            <Heading level={2}>By stage</Heading>
            <MetadataList>
              {STAGES.map((st) => (
                <MetadataListItem key={st} label={st}>
                  {s.stages[st] ?? 0}
                </MetadataListItem>
              ))}
            </MetadataList>
          </VStack>
        </VStack>
      )}
    </Page>
  );
}

/** A shared /admin panel inside the desk. */
export function PanelDesk({ which }: { which: "traffic" | "seo" }) {
  return (
    <Page bare meta={which === "traffic" ? "Cloudflare" : "Search"} title="Numbers">
      <React.Suspense
        fallback={
          <Text type="code" size="sm" color="secondary">
            Loading
          </Text>
        }
      >
        {which === "traffic" ? <AdminTraffic /> : <AdminSeo />}
      </React.Suspense>
    </Page>
  );
}
