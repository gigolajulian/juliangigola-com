"use client";

/* ── Today by keyboard (lib/flags/leadkeys.ts) ────────────────────
 * J and K move, Enter opens, E is done, H snoozes, Z undoes. `useTriageKeys` is the keys alone: it takes the ids in screen
 * order and what to do with one, and knows nothing of the layout but `data-key-row`. The selection is real focus on the row.
 * `usePutOff` is Done and Snooze for a key: the row leaves at once, comes back if the save fails, and can be undone.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Button } from "@astryxdesign/core/Button";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { Kbd } from "@astryxdesign/core/Kbd";
import { HStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { UNDO_S } from "@/components/leads/compose";
import { instantIn } from "@/lib/booking/slots";
import { LEAD_RULES } from "@/lib/flags/leadrules";
import { dayLabel, now, plusDays, reminderDue, sendLeadPatch, ymdPT } from "@/lib/leads/lead-desk";
import { keyTaken, typingIn, leadKey } from "@/lib/leads/lead-keys";
import { listStage, type Lead, type LeadPatch, type LeadSummary } from "@/lib/leads/leads";
import { DAY_MS } from "@/lib/time-zone";
import { errorText } from "@/lib/utils";

/** How long Done quiets a lead: my move is done, so it waits on them for a month unless they write first. */
export const DONE_DAYS = 30;
/** "Until they reply" comes back after this many days when they have not. */
const REPLY_DAYS = 14;
/** 9:00 Pacific on a YYYY-MM-DD day, as an instant. */
export const morningOf = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(instantIn(y, m, d, 9 * 60)).toISOString();
};
const inDays = (n: number) => new Date(now() + n * DAY_MS).toISOString();
export const REMINDER_FIRST = "A reminder is due on it. Clear that first, or it stays here.";

/** The row the keys are on, by id: when it leaves on its own nothing is selected. `at`: its place, where J and K go on from. `focus`: a key put it there, so focus goes with it. `chosen`: he picked it; it did not just come next. */
export type Sel = { id: string; at: number; focus?: true; chosen?: true } | null;
/** A snooze from the menu: days, or until they reply. */
export type SnoozeFor = number | "reply";

/** The keys over a list. `done` and `snooze` say whether the row left, `undo` which one came back. */
export function useTriageKeys({
  ids,
  on,
  sel,
  setSel,
  open,
  done,
  snooze,
  canWait,
  undo,
  home,
}: {
  ids: string[];
  on: boolean;
  sel: Sel;
  setSel: (s: Sel) => void;
  open: (id: string) => void;
  done: (id: string) => boolean;
  snooze: (id: string, how: SnoozeFor) => boolean;
  /** The menu offers "Until they reply" for it. */
  canWait: (id: string) => boolean;
  undo: () => string | undefined;
  /** Takes focus when the last row leaves. */
  home: React.RefObject<HTMLElement | null>;
}) {
  // The row whose snooze menu is open.
  const [menuOn, setMenuOn] = React.useState<string | null>(null);
  const at = sel ? ids.indexOf(sel.id) : -1;
  const cur = on ? ids[at] : undefined;
  if (menuOn && menuOn !== cur) setMenuOn(null);
  const menu = !!menuOn && menuOn === cur;
  const setMenu = (open: boolean) => setMenuOn(open && cur ? cur : null);

  const leave = (left: boolean) => {
    if (!left || !cur) return;
    const next = ids[at + 1] ?? ids[at - 1];
    setSel({ id: next ?? cur, at: next === ids[at + 1] ? at : Math.max(0, at - 1), focus: true });
  };
  const pick = (how: SnoozeFor) => {
    setMenu(false);
    if (cur) leave(snooze(cur, how));
  };

  // Layout: a key pressed right after the list changes acts on the row selected now, not the one before.
  React.useLayoutEffect(() => {
    if (!on) return;
    const press = (e: KeyboardEvent) => {
      const k = leadKey(e, false, menu, true);
      if (!k || e.isComposing) return;
      // S snoozes on a lead's own page only.
      if (k.do === "snooze" && e.key.toLowerCase() !== "h") return;
      if (menu) {
        // The open menu: its own keys, before its type-to-find takes them.
        if (k.do === "snoozeFor") pick(k.days);
        else if (k.do === "reply" && cur && canWait(cur)) pick("reply");
        else if (k.do === "snooze" && !e.repeat) setMenu(false);
        else return;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (keyTaken(e)) return;
      if (k.do === "move") {
        const next = cur === undefined ? Math.max(0, Math.min(ids.length - 1, sel?.at ?? 0)) : Math.max(0, Math.min(ids.length - 1, at + k.by));
        if (!ids.length) return;
        setSel({ id: ids[next], at: next, focus: true, chosen: true });
      } else if (e.repeat) return;
      else if (k.do === "done" && cur) leave(done(cur));
      else if (k.do === "snooze" && cur) {
        setSel({ id: cur, at, focus: true, chosen: sel?.chosen });
        setMenu(true);
      } else if (k.do === "undo") {
        const back = undo();
        if (back) setSel({ id: back, at: Math.max(0, at), focus: true });
      } else return;
      e.preventDefault();
    };
    const plain = (e: KeyboardEvent) => {
      const row = e.target instanceof Element && e.target.closest("[data-key-row]");
      if (menu || keyTaken(e) || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      // Arrows only from inside the list; Enter on a row is the row's own press, so here only with nothing focused.
      if (row && cur && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        const next = Math.max(0, Math.min(ids.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
        setSel({ id: ids[next], at: next, focus: true, chosen: true });
      } else if (e.key === "Enter" && !e.repeat && cur && (e.target === document.body || e.target === window)) open(cur);
      else return;
      e.preventDefault();
    };
    // Capture while the menu is open, so its keys are not read as letters to find.
    addEventListener("keydown", press, menu);
    addEventListener("keydown", plain);
    return () => {
      removeEventListener("keydown", press, menu);
      removeEventListener("keydown", plain);
    };
  });

  // Focus goes with a key's move. When a focused row leaves for any other reason, or the page comes back, it goes to the one still selected, or the heading.
  const seen = React.useRef(sel);
  const held = React.useRef(!!sel);
  React.useEffect(() => {
    const at = (e: FocusEvent) => (held.current = e.target instanceof Element && !!e.target.closest("[data-key-row],[role=menu]"));
    document.addEventListener("focusin", at);
    return () => document.removeEventListener("focusin", at);
  }, []);
  React.useLayoutEffect(() => {
    if (!on || !sel || menu) return;
    const moved = sel !== seen.current && sel.focus;
    seen.current = sel;
    // The list moved while he writes: the caret stays where it is.
    if (typingIn(document.activeElement)) return;
    if (!moved && !(held.current && document.activeElement === document.body)) return;
    const row = cur ? document.querySelector<HTMLElement>(`[data-key-row="${CSS.escape(cur)}"]`) : null;
    (row?.querySelector<HTMLElement>("button") ?? home.current)?.focus({ preventScroll: true });
    if (moved) row?.scrollIntoView?.({ block: "nearest" });
  }, [on, sel, cur, menu, home]);

  /** Spread on a row's list item. */
  const row = (id: string) =>
    on ? { "data-key-row": id, isSelected: id === cur, onFocus: () => id !== cur && setSel({ id, at: ids.indexOf(id) }) } : {};
  return { cur, menu, setMenu, pick, row };
}

type Off = { id: string; name: string; until?: string; before: Partial<LeadSummary>; body: LeadPatch; saved: Promise<unknown>; landed?: boolean; /** A reply still waiting to go out: this stops it, and nothing was saved. */ cancel?: () => void };
const nameOf = (l: LeadSummary) => l.name || l.email;
/** What puts a lead back as it was before it was put off. Clearing a snooze flags it unread, so `seen` goes with it. */
const undoOf = (l: LeadSummary) => ({
  before: { snoozeUntil: l.snoozeUntil, ifNoReply: l.ifNoReply, unread: l.unread },
  body: { snoozeUntil: l.snoozeUntil ?? "", ifNoReply: l.ifNoReply, seen: !l.unread },
});

/** Done and Snooze by key, with an undo for each. `mask` lays what is still being saved over a lead. */
export function usePutOff({ leads, changed, reload }: { leads: LeadSummary[] | null; changed: (l: Lead) => void; reload: () => void }) {
  const [over, setOver] = React.useState<Record<string, Partial<LeadSummary>>>({});
  const [said, setSaid] = React.useState<{ text: string; /** `true`: the last one put off. */ undo?: true | (() => void); /** When what it says happens: it counts down to it and stays until then. */ ends?: number } | null>(null);
  const stack = React.useRef<Off[]>([]);
  const queue = React.useRef(new Map<string, Promise<unknown>>());
  const revs = React.useRef(new Map<string, number>());
  const rows = React.useRef(leads);
  // Layout: a save or an undo can read it before passive effects run.
  React.useLayoutEffect(() => {
    rows.current = leads;
  }, [leads]);
  React.useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid((s) => (s === said ? null : s)), said.ends ? said.ends - Date.now() : 6000);
    return () => clearTimeout(t);
  }, [said]);

  const lay = (id: string, part: Partial<LeadSummary>) => setOver((o) => ({ ...o, [id]: part }));
  const lift = (id: string, part: Partial<LeadSummary>) =>
    setOver((o) => (o[id] === part ? Object.fromEntries(Object.entries(o).filter(([k]) => k !== id)) : o));
  /** One lead's saves go one after the other, each with the rev the one before it left. `held`: the rev the page that sends it reads. */
  const send = React.useCallback((id: string, body: LeadPatch, held?: () => number | undefined) => {
    const p = (queue.current.get(id) ?? Promise.resolve())
      .catch(() => {})
      .then(() => {
        const rev = Math.max((held ? held() : rows.current?.find((r) => r.id === id)?.rev) ?? -1, revs.current.get(id) ?? -1);
        return sendLeadPatch(id, body, rev < 0 ? undefined : rev);
      })
      .then((n) => {
        if (n.rev !== undefined) revs.current.set(id, n.rev);
        changed(n);
        return n;
      });
    queue.current.set(id, p);
    return p;
  }, [changed]);

  const put = (l: LeadSummary, until: string, text: string, ifNoReply?: true) => {
    const id = l.id!;
    // A reminder that is due beats a snooze (`needsMe`), so the row would not leave.
    if (reminderDue(l)) {
      setSaid({ text: `${nameOf(l)}: ${REMINDER_FIRST}` });
      return false;
    }
    const part = { snoozeUntil: until, ifNoReply };
    const off: Off = { id, name: nameOf(l), ...undoOf(l), saved: Promise.resolve() };
    lay(id, part);
    setSaid({ text, undo: true });
    stack.current.push(off);
    off.saved = send(id, { snoozeUntil: until, ...(ifNoReply ? { ifNoReply } : {}) }).then((n) => {
      off.until = n.snoozeUntil;
      off.landed = true;
      lift(id, part);
    });
    off.saved.catch((e: unknown) => {
      stack.current = stack.current.filter((o) => o !== off);
      lift(id, part);
      setSaid({ text: `${off.name} is back. ${errorText(e)}` });
      reload();
    });
    return true;
  };
  const undo = () => {
    const off = stack.current.pop();
    if (!off) {
      setSaid({ text: "Nothing to undo" });
      return undefined;
    }
    if (off.cancel) {
      off.cancel();
      setSaid({ text: `${off.name} is back` });
      return off.id;
    }
    const row = rows.current?.find((r) => r.id === off.id);
    // They wrote, or it was moved since: putting the old snooze back would hide that.
    if (off.landed && (!row || row.snoozeUntil !== off.until)) {
      setSaid({ text: `${off.name} has changed since, so it stays as it is.` });
      return undefined;
    }
    lay(off.id, off.before);
    setSaid({ text: `${off.name} is back` });
    off.saved.then(
      () =>
        send(off.id, off.body).then(
          () => lift(off.id, off.before),
          (e: unknown) => {
            stack.current.push(off);
            lift(off.id, off.before);
            setSaid({ text: `${off.name} is still put off. ${errorText(e)}` });
            reload();
          },
        ),
      () => lift(off.id, off.before),
    );
    return off.id;
  };

  return {
    said,
    /** A line of its own in the same place, with its own undo. */
    say: (text: string, undo?: () => void) => setSaid({ text, undo }),
    send,
    undo,
    /** A reply that goes out later: Undo stops it, in turn with the rest. What it gives back takes it off the undo list. */
    hold: (id: string, name: string, text: string, cancel: () => void) => {
      const off: Off = { id, name, before: {}, body: {}, saved: Promise.resolve(), cancel };
      stack.current.push(off);
      setSaid({ text, undo: true, ends: Date.now() + UNDO_S * 1000 });
      return () => {
        stack.current = stack.current.filter((o) => o !== off);
      };
    },
    done: (l: LeadSummary, text = `${nameOf(l)} is done`) => put(l, inDays(DONE_DAYS), text),
    snooze: (l: LeadSummary, how: SnoozeFor) => {
      const until = how === "reply" ? replyDay() : inDays(how);
      return put(l, until, `${nameOf(l)}: ${how === "reply" ? "until they reply, or" : "back"} ${dayLabel(until)}`, how === "reply" || undefined);
    },
    mask: (l: LeadSummary) => (over[l.id!] ? { ...l, ...over[l.id!] } : l),
    /** A lead's own page put it off itself: kept here, so Z undoes it there and back on Today. */
    remember: (before: LeadSummary, after: Lead) => {
      // Under a reply that is counting down: the Undo on screen is that reply's.
      const at = stack.current.findIndex((o) => o.cancel);
      stack.current.splice(at < 0 ? stack.current.length : at, 0, {
        id: before.id!,
        name: nameOf(before),
        ...undoOf(before),
        until: after.snoozeUntil,
        saved: Promise.resolve(),
        landed: true,
      });
    },
    /** What undoes the last one put off, taken from here when it is this lead: its page sends it. Or why not, in words.
        `snoozeUntil`: the lead's as its page has it. */
    take: (id: string, snoozeUntil: string | undefined): LeadPatch | string => {
      const off = stack.current.at(-1);
      if (off?.id !== id || off.cancel) return "Nothing to undo here.";
      if (!off.landed) return "Still saving. Try again.";
      stack.current.pop();
      const row = rows.current?.find((r) => r.id === id);
      // They wrote, or it was moved since, by this page's copy or the list's: the same check as `undo`.
      return snoozeUntil === off.until && row?.snoozeUntil === off.until ? off.body : `${off.name} has changed since, so it stays as it is.`;
    },
  };
}
export type PutOff = ReturnType<typeof usePutOff>;
/** Under the rules a quote comes back for want of an answer (`noReply` in lib/leads/lead-desk.ts); nothing else does. */
export const untilReply = (l: LeadSummary) => LEAD_RULES && listStage(l) === "Quoted";
const replyDay = () => morningOf(plusDays(ymdPT(), REPLY_DAYS));

/** H's menu, on the selected row. Mounted only while open: a closed menu left in the page would hold off the hover peek. */
export function SnoozeMenu({ l, pick, close }: { l: LeadSummary; pick: (how: SnoozeFor) => void; close: () => void }) {
  // Astryx moves focus into a menu that opens, not into one that starts open.
  const [isOpen, setOpen] = React.useState(false);
  React.useEffect(() => {
    const f = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(f);
  }, []);
  const item = (label: string, key: string, how: SnoozeFor) => ({ label, endContent: <Kbd keys={key} />, onClick: () => pick(how) });
  return (
    <DropdownMenu
      isMenuOpen={isOpen}
      onOpenChange={(o) => !o && close()}
      menuWidth={280}
      alignment="end"
      renderTrigger={({ ref, id }) => (
        <span ref={ref} id={id} aria-label={`Snooze ${nameOf(l)}`} style={{ alignSelf: "stretch" }} />
      )}
      items={[
        item("Tomorrow", "1", 1),
        item("3 days", "3", 3),
        item("A week", "w", 7),
        ...(untilReply(l) ? [item(`Until they reply, or ${dayLabel(replyDay())}`, "r", "reply")] : []),
      ]}
    />
  );
}

/** The keys in one line, over the list: under it, the toast covered them. */
export function KeyHints() {
  const hints: [string[], string][] = [
    [["j", "k"], "Move"],
    [["enter"], "Open"],
    [["e"], "Done"],
    [["h"], "Snooze"],
    [["z"], "Undo"],
    [["/"], "Search"],
  ];
  return (
    <HStack gap={4} vAlign="center" wrap="wrap">
      {hints.map(([keys, word]) => (
        <HStack key={word} gap={1} vAlign="center">
          {keys.map((k) => (
            <Kbd key={k} keys={k} />
          ))}
          <Text type="supporting" color="secondary">
            {word}
          </Text>
        </HStack>
      ))}
    </HStack>
  );
}

/** Rows: hover ink 3%, pressed 6%, selected teal 8%, color only. Written over Astryx's own fills. */
export const KEYS_CSS =
  "[data-astryx-desk][data-astryx-desk] li[data-key-row]{transition:background-color 120ms;outline-offset:-2px!important}@media (hover:hover){[data-astryx-desk][data-astryx-desk] li[data-key-row]:hover{background-color:color-mix(in oklab,var(--color-text-primary) 3%,transparent)}}[data-astryx-desk][data-astryx-desk] li[data-key-row]:active{background-color:color-mix(in oklab,var(--color-text-primary) 6%,transparent)}[data-astryx-desk][data-astryx-desk] li[data-key-row]:has([aria-current=true]){background-color:color-mix(in oklab,var(--color-accent) 8%,transparent)}[data-key-home]:focus{outline:none}";

/** Seconds left, counting on screen; a screen reader hears the first number only. */
function Secs({ ends }: { ends: number }) {
  const left = () => Math.max(0, Math.ceil((ends - Date.now()) / 1000));
  const [n, setN] = React.useState(left);
  const [first] = React.useState(n);
  React.useEffect(() => {
    const t = setInterval(() => setN(left()), 250);
    return () => clearInterval(t);
  });
  return (
    <>
      <VisuallyHidden>{first} s</VisuallyHidden>
      <span aria-hidden>{n} s</span>
    </>
  );
}
export const saidLine = (said: PutOff["said"]) =>
  said?.ends ? (
    <>
      {said.text} <Secs key={said.ends} ends={said.ends} />
    </>
  ) : (
    said?.text
  );

/** One line over the desk with an Undo. */
export function DeskToast({ text, onUndo, bottom, ...rest }: { text: React.ReactNode; onUndo?: () => void; bottom: string; role?: string }) {
  return (
    <div
      {...rest}
      style={{
        position: "fixed",
        left: "50%",
        transform: "translateX(-50%)",
        bottom,
        zIndex: 30,
        width: "min(420px, calc(100vw - 32px))",
        padding: "10px 10px 10px 16px",
        borderRadius: 16,
        display: "flex",
        alignItems: "center",
        gap: 12,
        background: "var(--color-background-popover)",
        boxShadow: "0 12px 30px -10px rgb(0 0 0 / 0.6), inset 0 0 0 1px var(--color-border)",
      }}
    >
      <span style={{ flex: 1, minWidth: 0, ...(onUndo ? { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } : { padding: "6px 0" }) }}>
        <Text type="body">{text}</Text>
      </span>
      {onUndo ? <Button label="Undo" variant="primary" onClick={onUndo} /> : null}
    </div>
  );
}
