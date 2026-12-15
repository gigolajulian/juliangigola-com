"use client";

/* ── the phone's one lead row (lib/flags/leadsios.ts) ─────────────
 * Today's queue, the Leads list and the Calendar all draw a lead this way on an iPhone:
 * a dot, one line for the name (the time they wrote at its end), the shoot and stage, and one line for the next step.
 * A line that does not fit is cut on a whole word with an ellipsis (`cutWords`), as the mock did; Astryx's own
 * `maxLines` cuts through a word.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { VStack } from "@astryxdesign/core/Layout";
import { ListItem } from "@astryxdesign/core/List";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { MailDot } from "@/components/leads/mail-state";
import { About, Age, joinParts } from "@/components/leads/row";
import { date } from "@/components/leads/lead-panel";
import { LEADS_IOS } from "@/lib/flags/leadsios";
import { ago, nextStep, now, type Size } from "@/lib/leads/lead-desk";
import { isLate, shootTag, type LeadSummary } from "@/lib/leads/leads";

/** The phone layout of this change: on a phone, with the flag on. Read at render, so a test can flip the flag. */
export const iosPhone = (size: Size) => LEADS_IOS && size === "phone";

/** The longest start of `text` that `fits`, in whole words, with an ellipsis; all of it when it fits. */
export function cutWords(text: string, fits: (s: string) => boolean): string {
  if (fits(text)) return text;
  const words = text.split(" ");
  const cut = (n: number) => `${words.slice(0, n).join(" ").replace(/[,.;:]$/, "")}…`;
  let lo = 1;
  let hi = words.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (fits(cut(mid))) lo = mid;
    else hi = mid - 1;
  }
  return cut(lo);
}

/** `text` in `lines` lines, cut on a whole word. It measures after layout and again when its width changes. */
export function WordFit({ text, lines }: { text: string; lines: 1 | 2 }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [shown, setShown] = React.useState(text);
  const [width, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = ref.current;
    const node = el?.firstChild;
    if (!el || !node) return;
    const line = parseFloat(getComputedStyle(el).lineHeight);
    // No layout (jsdom, a hidden page): nothing to measure
    if (!line || !el.clientWidth) return setShown(text);
    const over = () => (lines === 1 ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > line * lines + 1);
    const fits = (s: string) => ((node.nodeValue = s), !over());
    const out = cutWords(text, fits);
    node.nodeValue = out;
    setShown(out);
  }, [text, lines, width]);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <span
      ref={ref}
      style={{
        display: "block",
        overflow: "hidden",
        overflowWrap: "anywhere",
        // one line: a single word longer than the line still ends in an ellipsis
        ...(lines === 1 ? { whiteSpace: "nowrap", textOverflow: "ellipsis", overflowWrap: "normal" } : {}),
      }}
    >
      {shown}
    </span>
  );
}

/** When they last wrote, short enough to leave the name its line; a late lead keeps its badge. */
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
  ...rest
}: {
  l: LeadSummary;
  open: (l: LeadSummary) => void;
  waiting?: boolean;
  right?: React.ReactNode;
  meta?: string;
} & Omit<React.ComponentProps<typeof ListItem>, "label" | "onClick" | "startContent" | "description" | "align">) {
  const step = nextStep(l);
  const line = step ?? (waiting ? "Waiting on them" : null);
  return (
    <ListItem
      {...rest}
      align="first-line"
      onClick={() => open(l)}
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
          <About>{meta ?? joinParts([l.kind ? shootTag(l.kind) : null, l.stage, l.when ? date(l.when) : null])}</About>
          {line ? (
            <div style={{ minWidth: 0, overflow: "hidden" }}>
              <Text type="body" size="sm" color={step ? "accent" : "secondary"} weight={step ? "medium" : undefined}>
                <WordFit text={line} lines={1} />
              </Text>
            </div>
          ) : null}
        </VStack>
      }
    />
  );
}
