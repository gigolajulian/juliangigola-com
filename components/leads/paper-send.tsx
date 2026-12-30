"use client";

/* ── sending a paper from the desk ────────────────────────────────
 * One way out for a quote or an invoice, from the lead page's step (`send-doc.tsx`) and from the full form (`paper-sheet.tsx`).
 * Send waits UNDO_S with Undo and writes nothing before that. Then, in order: the paper is read again and may still go, it is
 * saved on the lead (once), its PDF is made, the Gmail draft takes it, and the draft is sent. The send route marks it sent and
 * moves the stage. A retry picks up where the last try stopped, so there is never a second paper or a second mail.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { sendWords } from "@/components/leads/compose";
import { makePdf } from "@/components/leads/invoice";
import { useUndoWindow } from "@/components/leads/undo-window";
import { docAmount, docMail, mailName, type DocKind } from "@/lib/leads/doc-send";
import { dueOf, shortDate, type Invoice } from "@/lib/leads/invoice";
import { deskCall } from "@/lib/leads/lead-desk";
import type { Lead, LeadSummary } from "@/lib/leads/leads";
import { draftOf, mayGo, paperId, paperName, paperSays, type Doc } from "@/lib/leads/paper";
import { errorText } from "@/lib/utils";

const base64 = (file: File) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1]);
    r.onerror = () => no(new Error("Could not read the PDF."));
    r.readAsDataURL(file);
  });

/** The Gmail draft of a paper, by lead and number. Kept past the step itself, so a step that closed while Gmail's answer was
    missing takes up the same draft: the server sends a draft once, and a second draft would be a second mail. */
type Draft = { id: string; messageId?: string; holds?: string; unsure?: boolean; sent?: boolean; gone?: boolean };
const drafts = new Map<string, Draft>();
/** No message has this id, so a send asked with it only settles an earlier one, or says the draft is still there. */
const ASK = "none";

type Saved = { doc: Invoice; lead: Lead };

export function usePaperSend({
  kind,
  l,
  lead,
  made,
  start,
  changed = false,
  amount,
  due,
  typed,
  photo,
  replyTo,
  hold,
  onRead,
  onSent,
  save,
  moved,
}: {
  kind: DocKind;
  l: LeadSummary;
  lead: Lead;
  /** The paper as it is on the lead; undefined while none is made. */
  made: Doc | undefined;
  /** The number of the paper it opened with: an earlier send of it may have no answer yet. */
  start?: string;
  /** The page on screen says something the saved one does not: it is saved first. */
  changed?: boolean;
  /** The number and the last day as they are on screen. */
  amount: string;
  due: string;
  /** His own words, or null while the mail is written from the paper. */
  typed: string | null;
  photo: { src: string; key?: string } | null;
  /** Their last mail in Gmail, so this lands in its thread. */
  replyTo?: string;
  hold: (on: boolean) => void;
  onRead: (l: Lead) => void;
  onSent: (say: string, after?: Lead) => void;
  save: () => Promise<Saved>;
  /** A paper made now would start from other numbers than the ones on screen. */
  moved?: (at: Lead) => boolean;
}) {
  const Noun = kind === "quote" ? "Quote" : "Invoice";
  const noun = Noun.toLowerCase();
  const first = l.name.split(" ")[0] || "there";
  const [note, setNote] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  // No answer from Gmail: only the same draft may be tried again, so nothing on it changes.
  const before = start && drafts.get(`${l.id}:${start}`);
  const [unsure, setUnsure] = React.useState(!!(before && before.unsure));
  const [gone, setGone] = React.useState(!!(before && before.sent));
  const latest = React.useRef(lead);
  React.useLayoutEffect(() => {
    latest.current = lead;
  }, [lead]);
  const { left, start: startWindow, stop } = useUndoWindow((say) => {
    setNote(say);
    hold(false);
  });
  const running = left !== null;

  // The PDF of an earlier try, good while the paper says the same.
  const file = React.useRef<{ says: string; file: File } | null>(null);
  // His own details are on it too and not in what the paper says: a change of those makes it again (`forget`).
  const details = React.useRef(0);
  async function pdf(doc: Invoice, at: Lead): Promise<File> {
    const says = paperSays(at, kind, doc);
    if (file.current?.says === says) return file.current.file;
    const of = details.current;
    const made = await makePdf(doc, l, at, photo && photo.key === doc.b?.photo ? photo.src : undefined);
    if (of === details.current) file.current = { says, file: made };
    return made;
  }

  /** The paper as the server has it now, against what was on screen at the press. Null: nothing may go, and he is told why. */
  async function check(): Promise<{ doc: Invoice; lead: Lead } | null> {
    const { lead: read } = await deskCall<{ lead: Lead }>({ path: `?id=${encodeURIComponent(l.id!)}` }).catch((e: unknown) => {
      throw new Error(`Could not check the ${noun} first, so nothing was sent. ${errorText(e)}`);
    });
    // A read can lag a write this page has the answer to.
    const at = (read.rev ?? 0) < (latest.current.rev ?? 0) ? latest.current : read;
    const may = mayGo(at, kind, made?.no, { lead, moved: moved?.(at) });
    if ("go" in may) {
      // Nothing is saved over a send with no answer: only the same draft is asked about.
      if (may.go && (!changed || unsure)) return { doc: may.go as Invoice, lead: at };
      if ((at.rev ?? 0) > (latest.current.rev ?? 0)) {
        // The save goes on top of the version just read (writing the draft made one), once the page holds it.
        onRead(at);
        await new Promise((r) => setTimeout(r));
      }
      return save();
    }
    if (may.over) onSent(may.say, at);
    else {
      onRead(at);
      setNote(may.say);
    }
    return null;
  }

  type Answer = { sent?: boolean; unsure?: boolean; gone?: boolean; stopped?: boolean; say: string; lead?: Lead };
  async function ask(body: { id: string; messageId: string; no: string; paper: string; edited: string }): Promise<Answer> {
    const res = await fetch("/api/leads/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    }).catch(() => null);
    // No answer at all: it may have landed.
    if (!res) return { unsure: true, say: "No answer. Nothing is sent twice: try again in a minute." };
    const o = (await res.json().catch(() => ({}))) as { status?: string; error?: string; lead?: Lead };
    return {
      sent: res.status === 200 && o.status === "sent",
      // An answer that does not say, from a server that broke, may have sent too.
      unsure: o.status === "unknown" || (res.status >= 500 && !o.status),
      gone: o.status === "gone",
      stopped: o.status === "stopped",
      say: o.status === "edited" ? "Changed in Gmail since. Nothing sent. Send again uses the message written here." : sendWords(res.status, o).say,
      lead: o.lead,
    };
  }

  /** What an answer means here, kept with the draft for the next time this step opens. */
  function finish(key: string, draft: Draft, a: Answer, no: string) {
    setUnsure(!!a.unsure);
    if (a.gone) {
      drafts.set(key, { id: draft.id, gone: true });
      return setNote("That draft is gone from Gmail: sent or discarded there. Look in Sent first. Send again makes a new one.");
    }
    drafts.set(key, { ...draft, unsure: a.unsure, sent: a.sent, ...(a.sent || a.unsure ? {} : { holds: undefined }) });
    // Sent or paid from elsewhere in the meantime: the page shows the lead as it is.
    if (a.stopped) return onSent(a.say, a.lead);
    if (!a.sent) return setNote(a.say);
    setGone(true);
    onSent(`${Noun} ${no} sent to ${first}.`, a.lead);
  }

  async function go() {
    setBusy(true);
    setNote(null);
    try {
      const has = await check();
      if (!has) return;
      const { no } = has.doc;
      // The server's own numbers, against the ones on the screen when he pressed Send.
      if (docAmount(kind, has.doc) !== amount) throw new Error(`${Noun} ${no} came out at ${docAmount(kind, has.doc)}. Check it, then send.`);
      if (typed !== null && dueOf(has.doc) !== due) throw new Error(`The day on it is now ${shortDate(dueOf(has.doc))}. Check your message, then send.`);
      // Written from the paper as saved: its day is the server's.
      const say = typed ?? docMail(kind, first, has.doc);
      const key = `${l.id}:${no}`;
      const paper = paperId(l.id, has.doc);
      // The version whose page is on the mail: the server sends no other.
      const edited = has.doc.editedAt ?? "";
      const says = paperSays(has.lead, kind, has.doc);
      const holds = `${says}${say}`;
      // An earlier try's draft: from this visit, or logged on the lead before a reload.
      const logged = draftOf(has.lead, has.doc);
      let draft = drafts.get(key);
      // Another screen's is newer than the one from here.
      if (logged && logged !== draft?.id) draft = { id: logged };
      // He was told it left Gmail and pressed Send again: a new one.
      if (draft?.gone) draft = undefined;
      else if (draft && (draft.unsure || !draft.messageId)) {
        const was = await ask({ id: draft.id, messageId: ASK, no, paper, edited });
        if (was.sent || was.unsure || was.gone) return finish(key, draft, was, no);
      }
      const file = await pdf(has.doc, has.lead);
      if (!draft || draft.holds !== holds) {
        const o = await deskCall<{ draft: { id: string; messageId: string } }>({
          path: "/draft",
          method: "POST",
          body: JSON.stringify({
            to: l.email,
            // The send goes by the number. The words are for the Gmail sync, when he sends this draft from Gmail himself.
            paper: no,
            subject: `${paperName(has.doc)}, ${has.doc.lines[0].desc.toLowerCase()}`,
            text: say,
            file: { name: mailName(file.name), data: await base64(file) },
            ...(replyTo ? { replyTo } : {}),
            ...(draft ? { id: draft.id } : {}),
          }),
        });
        draft = { id: o.draft.id, messageId: o.draft.messageId, holds };
        drafts.set(key, draft);
      }
      finish(key, draft, await ask({ id: draft.id, messageId: draft.messageId!, no, paper, edited }), no);
    } catch (e) {
      setNote(navigator.onLine === false ? "Offline. Send again when you are back." : errorText(e));
    } finally {
      setBusy(false);
      hold(false);
    }
  }

  return {
    /** Seconds until it goes, null when nothing waits. */
    left,
    running,
    busy,
    unsure,
    gone,
    /** Nothing on the page may change. */
    held: running || busy || unsure,
    note,
    setNote,
    pdf,
    /** His details changed: every page made with the old ones is dropped. */
    forget() {
      details.current++;
      file.current = null;
    },
    send() {
      if (running || busy) return;
      setNote(null);
      hold(true);
      startWindow(() => void go());
    },
    undo() {
      stop();
      hold(false);
    },
  };
}
