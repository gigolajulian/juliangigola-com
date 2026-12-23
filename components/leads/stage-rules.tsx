"use client";

/* The checks a move to Confirmed makes (lib/leads/deal-rules.ts), each on or off, from the board's head. Saved as they are
 * pressed; the server asks the same ones. */

import * as React from "react";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Popover } from "@astryxdesign/core/Popover";
import { Text } from "@astryxdesign/core/Text";
import { Pill } from "@/components/leads/look";
import { FailedRetry } from "@/components/leads/states";
import { stageRulesOn, type StageRules } from "@/lib/leads/deal-rules";
import { deskCall } from "@/lib/leads/lead-desk";
import { errorText } from "@/lib/utils";

/** The stored checks, null until they load or when they did not. */
export function useStageRules() {
  const [rules, setRules] = React.useState<StageRules | null>(null);
  const load = React.useCallback(() => {
    if (!stageRulesOn()) return;
    deskCall<{ rules: StageRules }>({ path: "/stage-rules" }).then(
      (o) => setRules(o.rules ?? null),
      () => setRules(null),
    );
  }, []);
  React.useEffect(load, [load]);
  return { rules, setRules, load };
}

export function StageRulesPanel({ rules, setRules, load }: ReturnType<typeof useStageRules>) {
  const [note, setNote] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const save = (next: StageRules) => {
    setSaving(true);
    setRules(next);
    deskCall<{ rules: StageRules }>({ path: "/stage-rules", method: "PUT", body: JSON.stringify({ rules: next }) })
      .then(
        (o) => (setRules(o.rules), setNote(null)),
        (e: unknown) => (setRules(rules), setNote(errorText(e))),
      )
      .finally(() => setSaving(false));
  };
  const check = (k: keyof StageRules, label: string) => (
    <CheckboxInput label={label} value={rules![k]} isDisabled={saving} onChange={(on) => save({ ...rules!, [k]: on })} />
  );
  return (
    <Popover
      label="Stage rules"
      placement="below"
      alignment="end"
      width={290}
      content={
        <div className="jgl-rules">
          <b>To reach Confirmed, a lead needs</b>
          {rules ? (
            <>
              {check("date", "A shoot date")}
              {check("paid", "A paid deposit")}
            </>
          ) : (
            <FailedRetry what="the stage rules" rows={0} onRetry={load} />
          )}
          {note ? (
            <Text size="sm" color="secondary" role="alert">
              {note}
            </Text>
          ) : null}
        </div>
      }
    >
      <Pill label="Stage rules" />
    </Popover>
  );
}
