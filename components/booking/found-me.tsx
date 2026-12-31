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
  const [says, setSays] = React.useState("");
  const want = React.useRef("");
  const saved = React.useRef("");
  const saving = React.useRef(false);
  /* One save at a time, and the last tap wins: one made while a save is under way goes right after it. */
  const tap = async (s: string) => {
    want.current = want.current === s ? "" : s;
    setValue(want.current);
    setSays("");
    if (saving.current) return;
    saving.current = true;
    let failed = false;
    while (!failed && want.current !== saved.current) {
      const next = want.current;
      const r = await postJson(`/api/booking/${encodeURIComponent(id)}/found`, { found: next });
      if (r.ok) saved.current = next;
      else failed = true;
    }
    saving.current = false;
    want.current = saved.current;
    setValue(saved.current);
    setSays(failed ? "That did not save. Tap it again." : saved.current ? "Thanks. That helps me." : "");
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
