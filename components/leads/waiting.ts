"use client";

/* ── clearing the people waiting on Today: drafts, his words and the send ──
 * Kept on the desk, not on the page, so a refresh or a look at another tab loses no text and stops no send.
 * A draft is opened (`/desk`, "open") only for the person shown and the next one: the first open writes it. Message text stays in
 * memory here and is never logged or stored.
 * Send is the compose sheet's own path (`/draft`, then `/send`: his sign-in only, one email per draft for any number of taps),
 * after the same UNDO_S. The person leaves the list at once and comes back when it does not go out.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { LATE_MS, sendWords, UNDO_S } from "@/components/leads/compose";
import { refreshMail, useMails } from "@/components/leads/mail-state";
import { waiting, type DeskMail } from "@/components/leads/reply";
import type { PutOff } from "@/components/leads/triage";
import { deskCall, now } from "@/lib/leads/lead-desk";
import type { Lead, LeadSummary } from "@/lib/leads/leads";
import { statusOf } from "@/lib/http";
import { canonicalEmail } from "@/lib/seal";
import { errorText } from "@/lib/utils";

/** A form and its copy in Gmail land minutes apart. */
const SAME_MS = 10 * 60e3;
/** Longer than the Gmail sync takes to put a sent reply on its lead. */
const SYNC_MS = 60 * 60e3;
/** Their last message, when Mail holds it and he has not answered it. */
export function lastFrom(mail: DeskMail[] | null, l: LeadSummary): DeskMail | null {
  if (!l.mail?.in) return null;
  const m = mail?.find((x) => canonicalEmail(x.body.from) === canonicalEmail(l.email));
  return m && waiting(m) && m.received >= Date.parse(l.mail.at) - SAME_MS ? m : null;
}

export type Drafted = { text: string | null; failed?: true };
const without = <T,>(o: Record<string, T>, id: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== id));

export function useWaiting(putOff: PutOff) {
  /** The one-at-a-time view, and whose reply is being written in it. */
  const [open, setOpen] = React.useState(false);
  const [write, setWrite] = React.useState<string | null>(null);
  /** What he did with the ones not answered, for the count at the end. */
  const [put, setPut] = React.useState<Record<string, "done" | "later">>({});
  const [texts, setTexts] = React.useState<Record<string, string>>({});
  const [drafts, setDrafts] = React.useState<Record<string, Drafted>>({});
  /** When a reply left, by lead. Infinity: it has not yet, so nothing else goes to them, whatever they write. */
  const [gone, setGone] = React.useState<Record<string, number>>({});
  const mails = useMails();
  const asked = React.useRef(new Set<string>());
  // The Gmail draft of a send that failed: the next try sends that same one, so an answer that was lost never makes two emails.
  const held = React.useRef(new Map<string, { id: string; messageId: string; text: string | null }>());
  const timers = React.useRef(new Set<ReturnType<typeof setTimeout>>());
  React.useEffect(() => {
    const all = timers.current;
    return () => all.forEach(clearTimeout);
  }, []);
  // The words are only here: closing the page now would send nothing and lose them, so the browser asks.
  const loses = Object.values(gone).includes(Infinity) || Object.values(texts).some((t) => t.trim());
  React.useLayoutEffect(() => {
    if (!loses) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", ask);
    return () => removeEventListener("beforeunload", ask);
  }, [loses]);

  const load = React.useCallback((id: string) => {
    if (asked.current.has(id)) return;
    asked.current.add(id);
    deskCall<{ draft: { text: string } | null }>({ path: "/desk", method: "POST", body: JSON.stringify({ id, do: "open" }) }).then(
      (o) => setDrafts((d) => ({ ...d, [id]: { text: o.draft?.text ?? null } })),
      () => setDrafts((d) => ({ ...d, [id]: { text: null, failed: true } })),
    );
  }, []);
  const again = (id: string) => {
    asked.current.delete(id);
    setDrafts((d) => without(d, id));
    load(id);
  };

  async function sendNow(l: LeadSummary, subject: string, text: string, m: DeskMail | null) {
    const id = l.id!;
    let d = held.current.get(id);
    // Sent by hand in Gmail or discarded there: only he knows which, so the next Send, a new draft, is his call.
    const left = () => {
      held.current.delete(id);
      return new Error("Its draft is gone from Gmail, sent or discarded there. Check Sent before you send again.");
    };
    if (d?.text !== text) {
      const replyTo = m?.thread
        ? m.id
        : (await deskCall<{ lead: Lead }>({ path: `?id=${encodeURIComponent(id)}` })).lead.events.findLast((e) => e.kind === "wrote")?.ref;
      const body = { to: l.email, subject, text, track: true, ...(replyTo ? { replyTo } : {}), ...(d ? { id: d.id } : {}) };
      const { draft } = await deskCall<{ draft: { id: string; messageId: string } }>({ path: "/draft", method: "POST", body: JSON.stringify(body) }).catch((e: unknown) => {
        if (d && statusOf(e) === 404) throw left();
        throw e;
      });
      d = { id: draft.id, messageId: draft.messageId, text };
      held.current.set(id, d);
    }
    const res = await fetch("/api/leads/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: d!.id, messageId: d!.messageId }),
      cache: "no-store",
    });
    const answer = await res.json().catch(() => ({}));
    const said = sendWords(res.status, answer);
    // Changed in Gmail: the next Send puts the words shown here back in that same draft first.
    if (answer.status === "edited") {
      held.current.set(id, { ...d!, text: null });
      throw new Error("It was changed in Gmail, so nothing was sent. Send again sends the words shown here.");
    }
    if (answer.status === "gone") throw left();
    if (!said.sent) throw new Error(said.say);
    held.current.delete(id);
    setTexts((t) => without(t, id));
  }

  /** Sends what he saw at the press, when UNDO_S is over. */
  const send = (l: LeadSummary, subject: string, text: string, m: DeskMail | null) => {
    const id = l.id!;
    const name = l.name || l.email;
    const began = Date.now();
    const back = () => setGone((g) => without(g, id));
    setTexts((t) => ({ ...t, [id]: text }));
    setGone((g) => ({ ...g, [id]: Infinity }));
    setWrite(null);
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      drop();
      const fail = (why: string) => {
        back();
        putOff.say(`${name} is back. ${why}`);
      };
      if (Date.now() - began > LATE_MS) return fail(`Not sent: the app was away during the ${UNDO_S} s.`);
      sendNow(l, subject, text, m).then(
        () => {
          setGone((g) => ({ ...g, [id]: began }));
          putOff.say(`Sent to ${name}`);
          refreshMail();
        },
        (e: unknown) => fail(navigator.onLine === false ? "Offline, so nothing was sent." : errorText(e)),
      );
    }, UNDO_S * 1000);
    timers.current.add(timer);
    const drop = putOff.hold(id, name, `Reply to ${name} goes out in`, () => {
      clearTimeout(timer);
      timers.current.delete(timer);
      back();
    });
  };

  const n = (how: string) => Object.entries(put).filter(([id, x]) => x === how && !(id in gone)).length;
  const counts: [number, string][] = [
    [Object.keys(gone).length, "answered"],
    [n("done"), "done"],
    [n("later"), "back later"],
  ];
  return {
    /** What he did since the page loaded, in words, once the list is empty. */
    tally: counts.filter(([x]) => x).map(([x, word]) => `${x} ${word}`).join(", "),
    note: (id: string, how: "done" | "later") => setPut((p) => ({ ...p, [id]: how })),
    open,
    setOpen: (on: boolean) => {
      setOpen(on);
      if (!on) setWrite(null);
    },
    write,
    setWrite,
    texts,
    type: (id: string, text: string) => setTexts((t) => ({ ...t, [id]: text })),
    drafts,
    load,
    again,
    send,
    /** A reply to them is counting down. */
    leaving: (id: string) => gone[id] === Infinity,
    /** Answered, until they write again: here, or (after a reload, or from another device) by a tracked email that left within
        SYNC_MS. The Gmail sync says so on the lead itself a few minutes later. */
    answered: (l: LeadSummary) => {
      const m = mails[canonicalEmail(l.email)];
      const left = m && (m.state === "sent" || m.state === "delivered") ? Date.parse(m.at) : 0;
      const at = gone[l.id!] ?? (now() - left < SYNC_MS ? left : 0);
      return at > 0 && !(l.mail?.in && Date.parse(l.mail.at) > at);
    },
  };
}
export type Waiting = ReturnType<typeof useWaiting>;
