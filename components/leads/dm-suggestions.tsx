"use client";

/* ── Suggested from Instagram ─────────────────────────────────────
 * People from Muse's files, held as suggestions (`lib/leads/dm-suggest.ts`), not leads. Tick the ones to import, or
 * dismiss them; a dismissed person stays out of later files. One line until it is opened, so the leads stay on the first screen.
 * Renders nothing while there are none.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack, VStack, StackItem, Card } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { deskCall } from "@/lib/leads/lead-desk";
import { errorText } from "@/lib/utils";
import type { Suggestion } from "@/lib/leads/dm-suggest";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" });

export function DmSuggestions({ reload }: { reload: () => void }) {
  const [list, setList] = React.useState<Suggestion[]>([]);
  const [ticked, setTicked] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false);
  const [said, setSaid] = React.useState<string | null>(null);

  const fetchList = React.useCallback(() => {
    deskCall<{ suggestions: Suggestion[] }>({ path: "/import/suggest" })
      .then((o) => setList(Array.isArray(o.suggestions) ? o.suggestions : []))
      .catch(() => setList([]));
  }, []);
  React.useEffect(fetchList, [fetchList]);

  const toggle = (id: string, on: boolean) =>
    setTicked((t) => {
      const n = new Set(t);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  /** `pick`: ticked ones become leads. `drop`: dismissed, the ticked ones or all of them. */
  const settle = (pick: string[], drop: string[]) => {
    setBusy(true);
    setSaid(null);
    deskCall<{ added: number; updated: number; dismissed: number; failed: number }>({ path: "/import/suggest", method: "POST", body: JSON.stringify({ pick, drop }) })
      .then((c) => {
        setSaid([c.added + c.updated && `Imported ${c.added + c.updated}.`, c.dismissed && `Dismissed ${c.dismissed}.`, c.failed && `${c.failed} would not import.`].filter(Boolean).join(" "));
        setTicked(new Set());
        fetchList();
        if (c.added + c.updated) reload();
      })
      .catch((e: unknown) => setSaid(errorText(e)))
      .finally(() => setBusy(false));
  };

  if (!list.length && !said) return null;
  const ids = list.map((s) => s.id);
  const picked = ids.filter((id) => ticked.has(id));
  return (
    <Card padding={4}>
      <VStack gap={3}>
        {list.length ? (
          <Collapsible
            defaultIsOpen={false}
            trigger={
              <HStack gap={2} vAlign="center">
                <Heading level={2}>Suggested from Instagram</Heading>
                <Text type="supporting">{list.length}</Text>
              </HStack>
            }
          >
            <VStack gap={3} style={{ paddingTop: 12 }}>
              {list.map(({ id, item: d, match }) => (
                <HStack key={id} gap={3} vAlign="center">
                  <CheckboxInput label={`Import ${d.name}`} isLabelHidden size="sm" value={ticked.has(id)} isDisabled={busy} onChange={(on) => toggle(id, on)} />
                  <StackItem size="fill">
                    <VStack gap={0}>
                      <Text weight="semibold">
                        {d.name} {d.ig && d.ig !== d.name ? <Text type="supporting">{d.ig}</Text> : null}
                      </Text>
                      <Text type="supporting" color="secondary">
                        {[match && `Already on the desk as ${match}: adds to that lead`, d.kind, d.want ?? d.snippet, `last ${day(d.lastAt)}`].filter(Boolean).join(" · ")}
                      </Text>
                    </VStack>
                  </StackItem>
                </HStack>
              ))}
              <HStack gap={2}>
                <Button label={picked.length ? `Import ${picked.length}` : "Import"} variant="primary" size="sm" isDisabled={busy || !picked.length} onClick={() => settle(picked, [])} />
                <Button
                  label={picked.length ? `Dismiss ${picked.length}` : "Dismiss all"}
                  variant="secondary"
                  size="sm"
                  isDisabled={busy}
                  onClick={() => settle([], picked.length ? picked : ids)}
                />
              </HStack>
            </VStack>
          </Collapsible>
        ) : null}
        {said ? (
          <Text type="code" size="sm" color="secondary">
            {said}
          </Text>
        ) : null}
      </VStack>
    </Card>
  );
}
