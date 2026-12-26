"use client";

/* ── the board on Astryx ──────────────────────────────────────────
 * One column per stage, Inquiry to Delivered, a card per lead.
 * A card dropped on a column sends the stage PATCH the lead page sends. Delivered keeps
 * the last 30 days. The lead page's stage picker is the keyboard way.
 * `BoardLook` is the same board in the new look (lib/flags/leadlook.ts): name, shoot day and amount on a card, all of it the
 * way into the lead, and a menu on it that moves it without a drag.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack, VStack, StackItem, Card } from "@astryxdesign/core/Layout";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { daysInStage, overStage, STAGE_DAYS, STAGES, shootTag, type LeadSummary, type Stage } from "@/lib/leads/leads";
import { dayLabel, dollarsLabel, nextStep, shootDay } from "@/lib/leads/lead-desk";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import { StageMark } from "@/components/leads/look";
import { LEAD_LOOK } from "@/lib/flags/leadlook";
import { DAY_MS } from "@/lib/time-zone";

const COLUMNS: readonly Stage[] = STAGES.filter((s) => s !== "Lost");
const RECENT = 30 * DAY_MS;

export type BoardProps = {
  leads: LeadSummary[];
  onMove: (l: LeadSummary, stage: Stage) => void;
  open: (l: LeadSummary) => void;
};

/** The columns' rows and the drag between them. Native drop targets: the drag events live on plain elements. */
export function useBoard({ leads, onMove }: BoardProps) {
  const [over, setOver] = React.useState<Stage | null>(null);
  const dragged = React.useRef<LeadSummary | null>(null);
  // Read once: "the last 30 days" does not need to move while the board is open.
  const [now] = React.useState(() => Date.now());
  const rowsOf = (s: Stage) => leads.filter((l) => l.stage === s && (s !== "Delivered" || now - Date.parse(l.stageAt) < RECENT));
  const column = (s: Stage) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragged.current) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (over !== s) setOver(s);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === s ? null : o));
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const l = dragged.current;
      dragged.current = null;
      setOver(null);
      if (l && l.stage !== s) onMove(l, s);
    },
  });
  const card = (l: LeadSummary) => ({
    "data-lead-id": l.id,
    "data-lead-stage": l.stage,
    "data-lead-stages": STAGES.join("|"),
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      dragged.current = l;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", l.name);
    },
    onDragEnd: () => {
      dragged.current = null;
      setOver(null);
    },
  });
  return { over, now, rowsOf, column, card };
}

export function BoardLook(props: BoardProps) {
  const { over, rowsOf, column, card } = useBoard(props);
  return (
    <div className="jgl-cols" role="group" aria-label="Board">
      {COLUMNS.map((s) => {
        const rows = rowsOf(s);
        return (
          <section key={s} aria-label={s} data-over={over === s ? "" : undefined} {...column(s)}>
            <h2>
              <StageMark stage={s} />
              {s}
              <span className="jgl-ag">{[rows.length || null, s === "Delivered" ? "30 days" : null].filter(Boolean).join(" · ")}</span>
            </h2>
            {rows.map((l) => {
              const day = shootDay(l);
              const name = l.name || l.email;
              return (
                <div key={l.id} className="jgl-card" {...card(l)}>
                  <button type="button" className="jgl-cd" onClick={() => props.open(l)}>
                    <b>{name}</b>
                    {day || l.quote ? (
                      <span>
                        <span>{day ? dayLabel(day) : "No date"}</span>
                        <span>{l.quote ? dollarsLabel(l.quote) : ""}</span>
                      </span>
                    ) : null}
                  </button>
                  <div>
                    <MoreMenu
                      label={`Move ${name}`}
                      size="sm"
                      alignment="end"
                      items={[
                        { type: "section", title: "Move to", items: COLUMNS.filter((to) => to !== s).map((to) => ({ label: to, onClick: () => props.onMove(l, to) })) },
                      ]}
                    />
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

export function BoardDesk(props: BoardProps) {
  const { open } = props;
  const { over, now, rowsOf, column, card } = useBoard(props);

  return (
    <ScrollableArea axis="inline" label="Board">
      <HStack gap={3} vAlign="start">
        {COLUMNS.map((s) => {
          const rows = rowsOf(s);
          const quoted = rows.reduce((n, l) => n + (l.quote ?? 0), 0);
          return (
            <section
              key={s}
              aria-label={s}
              {...column(s)}
              style={{
                width: 210,
                flexShrink: 0,
                borderRadius: 10,
                outline: over === s ? "1px solid var(--color-accent)" : "none",
                outlineOffset: 2,
              }}
            >
              <VStack gap={2}>
                <HStack vAlign="center">
                  <StackItem size="fill">
                    <Text type="code" size="xsm" color="secondary" weight="medium">
                      {s.toUpperCase()}
                      {s === "Delivered" ? " · 30 D" : ""}
                    </Text>
                  </StackItem>
                  <Text type="code" size="xsm" color="secondary">
                    {rows.length}
                    {quoted ? ` · ${dollarsLabel(quoted)}` : ""}
                  </Text>
                </HStack>
                {rows.map((l) => (
                  <div
                    key={l.id}
                    {...card(l)}
                    style={{ cursor: "grab" }}
                  >
                    <Card padding={3} {...(LEAD_LOOK ? { "data-lead-card": "" } : {})}>
                      <VStack gap={1}>
                        <Text type="label">{l.name || l.email}</Text>
                        <HStack gap={2} vAlign="center">
                          <StackItem size="fill">
                            <Text type="code" size="xsm" color="secondary">
                              {[l.kind ? shootTag(l.kind)?.toUpperCase() : null, l.quote ? dollarsLabel(l.quote) : null]
                                .filter(Boolean)
                                .join(" · ") || " "}
                            </Text>
                          </StackItem>
                          {/* Days in this stage, in the accent past its STAGE_DAYS. */}
                          {s in STAGE_DAYS ? (
                            <Text
                              type="code"
                              size="xsm"
                              color={overStage(l, now) ? "accent" : "secondary"}
                              weight={overStage(l, now) ? "medium" : undefined}
                            >
                              {daysInStage(l, now)}D
                            </Text>
                          ) : null}
                        </HStack>
                        {nextStep(l) ? (
                          <Text type="code" size="sm" color="accent">
                            {nextStep(l)} →
                          </Text>
                        ) : null}
                        <StackItem>
                          <Button label="Open" variant="ghost" size="sm" onClick={() => open(l)} />
                        </StackItem>
                      </VStack>
                    </Card>
                  </div>
                ))}
                {rows.length ? null : (
                  <Text type="supporting" color="secondary">
                    Drop here
                  </Text>
                )}
              </VStack>
            </section>
          );
        })}
      </HStack>
    </ScrollableArea>
  );
}
