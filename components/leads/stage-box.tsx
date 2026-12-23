"use client";

/* The Stage box on a lead (lib/flags/leadrules.ts): the stage and the whole list behind it, a mark for each of the nine,
 * and one button for the next stage, which names what is missing. The server decides: the page may not have the whole log. */

import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { confirmNeeds, needsText } from "@/lib/leads/job";
import { stageLabel } from "@/lib/leads/lead-desk";
import { isStage, listStage, rank, STAGES, type Lead, type LeadEvent, type Stage } from "@/lib/leads/leads";

const ROAD = STAGES.filter((s) => s !== "Lost");

export function StageBox({ lead, log, setStage }: { lead: Lead; log: LeadEvent[] | null; setStage: (s: Stage) => void }) {
  // Closed: its stage in words, no place on the road and no next step until it is opened again.
  const at = ROAD.indexOf(listStage(lead) as (typeof ROAD)[number]);
  const next = at >= 0 ? ROAD[at + 1] : undefined;
  const needs = confirmNeeds(lead, log ?? []);
  // Asked only of a lead not booked yet (`patchLead`).
  const gap = rank(lead.stage) < rank("Confirmed") || lead.stage === "Lost" ? needsText(needs) : "";
  const blocked = next === "Confirmed" && !!gap;
  return (
    <Card padding={3}>
      <VStack gap={3}>
        {/* The picker's own padding taken back, so the name starts where the bar does. */}
        <div style={{ marginInline: -12 }}>
          <Selector
            label="Stage"
            isLabelHidden
            variant="ghost"
            size="lg"
            width="100%"
            value={lead.stage}
            onChange={(v) => isStage(v) && setStage(v)}
            options={(lead.stage === "Lost" ? [...STAGES] : ROAD).map((s) => ({
              value: s,
              label: s,
              ...(s === "Confirmed" && gap ? { description: `Needs ${gap}` } : {}),
            }))}
            renderValue={() => (
              <HStack gap={2} vAlign="center">
                <StackItem size="fill">
                  <Text type="large" weight="semibold">
                    {stageLabel(lead)}
                  </Text>
                </StackItem>
                {at >= 0 ? (
                  <Text type="code" size="xsm" color="secondary">
                    {at + 1} of {ROAD.length}
                  </Text>
                ) : null}
              </HStack>
            )}
          />
        </div>
        {at >= 0 ? (
          <HStack gap={1} aria-hidden>
            {ROAD.map((s, i) => (
              <span
                key={s}
                style={{
                  flex: 1,
                  height: 4,
                  borderRadius: 2,
                  background: i <= at ? "var(--color-accent)" : "var(--color-background-muted)",
                }}
              />
            ))}
          </HStack>
        ) : null}
        {next === "Confirmed" ? (
          <HStack gap={4} wrap="wrap">
            {(
              [
                ["Shoot date", needs.date],
                ["Deposit", needs.paid],
              ] as const
            ).map(([label, missing]) => (
              <HStack key={label} gap={2} vAlign="center">
                <StatusDot variant={missing ? "neutral" : "success"} label={missing ? "Missing" : "Done"} />
                <Text>{label}</Text>
              </HStack>
            ))}
          </HStack>
        ) : null}
        {next ? (
          <Button
            label={blocked ? `Needs ${gap}` : `Move to ${next}`}
            variant={blocked ? "secondary" : "primary"}
            width="100%"
            onClick={() => setStage(next)}
          />
        ) : at >= 0 ? (
          <Text color="secondary">Finished.</Text>
        ) : null}
      </VStack>
    </Card>
  );
}
