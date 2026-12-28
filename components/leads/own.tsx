"use client";

/* ── his own lists on the desk (lib/leads/own.ts) ─────────────────
 * `useOwn` reads the kinds a page asks for and saves one item at a time: shown at once, put back with the reason when the save
 * fails. KV lists lag a write by up to a minute, so what was just written is laid over every read until then.
 * The rest is what these pages share: a panel, a checkable row, a plain row, and the line that says what happened.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { DeskToast } from "@/components/leads/triage";
import { deskCall } from "@/lib/leads/lead-desk";
import type { OwnKind, OwnKinds } from "@/lib/leads/own";
import { errorText } from "@/lib/utils";

type Lists = { [K in OwnKind]?: OwnKinds[K][] };
const LAG_MS = 60_000;
/** The last read of each list, so a page opened again draws at once. */
const kept: Lists = {};
const wrote = new Map<string, { item: OwnKinds[OwnKind] | null; until: number }>();
/** What the server holds, as last read or saved: what a failed save goes back to. */
const stored = new Map<string, OwnKinds[OwnKind] | null>();
/** One line of saves per item. KV takes one write a second to a key, so typing 24 must not send 2 and then 24 at once. */
const lines = new Map<string, { tail: Promise<unknown>; last: number; want?: OwnKinds[OwnKind] | null }>();
const GAP_MS = 1100;
/** For tests: as if the page had just loaded. */
export const forgetOwn = () => {
  for (const k of Object.keys(kept)) delete kept[k as OwnKind];
  wrote.clear();
  stored.clear();
  lines.clear();
  left.clear();
  said = null;
};

const over = <K extends OwnKind>(kind: K, rows: OwnKinds[K][]): OwnKinds[K][] => {
  const by = new Map(rows.map((r) => [r.id, r]));
  for (const [key, w] of wrote) {
    const [k, id] = key.split("/");
    if (k !== kind) continue;
    if (Date.now() > w.until) wrote.delete(key);
    else if (w.item) by.set(id, w.item as OwnKinds[K]);
    else by.delete(id);
  }
  return [...by.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
};

export type Said = { text: string; undo?: () => void; bad?: true } | null;
/* What just happened, held outside the pages: a save that fails after he has moved on still says so. The desk draws it (OwnToast). */
let said: Said = null;
const hear = new Set<() => void>();
const say = (s: Said) => {
  said = s;
  hear.forEach((f) => f());
};
const listen = (f: () => void) => (hear.add(f), () => void hear.delete(f));
const notSaved = (e: unknown) => say({ text: `Not saved. ${errorText(e)}`, bad: true });
const SAID_MS = 6000;
export const newId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 16);

export function useOwn<K extends OwnKind>(...kinds: K[]) {
  const want = kinds.join();
  const [lists, setLists] = React.useState<Lists>(() => (kinds.every((k) => kept[k]) ? { ...kept } : {}));
  const [failed, setFailed] = React.useState(false);
  const read = React.useCallback(() => {
    deskCall<{ items: Lists }>({ path: `/own?kinds=${want}` }).then(
      ({ items }) => {
        for (const k of want.split(",") as K[]) {
          const rows = (items[k] ?? []) as OwnKinds[K][];
          for (const r of rows) if (!wrote.has(`${k}/${r.id}`)) stored.set(`${k}/${r.id}`, r);
          (kept as Record<K, unknown>)[k] = over(k, rows);
        }
        setLists({ ...kept });
      },
      () => setFailed(true),
    );
  }, [want]);
  React.useEffect(read, [read]);
  // Back on this tab: what the other device changed meanwhile.
  React.useLayoutEffect(() => {
    const back = () => document.visibilityState === "visible" && read();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [read]);

  const lay = <T extends K>(kind: T, id: string, item: OwnKinds[T] | null) => {
    wrote.set(`${kind}/${id}`, { item, until: Date.now() + LAG_MS });
    (kept as Record<T, unknown>)[kind] = over(kind, (kept[kind] ?? []) as OwnKinds[T][]);
    setLists({ ...kept });
  };
  const send = <T extends K>(kind: T, id: string, item: OwnKinds[T] | null): Promise<boolean> => {
    const key = `${kind}/${id}`;
    lay(kind, id, item);
    const line = lines.get(key) ?? { tail: Promise.resolve(), last: 0 };
    lines.set(key, line);
    line.want = item;
    const newest = () => line.want === item;
    const run = line.tail.then(async () => {
      const wait = line.last + GAP_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      // A newer change to the same item is behind this one and carries it.
      if (!newest()) return true;
      const was = stored.get(key) as Record<string, unknown> | null | undefined;
      const now = item as Record<string, unknown> | null;
      const fields = was && now ? [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((f) => was[f] !== now[f]) : undefined;
      try {
        const got = await deskCall<{ item?: OwnKinds[T] }>({ path: "/own", method: item ? "POST" : "DELETE", body: JSON.stringify(item ? { kind, item, fields } : { kind, id }) });
        stored.set(key, item && (got.item ?? item));
        if (item && got.item && newest()) lay(kind, id, got.item);
        return true;
      } catch (e) {
        if (newest()) lay(kind, id, (stored.get(key) ?? null) as OwnKinds[T] | null);
        notSaved(e);
        return false;
      } finally {
        line.last = Date.now();
      }
    });
    line.tail = run;
    return run;
  };
  /** Saves one item whole; `text` says so, with an Undo that puts back what was there. */
  const save = <T extends K>(kind: T, item: OwnKinds[T], text?: string) => {
    const was = ((kept[kind] ?? []) as OwnKinds[T][]).find((x) => x.id === item.id) ?? null;
    if (text) say({ text, undo: () => (say(null), void send(kind, item.id, was)) });
    else if (!said?.bad) say(null);
    return send(kind, item.id, item);
  };
  const drop = <T extends K>(kind: T, item: OwnKinds[T], text: string) => {
    say({ text, undo: () => (say(null), void send(kind, item.id, item)) });
    return send(kind, item.id, null);
  };
  return {
    list: <T extends K>(kind: T) => (lists[kind] ?? []) as OwnKinds[T][],
    ready: kinds.every((k) => lists[k]),
    failed: failed && !kinds.every((k) => lists[k]),
    retry: () => (setFailed(false), read()),
    save,
    drop,
    say,
    notSaved,
  };
}

/** One read of the server for a page: again when `key` changes, or on `retry`. */
export function useRead<T>(read: () => Promise<T>, key = "") {
  const [data, setData] = React.useState<T | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    let on = true;
    read().then(
      (d) => on && setData(d),
      () => on && setFailed(true),
    );
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` is new on every render; `key` says when it reads something else
  }, [key, n]);
  return { data, setData, failed, retry: () => (setFailed(false), setN((v) => v + 1)) };
}

/** What just happened, with its Undo, over the desk's foot so nothing on the page moves. Drawn once, by the desk. */
export function OwnToast({ bottom }: { bottom: string }) {
  const now = React.useSyncExternalStore(listen, () => said, () => null);
  React.useEffect(() => {
    if (!now) return;
    const t = setTimeout(() => said === now && say(null), now.bad ? SAID_MS * 2 : SAID_MS);
    return () => clearTimeout(t);
  }, [now]);
  return <div role="status">{now ? <DeskToast text={now.text} onUndo={now.undo} bottom={bottom} /> : null}</div>;
}

/** The last row of a form: Save and Cancel, with Remove at the far end. */
export function FormEnd({ size, ok, cancel, drop }: { size: "sm" | "md" | "lg"; ok: boolean; cancel: () => void; drop?: () => void }) {
  return (
    <div style={{ flexBasis: "100%", display: "flex", gap: 8 }}>
      <Button label="Save" variant="primary" size={size} type="submit" isDisabled={!ok} />
      <Button label="Cancel" variant="ghost" size={size} onClick={cancel} />
      {drop ? (
        <div style={{ marginInlineStart: "auto" }}>
          <Button label="Remove" variant="ghost" size={size} onClick={drop} />
        </div>
      ) : null}
    </div>
  );
}

type Open<T> = { form: T; from: T | null; why?: string };
/** Words typed on a page he has left, by the page's `key`. */
const left = new Map<string, unknown>();
const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
/** What is stored now, with only what he changed laid over it. */
const onto = <T extends object>(row: T, { form, from }: Open<T>): T => {
  const out = { ...row };
  for (const k of Object.keys({ ...from, ...form }) as (keyof T)[]) if (form[k] !== from?.[k]) out[k] = form[k];
  return out;
};

/** The line that is open for editing. Opening another one never throws away what was typed: it says so instead. A save that fails
    opens it again, after the one he is typing in by then. `rows`: a change from another device shows under his words, so an old
    value left in the form is never saved back. `key`: what he typed is still there when he comes back to the page. */
export function useDraft<T extends { id: string }>({ rows, key }: { rows?: T[]; key?: string } = {}) {
  const [now, setNow] = React.useState<Open<T> | null>(() => (key && (left.get(key) as Open<T>)) || null);
  const [failed, setFailed] = React.useState<Open<T>[]>([]);
  const typed = !!now && differs(now.form, now.from);
  const row = now && rows?.find((r) => r.id === now.form.id);
  if (now && row && differs(row, now.from)) setNow({ ...now, form: onto(row, now), from: row });
  else if (failed.length && !typed) {
    setNow(failed[0]);
    setFailed(failed.slice(1));
  }
  React.useLayoutEffect(() => {
    if (!key) return;
    if (typed) left.set(key, now);
    else left.delete(key);
  }, [key, typed, now]);
  const gone = React.useRef(false);
  React.useEffect(() => {
    gone.current = false;
    return () => void (gone.current = true);
  }, []);
  return {
    form: now?.form ?? null,
    /** The form holds words that are not saved. */
    typed,
    /** Why its last save failed. */
    why: now?.why,
    /** The stored line it started from. */
    from: now?.from ?? null,
    // One that was never opened starts from its stored line: without it a value he clears looks like one he never had.
    set: (form: T) => setNow((n) => ({ from: rows?.find((r) => r.id === form.id) ?? null, ...n, form })),
    open: (item: T) => {
      if (typed) return say({ text: "Save or cancel the one that is open first." });
      setNow({ form: item, from: item });
    },
    close: () => setNow(null),
    /** Closes the form at once, or shows `next`; `sent` false brings the words back. */
    done: (sent: Promise<boolean>, next?: T) => {
      const was = now;
      setNow(next ? { form: next, from: next } : null);
      void sent.then((ok) => {
        if (ok || !was) return;
        const back = { ...was, why: said?.bad ? said.text : "Not saved." };
        if (key && gone.current) left.set(key, back);
        else setFailed((f) => [...f, back]);
      });
    },
  };
}

/** Panels side by side where there is room for two. */
export const Panels = ({ children, min = 320 }: { children: React.ReactNode; min?: number }) => (
  <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))`, gap: 14, alignItems: "start" }}>{children}</div>
);

export function Panel({ title, end, children }: { title: string; end?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card padding={4}>
      <section aria-label={title}>
        <VStack gap={2}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <StackItem size="fill">
              <Heading level={2}>{title}</Heading>
            </StackItem>
            {typeof end === "string" ? (
              <Text color="secondary" size="sm">
                {end}
              </Text>
            ) : (
              end
            )}
          </HStack>
          {children}
        </VStack>
      </section>
    </Card>
  );
}

const row: React.CSSProperties = { minHeight: 44, paddingBlock: 6 };
/** Words on the left, wrapping instead of cut; what goes with them on the right, below when there is no room. */
export function Line({ name, sub, end, start, onOpen }: { name: string; sub?: React.ReactNode; end?: React.ReactNode; start?: React.ReactNode; onOpen?: () => void }) {
  return (
    <HStack gap={3} vAlign="center" wrap="wrap" style={row}>
      {start}
      <StackItem size="fill" style={{ minWidth: 150, overflowWrap: "anywhere" }}>
        <VStack gap={0}>
          {onOpen ? (
            <button type="button" className="jg-line-open" onClick={onOpen}>
              {name}
            </button>
          ) : (
            <Text>{name}</Text>
          )}
          {sub ? (
            <Text color="secondary" size="sm">
              {sub}
            </Text>
          ) : null}
        </VStack>
      </StackItem>
      {end ? (
        <HStack gap={2} vAlign="center" wrap="wrap">
          {end}
        </HStack>
      ) : null}
    </HStack>
  );
}
export const LINE_CSS =
  ".jg-line-open{position:relative;font:inherit;color:var(--color-text-primary);background:none;border:0;padding:0;text-align:start;cursor:pointer;min-height:24px}.jg-line-open::after{content:\"\";position:absolute;inset:-10px -8px -20px}@media (hover:hover){.jg-line-open:hover{text-decoration:underline;text-underline-offset:3px}}.jg-tabscroll{overflow-x:auto;scrollbar-width:none;margin-inline:-16px;padding-inline:16px}.jg-tabscroll>*{min-width:max-content}.jg-meter{appearance:none;display:block;width:100%;height:4px;border:0;border-radius:4px;overflow:hidden;background:var(--color-border)}.jg-meter::-webkit-progress-bar{background:var(--color-border)}.jg-meter::-webkit-progress-value{background:var(--color-text-primary)}.jg-meter::-moz-progress-bar{background:var(--color-text-primary)}";

/** A line with a box to tick. The words tick it too, unless pressing them opens the line (`onOpen`). */
export function Tick({ text, sub, on, set, end, onOpen, late }: { text: string; sub?: string; on: boolean; set: (on: boolean) => void; end?: React.ReactNode; onOpen?: () => void; late?: string }) {
  const [box, line] = [
    <CheckboxInput key="box" label={text} isLabelHidden={!!onOpen} description={onOpen ? undefined : sub} value={on} onChange={set} />,
    onOpen ? <Line key="line" name={text} sub={sub} onOpen={onOpen} /> : null,
  ];
  return (
    <HStack gap={3} vAlign="center" style={row}>
      {line ? box : null}
      <StackItem size="fill" style={{ minWidth: 0, overflowWrap: "anywhere", textDecoration: on ? "line-through" : undefined }}>
        {line ?? box}
      </StackItem>
      {late ? <Badge label={late} variant="warning" /> : null}
      {end ? <div style={{ flexShrink: 0 }}>{end}</div> : null}
    </HStack>
  );
}
