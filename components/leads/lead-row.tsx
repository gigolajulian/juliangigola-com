"use client";

/* ── the phone's one lead row (lib/flags/leadsios.ts) ─────────────
 * Today's queue, the Leads list and the Calendar all draw a lead this way on an iPhone:
 * a dot, one line for the name (the time they wrote at its end), the shoot and stage, and one line for the next step.
 * A line that does not fit is cut on a whole word with an ellipsis (`cutWords`), as the mock did; Astryx's own
 * `maxLines` cuts through a word.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { VStack } from "@astryxdesign/core/Layout";
import type { Swipe } from "@astryxdesign/core/Swipe";
import { ListItem } from "@astryxdesign/core/List";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { cutWords, WordFit } from "@/components/leads/word-fit";
import { PeekCtx, useHoverPeek, usePeek } from "@/components/leads/peek";
import { MailDot } from "@/components/leads/mail-state";
import { About, Age, joinParts } from "@/components/leads/row";
import { date } from "@/components/leads/lead-panel";
import { LEADS_IOS } from "@/lib/flags/leadsios";
import { ago, nextStep, now, stageWord, type Size } from "@/lib/leads/lead-desk";
import { isLate, shootTag, type LeadSummary } from "@/lib/leads/leads";

export { cutWords, WordFit };

/** The desk's swipes for a row, when it has any: right is Reply, left is Snooze and Done. */
export const SwipeCtx = React.createContext<((l: LeadSummary) => Swipe) | null>(null);

/** The phone layout of this change: on a phone, with the flag on. Read at render, so a test can flip the flag. */
export const iosPhone = (size: Size) => LEADS_IOS && size === "phone";

/** When they last wrote, short enough to leave the name its line; a late lead says so in red. */
function When({ l }: { l: LeadSummary }) {
  if (isLate(l, now())) return <Age l={l} />;
  return (
    <Text type="code" size="xsm" color={l.mail?.in ? "accent" : "secondary"} hasTabularNumbers>
      {ago(l.mail?.at ?? l.lastAt)}
    </Text>
  );
}

/**
 * One lead as a phone row. `right` replaces the time they wrote (the Calendar puts the hour there), `meta` the shoot and stage line.
 * `swipe`, `rowProps` and `end` are for the peek and swipes (PRs B and C).
 */
export function LeadRow({
  l,
  open,
  waiting,
  right,
  meta,
  note,
  ...rest
}: {
  l: LeadSummary;
  open: (l: LeadSummary) => void;
  waiting?: boolean;
  right?: React.ReactNode;
  meta?: string;
  /** Replaces the next-step line with plain grey words (Today's hit-them-up case). */
  note?: string;
} & Omit<React.ComponentProps<typeof ListItem>, "label" | "onClick" | "startContent" | "description" | "align">) {
  const step = nextStep(l);
  const line = note ?? step ?? (waiting ? "Waiting on them" : null);
  const onPeek = React.useContext(PeekCtx);
  const swipeOf = React.useContext(SwipeCtx);
  const peek = usePeek(l, (a, x) => (onPeek ? onPeek(a, x) : open(x)));
  // with a mouse the same card shows on a rest (lib/flags/deskhover.ts); the phone's hold owns the row where there is a PeekCtx
  const hover = useHoverPeek(l, open, !onPeek);
  return (
    <>
    <ListItem
      {...rest}
      {...(swipeOf && !rest.swipe ? { swipe: swipeOf(l) } : null)}
      {...(onPeek ? peek.row : hover.row)}
      align="first-line"
      onClick={() => !peek.clicked() && open(l)}
      startContent={<StatusDot variant={l.unread ? "accent" : "neutral"} label={l.unread ? "New" : "Read"} />}
      label={
        // plain boxes with min-width 0: the name must be narrower than the row for WordFit to have a line to cut
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <div style={{ flex: "0 1 auto", minWidth: 0, overflow: "hidden" }}>
            <Text type="large" weight="semibold">
              <WordFit text={l.name || l.email} lines={1} />
            </Text>
          </div>
          <MailDot email={l.email} />
          <span style={{ flex: 1 }} />
          <span data-row-age style={{ flexShrink: 0, whiteSpace: "nowrap" }}>
            {right ?? <When l={l} />}
          </span>
        </div>
      }
      description={
        <VStack gap={0.5}>
          <About>{meta ?? joinParts([l.kind ? shootTag(l.kind) : null, stageWord(l), l.when ? date(l.when) : null])}</About>
          {line ? (
            <div style={{ minWidth: 0, overflow: "hidden" }}>
              <Text type="body" size="sm" color={step && !note ? "accent" : "secondary"} weight={step && !note ? "medium" : undefined}>
                <WordFit text={line} lines={1} />
              </Text>
            </div>
          ) : null}
        </VStack>
      }
    />
    {onPeek ? peek.layer : hover.layer}
    </>
  );
}
