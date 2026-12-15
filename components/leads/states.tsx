"use client";

/* ── loading, empty and failed, one way for every desk screen ─────────────
 * The three look the same size: each sits in a box as tall as the grey rows
 * it stands in for (`rows` x ROW), so a list landing, an empty line or a
 * failed read swaps in without the page under it moving. The section header
 * stays with the caller. A failure says what did not load and offers Retry;
 * the error text itself is never shown. Reduced motion is Astryx's own, via
 * the Skeleton in skeletons.tsx.
 * ─────────────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { SkeletonRows } from "@/components/leads/skeletons";

/** About one lead or agenda row, in px. */
const ROW = 64;
const box = (rows: number): React.CSSProperties => ({ minHeight: rows * ROW });

/** Grey rows shaped like the list that replaces them. */
export function LoadingRows({ rows = 2, kind, snippet }: { rows?: number; kind?: "lead" | "agenda"; snippet?: boolean }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" style={box(rows)}>
      <SkeletonRows n={rows} kind={kind} snippet={snippet} />
    </div>
  );
}

/** A plain line for a list with nothing in it: "No leads here yet." */
export function EmptyLine({ rows = 2, children }: { rows?: number; children: React.ReactNode }) {
  return (
    <div style={box(rows)}>
      <Text type="supporting" color="secondary">
        {children}
      </Text>
    </div>
  );
}

/** "Couldn't load leads." and a Retry that runs the read again, in the place that failed. */
export function FailedRetry({ what, onRetry, rows = 2 }: { what: string; onRetry: () => void; rows?: number }) {
  return (
    <div role="alert" style={box(rows)}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <Text color="secondary">{`Couldn't load ${what}.`}</Text>
        <Button label="Retry" variant="secondary" size="sm" onClick={onRetry} />
      </HStack>
    </div>
  );
}
