"use client";

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { clamp, fullDay, span, tm, type Draft, type Item } from "@/components/leads/desk-calendar/model";
import { KIND } from "@/components/leads/desk-calendar/parts";

/** Times from `a` to `z`, with `now` among them even when it sits between two steps or outside: a pick never changes it by itself. */
export const timeOptions = (a: number, z: number, step: number, now: number) => {
  const all = new Set([now]);
  for (let m = a; m <= z; m += step) all.add(m);
  return [...all].sort((x, y) => x - y).map((m) => ({ value: String(m), label: tm(m) }));
};

export function Head({ title, sub }: { title: string; sub: string }) {
  return (
    <h2>
      {title}
      <small>{sub}</small>
    </h2>
  );
}

/** His own blocked time: the note, when, and Unblock. Each change is saved as it is made. */
export function BlockPanel({
  draft,
  range: [A, Z],
  today,
  change,
  remove,
  done,
  focusNote,
  typing,
}: {
  draft: Draft;
  range: [number, number];
  today: string;
  change: (d: Draft) => void;
  remove: () => void;
  done: () => void;
  focusNote: boolean;
  /** The note as it is typed, so closing the panel any way at all still keeps it; null once it is saved. */
  typing: (note: string | null) => void;
}) {
  const [note, setNote] = React.useState(draft.note);
  const field = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (focusNote) field.current?.focus();
  }, [focusNote]);
  // Undo puts an earlier note back under the field.
  const [seen, setSeen] = React.useState(draft.note);
  if (seen !== draft.note) {
    setSeen(draft.note);
    setNote(draft.note);
  }
  const keep = () => {
    const t = note.trim();
    typing(null);
    if (t !== draft.note) change({ ...draft, note: t });
  };
  const day = (label: string, value: string, min: string, set: (d: string) => void) => (
    <DateInput label={label} size="sm" min={min as never} value={value as never} onChange={(v) => v && v !== value && set(v)} />
  );
  const len = draft.e - draft.s;
  return (
    <>
      <Head title="Blocked time" sub="Off the booking page" />
      <div onBlur={keep} onKeyDown={(e) => e.key === "Enter" && keep()}>
        <TextInput ref={field} label="Note, only you see it" size="sm" value={note} onChange={(v) => {
            setNote(v.slice(0, 80));
            typing(v.slice(0, 80));
          }} placeholder="Optional" />
      </div>
      {draft.allDay ? (
        <div className="dkc-two">
          {day("First day", draft.from, draft.from < today ? draft.from : today, (from) => change({ ...draft, from, to: from > draft.to ? from : draft.to }))}
          {day("Last day", draft.to, draft.from, (to) => change({ ...draft, to }))}
        </div>
      ) : (
        <>
          {day("Day", draft.from, draft.from < today ? draft.from : today, (from) => change({ ...draft, from, to: from }))}
          <div className="dkc-two">
            <Selector
              label="From"
              size="sm"
              value={String(draft.s)}
              options={timeOptions(A, Z - 15, 15, draft.s)}
              onChange={(v) => +v !== draft.s && change({ ...draft, s: +v, e: clamp(+v + len, +v + 15, Math.max(Z, +v + 15)) })}
            />
            <Selector
              label="To"
              size="sm"
              value={String(draft.e)}
              options={timeOptions(draft.s + 15, Z, 15, draft.e)}
              onChange={(v) => +v !== draft.e && change({ ...draft, e: +v })}
            />
          </div>
        </>
      )}
      <div className="dkc-acts">
        <Button label="Done" variant="primary" size="sm" onClick={done} />
        <Button label="Unblock" variant="secondary" size="sm" onClick={remove} />
      </div>
    </>
  );
}

/** Anything this page only shows: another calendar, hello@'s own events, a booking with no lead. */
export function ReadPanel({ item }: { item: Item }) {
  const booked = item.kind === "shoot" || item.kind === "call";
  return (
    <>
      <Head title={item.title} sub={booked ? [KIND[item.kind].word, item.sub].filter(Boolean).join(", ") : "Read only"} />
      <p>
        {fullDay(item.day)}, {item.allDay ? "all day" : span(item.s, item.e)}. {booked ? "No lead is linked to it." : `${item.sub}.`}
      </p>
      <p>{item.free ? "It is marked free, so clients can still book over it." : "It takes these hours off the booking page."} Change it where it lives.</p>
    </>
  );
}
