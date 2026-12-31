"use client";

/* Export CSV: pick the sets and a range, one download (`/api/export`, signed in by the Access cookie). A raw fetch, not
   adminBlob: the file's name comes from the route's content-disposition, and its own refusal words are shown. */

import * as React from "react";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { DATASETS, type Dataset } from "@/lib/admin/export-sets";
import { DAY_MS } from "@/lib/time-zone";
import { loadErrorText } from "@/lib/admin/admin-call";

const ABOUT: Record<Dataset, [string, string]> = {
  leads: ["Leads", "stage, source, dates, paid and open balance"],
  people: ["People", "every client and the people on their jobs"],
  invoices: ["Invoices", "number, client, total, left, settled"],
  quotes: ["Quotes", "number, client, total, invoiced as"],
  payments: ["Payments", "Stripe and paid by hand, undos as minus rows"],
  galleries: ["Galleries", "proofs and finals: dates, frames, picks, paid"],
  "gallery-activity": ["Gallery activity", "opens, picks, downloads, device, place"],
  bookings: ["Bookings", "session, time, deposit"],
  enquiries: ["Enquiries", "messages from the site"],
  tasks: ["Tasks", "open and done"],
};
const RANGES = { all: "All time", year: "This year", d90: "Last 90 days" } as const;
type Range = keyof typeof RANGES;
const sinceOf = (r: Range) =>
  r === "all" ? "" : r === "year" ? `${new Date().getFullYear()}-01-01` : new Date(Date.now() - 90 * DAY_MS).toISOString().slice(0, 10);

export function ExportDialog({
  isOpen,
  onOpenChange,
  initial = ["leads", "payments"],
}: {
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
  initial?: Dataset[];
}) {
  const [sets, setSets] = React.useState<string[]>(initial);
  const [range, setRange] = React.useState<Range>("all");
  const [note, setNote] = React.useState<string | null>(null);
  const download = async () => {
    setNote(null);
    const since = sinceOf(range);
    let r: Response, blob: Blob;
    try {
      r = await fetch(`/api/export?sets=${sets.join(",")}${since ? `&since=${since}` : ""}`, { cache: "no-store" });
      if (!r.ok)
        return setNote(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "The export failed. Try again.");
      blob = await r.blob();
    } catch (e) {
      return setNote(loadErrorText(e));
    }
    const name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "export.csv";
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onOpenChange(false);
  };
  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={460} purpose="form">
      {/* The header pulls itself out to the dialog's edge; the body below has its own inset, so the title stays in line with it. */}
      <DialogHeader
        title="Export CSV"
        subtitle="One file per item, in one zip when you pick more than one."
        onOpenChange={onOpenChange}
        style={{ marginInline: 0, marginBlockStart: 0 }}
      />
      <VStack gap={3} padding={4}>
        <SegmentedControl label="Range" value={range} onChange={(v) => setRange(v as Range)} size="sm">
          {(Object.entries(RANGES) as [Range, string][]).map(([v, l]) => (
            <SegmentedControlItem key={v} value={v} label={l} />
          ))}
        </SegmentedControl>
        <CheckboxList label="What to download" isLabelHidden value={sets} onChange={setSets} hasDividers density="compact">
          {DATASETS.map((d) => (
            <CheckboxListItem key={d} value={d} label={ABOUT[d][0]} description={ABOUT[d][1]} />
          ))}
        </CheckboxList>
        {note ? (
          <Text type="supporting" role="status">
            {note}
          </Text>
        ) : null}
        <HStack gap={2} hAlign="end" vAlign="center">
          <Text type="supporting">{sets.length === 1 ? "1 file" : `${sets.length} files`}</Text>
          <Button
            label={sets.length > 1 ? "Download zip" : "Download"}
            variant="primary"
            isDisabled={!sets.length}
            clickAction={download}
          />
        </HStack>
      </VStack>
    </Dialog>
  );
}
