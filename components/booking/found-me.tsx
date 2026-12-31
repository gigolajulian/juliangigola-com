"use client";

import * as React from "react";
import { FORM_SOURCES } from "@/lib/leads/source";
import { postJson } from "@/lib/http";

/** What a chip shows when it differs from the value sent. */
const LABEL: Record<string, string> = { "A friend or referral": "A friend" };

/** "How did you find me?" on the booked screen: one tap, optional, saved at once; a second tap takes it back.
    `id`: the booking. Its own component, since `BookSteps` is called as a plain function and can hold no state. */
export function FoundMe({ id }: { id: string }) {
  const [value, setValue] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [says, setSays] = React.useState("");
  const tap = async (s: string) => {
    if (busy) return;
    const next = value === s ? "" : s;
    setValue(next);
    setSays("");
    setBusy(true);
    const r = await postJson(`/api/booking/${encodeURIComponent(id)}/found`, { found: next });
    setBusy(false);
    if (!r.ok) setValue(value);
    setSays(!r.ok ? "That did not save. Tap it again." : next ? "Thanks. That helps me." : "");
  };
  return (
    <div className="fld bk-found" role="group" aria-labelledby="bk-found">
      <span className="lbl mute" id="bk-found">
        How did you find me?
      </span>
      <div className="wrapopts lbl">
        {FORM_SOURCES.map((s) => (
          <button key={s} type="button" className="opt" aria-pressed={value === s} onClick={() => void tap(s)}>
            {LABEL[s] ?? s}
          </button>
        ))}
      </div>
      <span className="lbl mute bk-thanks" role="status">
        {says}
      </span>
    </div>
  );
}
