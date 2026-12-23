"use client";

/* The Stage box on a lead (lib/flags/leadrules.ts): the stage and the whole list behind it, a mark for each of the nine,
 * and one button for the next stage, which names what is missing. The server decides: the page may not have the whole log. */

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { DateInput } from "@astryxdesign/core/DateInput";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { TimeInput } from "@astryxdesign/core/TimeInput";
import { confirmNeeds, needsText, siteBooked } from "@/lib/leads/job";
import { ALL_RULES, type StageRules } from "@/lib/leads/deal-rules";
import { stageLabel } from "@/lib/leads/lead-desk";
import { sessionLabel } from "@/lib/leads/shoot-day";
import { errorText } from "@/lib/utils";
import { useUnsaved } from "@/components/leads/unsaved";
import { isStage, listStage, rank, STAGES, type Lead, type LeadEvent, type Stage } from "@/lib/leads/leads";

const ROAD = STAGES.filter((s) => s !== "Lost");
/** The checks he left on for Confirmed; the desk loads them. */
export const StageRulesCtx = React.createContext<StageRules>(ALL_RULES);

/** The shoot date: the site's booking as it is, else one he sets, changes or clears here. `missing` is the move to Confirmed's word on it. */
function ShootDate({
  lead,
  missing,
  site,
  save,
}: {
  lead: Lead;
  missing: boolean;
  site: boolean;
  save: (on: string | null) => Promise<unknown>;
}) {
  const [form, setForm] = React.useState<{ day?: string; time?: string } | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  const [day, time] = lead.shootOn?.split("T") ?? [];
  const stored = { day: day || undefined, time };
  useUnsaved(form ?? stored, stored);
  const send = (on: string | null) =>
    save(on).then(
      () => (setForm(null), setNote(null)),
      (e: unknown) => setNote(errorText(e)),
    );
  return (
    <VStack gap={2}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <StatusDot variant={missing ? "neutral" : "success"} label={missing ? "Missing" : "Done"} />
        <Text>Shoot date</Text>
        {missing ? null : (
          <Text color="secondary">{[sessionLabel(lead), site ? "booked on the site" : null].filter(Boolean).join(", ")}</Text>
        )}
        {site || form ? null : (
          <Button
            label={lead.shootOn ? "Change" : "Set shoot date"}
            variant="ghost"
            size="sm"
            onClick={() => setForm(stored)}
          />
        )}
      </HStack>
      {form && !site ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (form.day) send(form.time ? `${form.day}T${form.time.slice(0, 5)}` : form.day);
          }}
        >
          <HStack gap={2} vAlign="end" wrap="wrap">
            <DateInput
              label="Shoot day"
              size="sm"
              isRequired
              value={form.day as never}
              onChange={(v) => setForm((f) => ({ ...f, day: v }))}
            />
            <TimeInput
              label="Time, Pacific"
              size="sm"
              isOptional
              hasClear
              value={form.time as never}
              onChange={(v) => setForm((f) => ({ ...f, time: v }))}
            />
            <Button label="Save date" variant="primary" size="sm" type="submit" isDisabled={!form.day} />
            {lead.shootOn ? <Button label="Clear date" variant="ghost" size="sm" onClick={() => send(null)} /> : null}
            <Button label="Cancel" variant="ghost" size="sm" onClick={() => setForm(null)} />
          </HStack>
        </form>
      ) : null}
      {note ? (
        <Text size="sm" color="secondary" role="alert">
          {note}
        </Text>
      ) : null}
    </VStack>
  );
}

export function StageBox({
  lead,
  log,
  setStage,
  setShoot,
}: {
  lead: Lead;
  log: LeadEvent[] | null;
  setStage: (s: Stage) => void;
  setShoot: (on: string | null) => Promise<unknown>;
}) {
  // Closed: its stage in words, no place on the road and no next step until it is opened again.
  const at = ROAD.indexOf(listStage(lead) as (typeof ROAD)[number]);
  const next = at >= 0 ? ROAD[at + 1] : undefined;
  const needs = confirmNeeds(lead, log ?? []);
  // Asked only of a lead not booked yet (`patchLead`).
  const gap = rank(lead.stage) < rank("Confirmed") || lead.stage === "Lost" ? needsText(needs, React.use(StageRulesCtx)) : "";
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
        {/* Up to Confirmed: the date can still move once it is booked. */}
        {at >= 0 && at <= ROAD.indexOf("Confirmed") ? (
          <ShootDate
            lead={lead}
            missing={lead.stage === "Confirmed" ? !sessionLabel(lead) : needs.date}
            site={siteBooked(lead, log ?? [])}
            save={setShoot}
          />
        ) : null}
        {next === "Confirmed" ? (
          <HStack gap={2} vAlign="center">
            <StatusDot variant={needs.paid ? "neutral" : "success"} label={needs.paid ? "Missing" : "Done"} />
            <Text>Deposit</Text>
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
