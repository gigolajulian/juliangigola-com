"use client";

/* ── his own lists on the desk (lib/leads/own.ts) ─────────────────
 * `useOwn` reads the kinds a page asks for and saves one item at a time: shown at once, put back with the reason when the save
 * fails. KV lists lag a write by up to a minute, so what was just written is laid over every read until then.
 * The rest is what these pages share: a panel, a checkable row, a plain row, and the line that says what happened.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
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
const lines = new Map<string, { tail: Promise<unknown>; last: number }>();
const GAP_MS = 1100;
/** For tests: as if the page had just loaded. */
export const forgetOwn = () => {
  for (const k of Object.keys(kept)) delete kept[k as OwnKind];
  wrote.clear();
  stored.clear();
  lines.clear();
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

export type Said = { text: string; undo?: () => void } | null;
export const newId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 16);

export function useOwn<K extends OwnKind>(...kinds: K[]) {
  const want = kinds.join();
  const [lists, setLists] = React.useState<Lists>(() => (kinds.every((k) => kept[k]) ? { ...kept } : {}));
  const [failed, setFailed] = React.useState(false);
  const [said, setSaid] = React.useState<Said>(null);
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

  const lay = <T extends K>(kind: T, id: string, item: OwnKinds[T] | null) => {
    wrote.set(`${kind}/${id}`, { item, until: Date.now() + LAG_MS });
    (kept as Record<T, unknown>)[kind] = over(kind, (kept[kind] ?? []) as OwnKinds[T][]);
    setLists({ ...kept });
  };
  const send = <T extends K>(kind: T, id: string, item: OwnKinds[T] | null) => {
    const key = `${kind}/${id}`;
    lay(kind, id, item);
    const newest = () => wrote.get(key)?.item === item;
    const line = lines.get(key) ?? { tail: Promise.resolve(), last: 0 };
    lines.set(key, line);
    const run = line.tail.then(async () => {
      const wait = line.last + GAP_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      // A newer change to the same item is behind this one and carries it.
      if (!newest()) return;
      line.last = Date.now();
      try {
        await deskCall({ path: "/own", method: item ? "POST" : "DELETE", body: JSON.stringify(item ? { kind, item } : { kind, id }) });
        stored.set(key, item);
      } catch (e) {
        if (newest()) lay(kind, id, (stored.get(key) ?? null) as OwnKinds[T] | null);
        setSaid({ text: `Not saved. ${errorText(e)}` });
      }
    });
    line.tail = run;
    return run;
  };
  /** Saves one item whole; `text` says so, with an Undo that puts back what was there. */
  const save = <T extends K>(kind: T, item: OwnKinds[T], text?: string) => {
    const was = ((kept[kind] ?? []) as OwnKinds[T][]).find((x) => x.id === item.id) ?? null;
    setSaid(text ? { text, undo: () => (setSaid(null), void send(kind, item.id, was)) } : null);
    return send(kind, item.id, item);
  };
  const drop = <T extends K>(kind: T, item: OwnKinds[T], text: string) => {
    setSaid({ text, undo: () => (setSaid(null), void send(kind, item.id, item)) });
    return send(kind, item.id, null);
  };
  return {
    list: <T extends K>(kind: T) => (lists[kind] ?? []) as OwnKinds[T][],
    ready: kinds.every((k) => lists[k]),
    failed: failed && !kinds.every((k) => lists[k]),
    retry: () => (setFailed(false), read()),
    save,
    drop,
    said,
    say: setSaid,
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

/** What just happened, with its Undo. Always in the page, so a screen reader hears it change. */
export function SaidLine({ said }: { said: Said }) {
  return (
    <div role="status" style={{ minHeight: said ? 32 : 0 }}>
      {said ? (
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Text color="secondary">{said.text}</Text>
          {said.undo ? <Button label="Undo" variant="ghost" size="sm" onClick={said.undo} /> : null}
        </HStack>
      ) : null}
    </div>
  );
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
  ".jg-line-open{font:inherit;color:var(--color-text-primary);background:none;border:0;padding:0;text-align:start;cursor:pointer;min-height:24px}@media (hover:hover){.jg-line-open:hover{text-decoration:underline;text-underline-offset:3px}}.jg-tabscroll{overflow-x:auto;scrollbar-width:none;margin-inline:-16px;padding-inline:16px}.jg-tabscroll>*{min-width:max-content}.jg-meter{appearance:none;display:block;width:100%;height:4px;border:0;border-radius:4px;overflow:hidden;background:var(--color-border)}.jg-meter::-webkit-progress-bar{background:var(--color-border)}.jg-meter::-webkit-progress-value{background:var(--color-text-primary)}.jg-meter::-moz-progress-bar{background:var(--color-text-primary)}";

/** A line with a box to tick. */
export function Tick({ text, sub, on, set, end }: { text: string; sub?: React.ReactNode; on: boolean; set: (on: boolean) => void; end?: React.ReactNode }) {
  return (
    <HStack gap={3} vAlign="center" style={row}>
      <CheckboxInput label={text} isLabelHidden value={on} onChange={set} />
      <StackItem size="fill" style={{ minWidth: 0, overflowWrap: "anywhere" }}>
        <VStack gap={0}>
          <Text color={on ? "secondary" : "primary"}>{on ? <s>{text}</s> : text}</Text>
          {sub ? (
            <Text color="secondary" size="sm">
              {sub}
            </Text>
          ) : null}
        </VStack>
      </StackItem>
      {end ? <div style={{ flexShrink: 0 }}>{end}</div> : null}
    </HStack>
  );
}
