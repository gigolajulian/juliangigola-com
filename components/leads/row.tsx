"use client";

/* ── a lead's row, as Today and the Leads list both draw it ───────
 * The name, one readable line in normal case, the next step in teal.
 * A late lead says so in red text.
 * ─────────────────────────────────────────────────────────────── */

import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { isLate, listStage, STAGES, type LeadSummary } from "@/lib/leads/leads";
import { ago, nextStep, now } from "@/lib/leads/lead-desk";

/** "Consultation · Call booked · Sat, Nov 14, 12:00 PM": whatever parts there are. */
export const joinParts = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");

export function About({ children }: { children: React.ReactNode }) {
  return (
    <Text type="body" size="sm" color="secondary" maxLines={1}>
      {children}
    </Text>
  );
}

/**
 * Which lead a row or card is, for the LEADS desktop app's right-click Status menu: the app finds this mark
 * under the pointer and sends `leads:stage` back (LeadsDesk). `display: contents`, so it draws nothing.
 */
export function LeadMark({ l, children }: { l: LeadSummary; children: React.ReactNode }) {
  return (
    <span data-lead-id={l.id} data-lead-stage={listStage(l)} data-lead-stages={STAGES.join("|")} style={{ display: "contents" }}>
      {children}
    </span>
  );
}

/** Time since they last wrote; a late lead (lib/leads isLate) says so. */
export function Age({ l }: { l: LeadSummary }) {
  return (
    <LeadMark l={l}>
      {isLate(l, now()) ? (
        <span style={{ color: "var(--color-text-error)" }}>
          <Text type="code" size="xsm" color="inherit" hasTabularNumbers>
            {ago(l.lastAt)} late
          </Text>
        </span>
      ) : (
        <Text type="code" size="xsm" color={l.mail?.in ? "accent" : "secondary"} hasTabularNumbers>
          {l.mail ? `${l.mail.in ? "they wrote" : "you wrote"} · ${ago(l.mail.at)}` : ago(l.lastAt)}
        </Text>
      )}
    </LeadMark>
  );
}

/** The one next step in teal; money stuck as an error dot; grey when the ball is with them. */
export function Next({ l, waiting }: { l: LeadSummary; waiting?: boolean }) {
  const bad = l.flags?.includes("stuck") ? "Deposit stuck" : l.flags?.includes("no-deposit") ? "No deposit" : null;
  if (bad)
    return (
      <Text type="body" size="sm" color="secondary">
        <StatusDot variant="error" label="Money stuck" /> {bad}
      </Text>
    );
  const step = nextStep(l);
  if (!step)
    return waiting ? (
      <Text type="body" size="sm" color="secondary">
        Waiting on them
      </Text>
    ) : null;
  return (
    <Text type="body" weight="semibold" color="accent">
      {step} →
    </Text>
  );
}
