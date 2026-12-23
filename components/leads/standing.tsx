"use client";

/* ── the top of a lead's page (lib/flags/leadlook.ts) ─────────────
 * `LeadMeta`, under the name: where they came from and when they last wrote. `Standing`, over the page: where it stands, in plain
 * sentences from the record (`standingOf`), three lines until Show more.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { agoLong } from "@/lib/leads/lead-desk";
import { lastWrote } from "@/lib/leads/lead-view";
import type { Lead } from "@/lib/leads/leads";

/** `log`: the whole activity log, null until it loads. The line keeps its height while `lead` loads. */
export function LeadMeta({ lead, log }: { lead: Lead | null; log: Lead["events"] | null }) {
  const at = lead && lastWrote(lead, log);
  const parts = [lead?.source, at ? `last wrote ${agoLong(at)}` : at === null && lead ? "has not written" : null].filter(Boolean);
  return (
    <HStack gap={4} wrap="wrap">
      {(parts.length ? parts : ["\u00a0"]).map((p) => (
        <Text key={p} type="code" size="sm" color="secondary">
          {p}
        </Text>
      ))}
    </HStack>
  );
}

export function Standing({ text }: { text: string }) {
  const box = React.useRef<HTMLElement>(null);
  const [open, setOpen] = React.useState(false);
  const [cut, setCut] = React.useState(false);
  // Measured only while clamped: open, nothing is cut off and Show less has to stay.
  React.useLayoutEffect(() => {
    const el = box.current;
    if (!el || open) return;
    const read = () => setCut(el.scrollHeight > el.clientHeight + 1);
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, [open, text]);
  return (
    <VStack gap={1} hAlign="start">
      <div style={{ maxWidth: "72ch" }}>
        <Text ref={box} type="body" maxLines={open ? 0 : 3} hasTruncateTooltip={false} display="block">
          {text}
        </Text>
      </div>
      {cut ? (
        // Back by the button's own padding, so its words line up with the text.
        <div style={{ marginInlineStart: "calc(-1 * var(--spacing-3))" }}>
          <Button label={open ? "Show less" : "Show more"} variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)} />
        </div>
      ) : null}
    </VStack>
  );
}
