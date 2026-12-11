"use client";

/**
 * A lead as a conversation: both sides in order, the words where the reply desk holds them
 * (`said`, from GET /api/leads?id=), the subject line where it does not. Plus the strip over it:
 * whose turn it is and for how long, the stage as N of 9, where they came from.
 * Used on the lead page's rail and in the Leads list's open lead panel.
 */
import * as React from "react";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Token } from "@astryxdesign/core/Token";
import { Text } from "@astryxdesign/core/Text";
import { ago, dateTimeLabel, now } from "@/lib/leads/lead-desk";
import { formFacts } from "@/lib/leads/form-facts";
import { DAY_MS } from "@/lib/time-zone";
import { cadenceOf, lastMail, MAX_NUDGES, STAGES, type Lead, type LeadEvent, type LeadSummary, type Stage } from "@/lib/leads/leads";
import type { Enquiry } from "@/lib/leads/enquiry";
import type { Said } from "@/lib/leads/reply/thread";

const ROAD: readonly Stage[] = STAGES.filter((s) => s !== "Lost");

export type Line = { at: string; side: "them" | "me"; head: string; text: string; subjectOnly?: boolean };

/** The conversation, oldest first. The site's alert to hello@ about them is left out: it is not a word between them. */
export function threadOf(name: string, events: LeadEvent[], said: Said[] = [], message?: Enquiry | null): Line[] {
  const words = new Map(said.map((x) => [x.id, x]));
  const first = name.split(" ")[0] || name;
  const lines: Line[] = [];
  if (message?.message.trim()) {
    // A service page's form says "session" and names the shoot in its detail.
    const shoot = formFacts(message).shoot ?? message.type;
    lines.push({ at: message.at, side: "them", head: `${first} · the form${shoot ? `, ${shoot}` : ""}`, text: message.message.trim() });
  }
  for (const e of events) {
    if (e.kind === "wrote" || e.kind === "replied") {
      const body = e.ref ? words.get(e.ref) : undefined;
      if (e.ref) words.delete(e.ref);
      const side = e.kind === "wrote" ? "them" : "me";
      lines.push({
        at: e.at,
        side,
        head: side === "them" ? first : "You",
        text: body?.text.trim() || e.note || "(no subject)",
        subjectOnly: !body,
      });
    } else if (e.kind === "mail" && e.mail?.to === "client") {
      lines.push({ at: e.at, side: "me", head: "The site", text: e.note ?? "An email", subjectOnly: true });
    }
  }
  // Words the desk holds whose timeline line has rolled off the last 50 events.
  for (const x of words.values())
    lines.push({ at: new Date(x.at).toISOString(), side: x.side, head: x.side === "them" ? first : "You", text: x.text.trim() });
  return lines.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** Whose move it is, from the last mail either way: "Your move · 2 h" or "Waiting on them · 3 d". */
export function turnOf(events: LeadEvent[]): { mine: boolean; text: string } | null {
  const last = lastMail(events);
  return last ? { mine: last.in, text: `${last.in ? "Your move" : "Waiting on them"} · ${ago(last.at)}` } : null;
}

/** Whose turn, the stage as N of 9, and the source (off where the page already names it). */
export function LeadStrip({ l, events, source = true }: { l: LeadSummary | Lead; events?: LeadEvent[]; source?: boolean }) {
  const turn = events ? turnOf(events) : null;
  const at = ROAD.indexOf(l.stage);
  const from = source && "source" in l ? l.source : undefined;
  return (
    <HStack gap={2} wrap="wrap">
      {turn ? <Badge label={turn.text} variant={turn.mine ? "info" : "neutral"} /> : null}
      <Badge label={at >= 0 ? `${l.stage} · ${at + 1} of ${ROAD.length}` : l.stage} variant="neutral" />
      {from ? <Badge label={`came from ${from}`} variant="neutral" /> : null}
    </HStack>
  );
}

export function Conversation({ lines }: { lines: Line[] }) {
  if (!lines.length) return <Text type="supporting">No mail with them yet.</Text>;
  return (
    <VStack gap={2}>
      {lines.map((m, i) => (
        <Card key={i} variant={m.side === "them" ? "muted" : "default"} padding={3}>
          <VStack gap={1}>
            <Text type="code" size="xsm" color="secondary">
              {m.head} · {dateTimeLabel(m.at)}
            </Text>
            <Text type="body" color={m.subjectOnly ? "secondary" : undefined}>
              <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.subjectOnly ? `Subject: ${m.text}` : m.text}</span>
            </Text>
          </VStack>
        </Card>
      ))}
    </VStack>
  );
}

/** A quote's follow-up cadence as one line of marks: sent ones plain, the one due now in the accent,
    the rest grey with their day. None by default: he adds each nudge on a day he picks (`onNudges`, the lead page),
    and takes one off before it is sent. Drafts only: each nudge opens as a draft he sends. */
export function Cadence({
  l,
  onNudges,
}: {
  l: Pick<Lead, "stage" | "stageAt" | "events" | "nudges">;
  onNudges?: (days: string[]) => void;
}) {
  const marks = cadenceOf(l, now());
  if (!marks) return null;
  const day = (iso: string) =>
    new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" });
  const days = l.nudges ?? [];
  const add = (iso: string) => onNudges?.([...days, iso]);
  return (
    <VStack gap={1}>
      <HStack gap={1} wrap="wrap" vAlign="center">
        {marks.map((m) => {
          const label = `${m.label} · ${m.state === "due" ? "now" : day(m.at)}`;
          return m.day && onNudges ? (
            <Token key={m.label} label={label} size="sm" onRemove={() => onNudges(days.filter((d) => d !== m.day))} />
          ) : (
            <Badge key={m.label} label={label} variant={m.state === "due" ? "info" : "neutral"} />
          );
        })}
      </HStack>
      {onNudges && days.length < MAX_NUDGES ? (
        <HStack gap={1} wrap="wrap" vAlign="center">
          <Text type="supporting" size="xsm" color="secondary">
            Add nudge
          </Text>
          {[3, 7].map((n) => (
            <Button
              key={n}
              label={`+${n} days`}
              size="sm"
              variant="ghost"
              onClick={() => add(new Date(now() + n * DAY_MS).toISOString())}
            />
          ))}
          <DateInput
            label="Add nudge on"
            isLabelHidden
            size="sm"
            min={new Date(now() + DAY_MS).toISOString().slice(0, 10) as never}
            onChange={(v) => v && add(new Date(`${v}T09:00:00`).toISOString())}
          />
        </HStack>
      ) : null}
      <Text type="supporting" size="xsm" color="secondary">
        {days.length ? "Starts again each time they write. Drafts only, you send." : "No nudges unless you add one. Drafts only, you send."}
      </Text>
    </VStack>
  );
}
