/**
 * The lead desk's keyboard shortcuts (desktop, or an iPad with a keyboard).
 * One key map, so the list and the open lead read keys the same way.
 */
export type LeadKey =
  | { do: "palette" }
  | { do: "help" }
  | { do: "close" }
  | { do: "move"; by: 1 | -1 }
  | { do: "new" }
  | { do: "refresh" }
  | { do: "reply" }
  | { do: "snooze" }
  | { do: "snoozeFor"; days: number }
  | { do: "archive" }
  | { do: "done" }
  | { do: "undo" }
  | { do: "task" }
  | { do: "stage"; at: number };

type Press = { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey?: boolean };

/** `typing`: a text field has focus (notes autosave), so only ⌘K gets through.
    `triage` (lib/flags/leadkeys.ts): E is Done, H is Snooze beside S, Z undoes and / opens the search. */
export function leadKey(e: Press, typing: boolean, snoozing: boolean, triage = false): LeadKey | null {
  const k = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && !e.altKey && k === "k") return { do: "palette" };
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return null;
  if (k === "escape") return { do: "close" };
  if (snoozing) {
    if (k === "1") return { do: "snoozeFor", days: 1 };
    if (k === "3") return { do: "snoozeFor", days: 3 };
    if (k === "w") return { do: "snoozeFor", days: 7 };
    // The snooze menu is open: a stray digit must not move the stage.
    if (/^[0-9]$/.test(k)) return null;
  }
  // Ten stages: 0 is the tenth, Lost.
  if (/^[0-9]$/.test(k)) return { do: "stage", at: k === "0" ? 9 : Number(k) - 1 };
  if (triage) {
    // Shift with one of these is a slip, not a key of its own.
    if (e.shiftKey && /^[ehz]$/.test(k)) return null;
    if (k === "e") return { do: "done" };
    if (k === "h") return { do: "snooze" };
    if (k === "z") return { do: "undo" };
    if (k === "/") return { do: "palette" };
  }
  switch (k) {
    case "?":
      return { do: "help" };
    case "j":
      return { do: "move", by: 1 };
    case "k":
      return { do: "move", by: -1 };
    case "n":
      return { do: "new" };
    case "u":
      return { do: "refresh" };
    case "r":
      return { do: "reply" };
    case "s":
      return { do: "snooze" };
    case "e":
      return { do: "archive" };
    case "t":
      return { do: "task" };
    default:
      return null;
  }
}

/** A text field, select or editable region has focus. */
export const typingIn = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** The press belongs to something else: an input method, a field, or whatever menu, list or dialog is open. */
export const keyTaken = (e: KeyboardEvent) =>
  e.defaultPrevented ||
  e.isComposing ||
  e.keyCode === 229 ||
  typingIn(e.target) ||
  !!document.querySelector("dialog[open]") ||
  (e.target instanceof Element && !!e.target.closest('[role="menu"],[role="listbox"],[role="dialog"],[role="combobox"],[aria-haspopup][aria-expanded="true"]'));
