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
import { Text } from "@astryxdesign/core/Text";
import { ago, dateTimeLabel, now, stageLabel } from "@/lib/leads/lead-desk";
import { formFacts } from "@/lib/leads/form-facts";
import { cadenceOf, lastMail, STAGES, type Lead, type LeadEvent, type LeadSummary, type Stage } from "@/lib/leads/leads";
import type { Enquiry } from "@/lib/leads/enquiry";
import type { Said } from "@/lib/leads/reply/thread";
import { LEAD_LOOK } from "@/lib/flags/leadlook";
import { Initial } from "@/components/leads/look";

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
      lines.push({ at: e.at, side, head: side === "them" ? first : "You", text: body?.text.trim() || e.note || "(no subject)", subjectOnly: !body });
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

/** The stage, whose turn and the source as one mono line: "Call booked, 3 of 9 · your move, 7 d · from email". */
export function LeadStrip({ l, events, source = true }: { l: LeadSummary | Lead; events?: LeadEvent[]; source?: boolean }) {
  const turn = events ? turnOf(events) : null;
  const at = ROAD.indexOf(l.stage);
  const from = source && "source" in l ? l.source : undefined;
  const parts = [
    at >= 0 && !l.outcome ? `${l.stage}, ${at + 1} of ${ROAD.length}` : stageLabel(l),
    turn ? turn.text.replace(" · ", ", ").replace(/^./, (c) => c.toLowerCase()) : null,
    from ? `from ${from.toLowerCase()}` : null,
  ].filter(Boolean);
  return (
    <Text type="code" size="sm" color="secondary">
      {parts.join(" · ")}
    </Text>
  );
}

const subjectKey = (t: string) => t.replace(/^(\s*(re|fwd?)\s*:)+/i, "").trim().toLowerCase();

/** Runs of back-to-back subject-only mails with the same subject (any side, "Re:" and "Fwd:" ignored) become one group; every other line stands alone. */
export function foldLines(lines: Line[]): Line[][] {
  const out: Line[][] = [];
  for (const m of lines) {
    const run = out[out.length - 1];
    const prev = run?.[run.length - 1];
    if (prev && m.subjectOnly && prev.subjectOnly && subjectKey(m.text) === subjectKey(prev.text)) run.push(m);
    else out.push([m]);
  }
  return out;
}

function Mail({ m }: { m: Line }) {
  if (LEAD_LOOK)
    return (
      <div className="jgl-msg">
        <Initial name={m.side === "them" ? m.head : "JG"} me={m.side === "me"} />
        <div>
          <p>
            <b>{m.head}</b>
            <time className="jgl-ag" dateTime={m.at} title={dateTimeLabel(m.at)}>
              {ago(m.at)}
            </time>
          </p>
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.subjectOnly ? `Subject: ${m.text}` : m.text}</p>
        </div>
      </div>
    );
  return (
    <Card variant={m.side === "them" ? "muted" : "default"} padding={3}>
      <VStack gap={1}>
        <Text type="code" size="xsm" color="secondary">
          {m.head} · {dateTimeLabel(m.at)}
        </Text>
        <Text type="body" color={m.subjectOnly ? "secondary" : undefined}>
          <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.subjectOnly ? `Subject: ${m.text}` : m.text}</span>
        </Text>
      </VStack>
    </Card>
  );
}

/** Repeated subject-only mails as one row: the subject, "3 mails · Nov 6", a chevron; it opens to the originals. */
function Folded({ run }: { run: Line[] }) {
  const [open, setOpen] = React.useState(false);
  const day = new Date(run[0].at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" });
  if (open) return <>{run.map((m, i) => <Mail key={i} m={m} />)}</>;
  return (
    <Card variant="muted" padding={3}>
      <button
        type="button"
        aria-expanded={false}
        onClick={() => setOpen(true)}
        style={{ all: "unset", cursor: "pointer", display: "block", width: "100%", boxSizing: "border-box" }}
      >
        <VStack gap={1}>
          <Text type="body" color="secondary">
            <span style={{ overflowWrap: "anywhere" }}>{`Subject: ${run[0].text}`}</span>
          </Text>
          <Text type="code" size="xsm" color="secondary">
            {run.length} mails · {day} ▸
          </Text>
        </VStack>
      </button>
    </Card>
  );
}

export function Conversation({ lines }: { lines: Line[] }) {
  if (!lines.length) return <Text type="supporting">No mail with them yet.</Text>;
  return (
    <VStack gap={2}>
      {foldLines(lines).map((run, i) => (run.length > 1 ? <Folded key={i} run={run} /> : <Mail key={i} m={run[0]} />))}
    </VStack>
  );
}

/** A quote's follow-up cadence as one line of marks: sent ones plain, the one due now in the accent,
    the rest grey with their day. Drafts only: each nudge opens as a draft he sends. */
export function Cadence({ l }: { l: Pick<Lead, "stage" | "outcome" | "stageAt" | "events"> }) {
  const marks = cadenceOf(l, now());
  if (!marks) return null;
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" });
  return (
    <VStack gap={1}>
      <HStack gap={1} wrap="wrap">
        {marks.map((m) => (
          <Badge
            key={m.label}
            label={`${m.label} · ${m.state === "due" ? "now" : day(m.at)}`}
            variant={m.state === "due" ? "info" : "neutral"}
          />
        ))}
      </HStack>
      <Text type="supporting" size="xsm" color="secondary">
        Starts again each time they write. Drafts only, you send.
      </Text>
    </VStack>
  );
}
