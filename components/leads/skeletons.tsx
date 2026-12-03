"use client";

/* ── the desk before its data: grey blocks where the rows will land ──────
 * Behind ?swipeback=1 with the rest of the desk motion (Julian's mock,
 * 2026-12-02). Real ListItems with Astryx's Skeleton for their text, so each
 * row is the height and padding of the row that replaces it and nothing moves
 * when the list lands. The pulse waits 300 ms (a fast load shows nothing) and
 * staggers by row; reduced motion holds it still (Astryx's own).
 * ─────────────────────────────────────────────────────────────────────── */

import { VStack } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Skeleton } from "@astryxdesign/core/Skeleton";

/** Lead rows as they will draw: a dot, the name, then one or two lines under it. */
export function SkeletonRows({ n = 3, lines = 2 }: { n?: number; lines?: number }) {
  return (
    <List hasDividers aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <ListItem
          key={i}
          align="first-line"
          startContent={<Skeleton width={8} height={8} radius="rounded" index={i * 3} />}
          label={<Skeleton width={`${46 - ((i * 13) % 18)}%`} height={18} radius={1} index={i * 3} />}
          description={
            <VStack gap={1}>
              {Array.from({ length: lines }, (_, j) => (
                <Skeleton key={j} width={`${j ? 34 : 58 - ((i * 7) % 15)}%`} height={12} radius={1} index={i * 3 + j + 1} />
              ))}
            </VStack>
          }
        />
      ))}
    </List>
  );
}

/** One line of text still to come, at the height of `size` px type. */
export const SkeletonLine = ({ width, size = 16, index = 0 }: { width: number | string; size?: number; index?: number }) => (
  <Skeleton width={width} height={Math.round(size * 0.75)} radius={1} index={index} />
);
