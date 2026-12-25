"use client";

/* ── text typed on a lead and not saved (lib/flags/leadlook.ts) ───
 * Beside Your move one press changes the lead, and its forms go with it. Each form says when it holds text (`useUnsaved`), and
 * whatever would close the lead asks first (`leave`), as leaving Pages and work does. With the look off there is no provider,
 * so nothing is kept and nothing asks.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";

type Unsaved = {
  /** A form holds text now. */
  any: boolean;
  mark: (id: string, on: boolean) => void;
  /** True when nothing would be lost, or when he said to go. */
  leave: () => boolean;
};
const Ctx = React.createContext<Unsaved | null>(null);
export const UnsavedProvider = Ctx.Provider;

export function useUnsavedDesk(): Unsaved {
  const ids = React.useRef(new Set<string>());
  const [any, setAny] = React.useState(false);
  const mark = React.useCallback((id: string, on: boolean) => {
    if (on) ids.current.add(id);
    else ids.current.delete(id);
    setAny(ids.current.size > 0);
  }, []);
  const leave = React.useCallback(() => {
    if (ids.current.size && !window.confirm("Leave this lead? What you typed is not saved and will be lost.")) return false;
    ids.current.clear();
    setAny(false);
    return true;
  }, []);
  return React.useMemo(() => ({ any, mark, leave }), [any, mark, leave]);
}

/** `value` is what the form holds, `saved` what is stored; left out, what it opened with. */
export function useUnsaved(value: unknown, saved?: unknown) {
  const mark = React.use(Ctx)?.mark;
  const id = React.useId();
  const text = JSON.stringify(value);
  const [first] = React.useState(text);
  const typed = text !== (saved === undefined ? first : JSON.stringify(saved));
  // Layout: a refresh or a notification can land before passive effects run, and would drop the text.
  React.useLayoutEffect(() => {
    if (!mark || !typed) return;
    mark(id, true);
    return () => mark(id, false);
    // On the text too: one marked as let go that he types in again is held again.
  }, [mark, id, typed, text]);
}

const none: Pick<Unsaved, "any" | "leave"> = { any: false, leave: () => true };
export const useHeldText = (): Pick<Unsaved, "any" | "leave"> => React.use(Ctx) ?? none;

/** What decides if a form is drawn, or where, held as it was while one holds text: at another width the desk is another tree, and
    a stage can take a section away. */
export function useHeld(is: boolean, hold: boolean) {
  const [kept, setKept] = React.useState(is);
  if (!hold && kept !== is) setKept(is);
  return hold ? kept : is;
}
