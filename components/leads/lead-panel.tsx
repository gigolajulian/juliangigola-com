import * as React from "react";
import { HStack, VStack, StackItem, Card } from "@astryxdesign/core/Layout";
import { Grid } from "@astryxdesign/core/Grid";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Eyebrow } from "@/components/leads/desk-nav";
import { ResizablePanel } from "@/components/leads/resizable-panel";
import { Cadence, Conversation, LeadStrip, threadOf } from "@/components/leads/conversation";
import { ago, dateTimeLabel, deskCall, nextStep, now } from "@/lib/leads/lead-desk";
import { leadView } from "@/lib/leads/lead-view";
import { formDateLabel, formFacts } from "@/lib/leads/form-facts";
import { sessionLabel } from "@/lib/leads/shoot-day";
import { usd } from "@/lib/leads/invoice";
import { adminCall } from "@/lib/admin/admin-call";
import { FailedRetry, LoadingRows } from "@/components/leads/states";
import { proofApi, proofStatus, type ProofRow } from "@/lib/proofs/proof-desk";
import { pacificFormat } from "@/lib/time-zone";
import { listStage, shootTag, suggestLine, STAGES, type Lead, type LeadSummary, type Stage as StageName } from "@/lib/leads/leads";
import type { Enquiry } from "@/lib/leads/enquiry";
import type { Said } from "@/lib/leads/reply/thread";

const ROAD: readonly StageName[] = STAGES.filter((s) => s !== "Lost");
export const date = (iso: string) =>
  pacificFormat({ weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/** Where it is on the way to Delivered; none once it is lost or turned down. */
export function Stage({ l }: { l: LeadSummary }) {
  const at = ROAD.indexOf(listStage(l));
  return at >= 0 ? <ProgressBar label="Stage" isLabelHidden value={at + 1} max={ROAD.length} /> : null;
}

type Full = { lead: Lead; said?: Said[]; message?: Enquiry | null; proofs?: ProofRow[] };

/** The whole lead behind the picked row: its record with the desk's words, their form message and their galleries. Reads only, marks nothing seen. */
function useFull(id: string | undefined) {
  // Kept with the id it was read for, so a new pick shows nothing stale while its own read lands.
  const [full, setFull] = React.useState<(Full & { id: string }) | null>(null);
  const [failedId, setFailedId] = React.useState<string | null>(null);
  const [again, setAgain] = React.useState(0);
  React.useEffect(() => {
    let live = true;
    if (!id) return;
    deskCall<{ lead: Lead; said?: Said[] }>({ path: `?id=${encodeURIComponent(id)}` })
      .then(async ({ lead, said }) => {
        const ref = [...lead.events].reverse().find((e) => e.kind === "inquiry" && e.ref)?.ref;
        const [message, proofs] = await Promise.all([
          ref ? adminCall<{ enquiry: Enquiry }>(`/api/inbox?key=${encodeURIComponent(ref)}`).then((m) => m.enquiry, () => null) : null,
          proofApi<{ proofs: ProofRow[] }>({ path: "/list" }).then((o) => o.proofs, () => undefined),
        ]);
        if (live) setFull({ id, lead, said, message, proofs });
      })
      .catch(() => live && setFailedId(id));
    return () => void (live = false);
  }, [id, again]);
  return { full: full?.id === id ? full : null, failed: !!id && failedId === id, retry: () => (setFailedId(null), setAgain((n) => n + 1)) };
}

/** Booking, money, deliverables, contact and tasks: the facts beside the conversation. */
function Facts({ sel, full }: { sel: LeadSummary; full: Full }) {
  const { lead } = full;
  const v = leadView(lead, sel, [], now());
  const form = formFacts(full.message);
  const phone = v.phone ?? form.phone;
  const mine = (full.proofs ?? []).filter((p) => p.email && p.email.toLowerCase() === lead.email.toLowerCase());
  const open = (lead.tasks ?? []).filter((t) => !t.doneAt);
  const group = (title: string, items: [string, React.ReactNode][]) => (
    <VStack gap={1}>
      <Eyebrow>{title}</Eyebrow>
      <MetadataList>
        {items.map(([k, val]) => (
          <MetadataListItem key={k} label={k}>
            {val}
          </MetadataListItem>
        ))}
      </MetadataList>
    </VStack>
  );
  return (
    <VStack gap={4}>
      {group("BOOKING", [
        ["Shoot", shootTag(lead.kind === "session" && form.shoot ? form.shoot : lead.kind) ?? "Not set"],
        ...(lead.suggest ? ([["Suggested", suggestLine(lead.suggest)]] as [string, React.ReactNode][]) : []),
        ["Date", sessionLabel(lead) ? sessionLabel(lead) : form.date ? `${formDateLabel(form.date)}, from their message` : "Not booked"],
      ])}
      {group("MONEY", [
        ["Quote", lead.quote !== undefined ? usd(lead.quote) : "None yet"],
        ["Deposit", lead.deposit ? "Paid" : "Not paid"],
        ...(v.owed !== undefined ? ([["Left", usd(Math.max(0, v.owed))]] as [string, React.ReactNode][]) : []),
      ])}
      {group("DELIVERABLES", [
        ["Gallery", mine.length ? mine.map((p) => `${p.name}: ${proofStatus(p)}`).join(", ") : full.proofs ? "Not started" : "Did not load"],
        ["Edits due", lead.deliver?.due ?? "Not set"],
      ])}
      {group("CONTACT", [
        ["Email", lead.email],
        ...(phone ? ([["Phone", v.phone ? phone : `${phone}, from their message`]] as [string, React.ReactNode][]) : []),
        ...(v.ig ? ([["Instagram", v.ig]] as [string, React.ReactNode][]) : []),
      ])}
      <VStack gap={1}>
        <Eyebrow>TASKS</Eyebrow>
        {open.length ? open.map((t) => <Text key={t.id} type="body">{t.text}</Text>) : <Text type="supporting">None. Press T on the lead to add one.</Text>}
      </VStack>
    </VStack>
  );
}

/** The lead picked in the list as a conversation: whose turn, the next step, both sides of the mail, the facts beside it. */
export function OpenLeadPanel({
  sel,
  waiting,
  open,
  snooze,
}: {
  sel: LeadSummary;
  waiting: boolean;
  open: () => void;
  snooze: () => void;
}) {
  const { full, failed, retry } = useFull(sel.id);
  const lines = full ? threadOf(sel.name, full.lead.events, full.said, full.message) : [];
  return (
    <ResizablePanel id="list" width={400} label="Open lead">
      <VStack gap={5}>
        <VStack gap={2}>
          <Eyebrow>
            {[sel.kind ? shootTag(sel.kind)?.toUpperCase() : null, sessionLabel(sel) ?? null].filter(Boolean).join(" · ") || "LEAD"}
          </Eyebrow>
          <Heading level={2}>{sel.name}</Heading>
          <LeadStrip l={full?.lead ?? sel} events={full?.lead.events} />
          <Stage l={sel} />
        </VStack>
        <Card variant="muted" padding={4}>
          <VStack gap={3}>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">
                Next step
              </Text>
              <Text type="large" weight="bold">
                {nextStep(sel) ?? (waiting ? "Waiting on them" : "Reply")}
              </Text>
            </VStack>
            {full ? <Cadence l={full.lead} /> : null}
            <HStack gap={2}>
              <Button label={nextStep(sel) === "Reply" ? "Write reply" : (nextStep(sel) ?? "Open lead")} variant="secondary" onClick={open} />
              <Button label="Snooze" variant="ghost" onClick={snooze} />
            </HStack>
          </VStack>
        </Card>
        {full ? (
          // Two columns once the panel is wide enough for both (about 640 px), one below that.
          <Grid columns={{ minWidth: 300, max: 2 }} gap={5} align="start">
            <VStack gap={3}>
              <HStack gap={2} vAlign="center">
                <StackItem size="fill">
                  <Heading level={3}>Conversation</Heading>
                </StackItem>
                <Text type="code" size="xsm" color="secondary">
                  {lines.length} {lines.length === 1 ? "mail" : "mails"}
                </Text>
              </HStack>
              <Conversation lines={lines} />
            </VStack>
            <Facts sel={sel} full={full} />
          </Grid>
        ) : failed ? (
          <FailedRetry what="the conversation" rows={3} onRetry={retry} />
        ) : sel.snippet ? (
          <VStack gap={2}>
            <Eyebrow>LAST MESSAGE · {ago(sel.lastAt).toUpperCase()} AGO</Eyebrow>
            <Text type="body">{sel.snippet}</Text>
          </VStack>
        ) : (
          <LoadingRows kind="agenda" rows={3} />
        )}
        <Button label="Open lead" variant="secondary" onClick={open} />
      </VStack>
    </ResizablePanel>
  );
}
