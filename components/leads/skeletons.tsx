"use client";

/* ── the desk before its data: grey blocks where the rows will land ──────
 * Part of the desk motion, off with ?swipeback=0 (Julian's mock,
 * 2026-12-02). Real ListItems with Astryx's Skeleton for their text, so each
 * row is the height and padding of the row that replaces it and nothing moves
 * when the list lands. The pulse waits 300 ms (a fast load shows nothing) and
 * staggers by row; reduced motion holds it still (Astryx's own).
 * With lib/flags/leadlook.ts on, the blocks themselves wait 150 ms and fade in (WAIT_CSS); their room is there from the start.
 * ─────────────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Text } from "@astryxdesign/core/Text";
import { LEAD_LOOK } from "@/lib/flags/leadlook";

/** Spread on what holds a skeleton. One inside another fades once, with the outer. */
export const WAIT = LEAD_LOOK ? { "data-wait": "" } : {};
export const WAIT_CSS =
  "[data-wait]{animation:jg-wait 150ms linear 150ms both}[data-wait] [data-wait]{animation:none}@keyframes jg-wait{from{opacity:0}}@media (prefers-reduced-motion:reduce){[data-wait]{animation-duration:0s}}";

type TextLook = Pick<React.ComponentProps<typeof Text>, "type" | "size" | "weight">;

/** A line still to come, in the very line box of the text that replaces it (same type, size and weight, so the same
 *  height at every width), with the grey bar centred in it. */
export function SkeletonText({ width, index = 0, ...look }: TextLook & { width: number | string; index?: number }) {
  return (
    <div style={{ position: "relative" }} aria-hidden {...WAIT}>
      <Text {...look}>{" "}</Text>
      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center" }}>
        <Skeleton width={width} height="62%" radius={1} index={index} />
      </div>
    </div>
  );
}

/**
 * Rows as they will draw. "lead": a lead row (the name, what it is, the next step), with `snippet` their last words
 * between, as the Leads list shows beside a phone; "agenda": a This week row (what, then when).
 */
export function SkeletonRows({ n = 3, kind = "lead", snippet = false }: { n?: number; kind?: "lead" | "agenda"; snippet?: boolean }) {
  return (
    <List hasDividers aria-hidden {...WAIT}>
      {Array.from({ length: n }, (_, i) => {
        const k = i * 4;
        const w = (base: number) => `${base - ((i * 13) % 18)}%`;
        return kind === "agenda" ? (
          <ListItem
            key={i}
            label={<SkeletonText type="body" width={w(52)} index={k} />}
            description={<SkeletonText type="supporting" width={w(40)} index={k + 1} />}
          />
        ) : (
          <ListItem
            key={i}
            align="first-line"
            startContent={<Skeleton width={8} height={8} radius="rounded" index={k} />}
            label={
              <HStack gap={2} vAlign="center">
                <StackItem size="fill">
                  <SkeletonText type="large" weight="semibold" width={w(48)} index={k} />
                </StackItem>
              </HStack>
            }
            description={
              <VStack gap={1}>
                <SkeletonText type="body" size="sm" width={w(58)} index={k + 1} />
                {snippet ? <SkeletonText type="body" width={w(80)} index={k + 2} /> : null}
                <SkeletonText type="body" weight="semibold" width={w(30)} index={k + 3} />
              </VStack>
            }
          />
        );
      })}
    </List>
  );
}
