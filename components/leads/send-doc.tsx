"use client";

/* ── send the quote or the invoice from the lead page ─────────────
 * The step he is on, done in place: the numbers, the mail and the page it carries. Send waits UNDO_S with Undo and writes
 * nothing before that. Then, in order: the paper is saved on the lead (once), its PDF is made, the Gmail draft takes it, and the
 * draft is sent. The send route marks it sent and moves the stage. A retry picks up where the last try stopped, so there is
 * never a second paper or a second mail. A paper made before and not sent goes as it is.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { sendWords } from "@/components/leads/compose";
import { makePdf, PAGE_B_CSS, PageB } from "@/components/leads/invoice";
import { UNDO_S, useUndoWindow } from "@/components/leads/undo-window";
import { useUnsaved } from "@/components/leads/unsaved";
import { adminCall } from "@/lib/admin/admin-call";
import { docAmount, docDays, docMail, fieldsOf, linesOf, mailName, movesTo, type DocFields, type DocToSend, docOf, isOut, papersOf, paperSays } from "@/lib/leads/doc-send";
import { balance, depositOfLead, dueOf, namesInvoice, namesQuote, pageWords, shortDate, subtotal, usdTrim, type Crop, type Invoice, type InvoiceDetails, type InvoiceFrom } from "@/lib/leads/invoice";
import { loadImage, shrink, toneFor } from "@/lib/leads/invoice-photo";
import { deskCall, now, shootDay, ymdPT, type Patch } from "@/lib/leads/lead-desk";
import type { Lead, LeadSummary } from "@/lib/leads/leads";
import { SESSION_SHOTS } from "@/lib/leads/plan-frames";
import { siteRateOf } from "@/lib/leads/rates";
import { errorText } from "@/lib/utils";

type Photo = { src: string; key?: string; crop: Crop; tone: "dark" | "light" };
const CENTER: Crop = { x: 0.5, y: 0.5, z: 1 };
const fixed = () => {};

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

/** The photo it starts with: the last paper's on this lead, else his own frame for the session. */
async function firstPhoto(l: Lead): Promise<Photo> {
  const last = [...(l.invoices ?? []), ...(l.quotes ?? [])].filter((i) => i.b).sort((a, b) => a.at.localeCompare(b.at)).at(-1)?.b;
  if (last) {
    const { photo } = await deskCall<{ photo?: string }>({ path: `/invoice-photo?key=${last.photo}` });
    if (photo) return { src: photo, key: last.photo, crop: last.crop, tone: last.tone };
  }
  const name = siteRateOf(l.kind)?.name ?? "";
  const shot = name in SESSION_SHOTS ? SESSION_SHOTS[name as keyof typeof SESSION_SHOTS] : SESSION_SHOTS.Portraits;
  const res = await fetch(shot.src);
  if (!res.ok) throw new Error("Could not load the photo.");
  return framedAt(await shrink(new File([await res.blob()], "photo.jpg")));
}
const framedAt = async (src: string): Promise<Photo> => ({ src, crop: CENTER, tone: toneFor(await loadImage(src), CENTER) });

export function SendDoc({
  doc,
  l,
  lead,
  patch,
  replyTo,
  hold,
  onRead,
  onSent,
  later,
  more,
}: {
  doc: DocToSend;
  l: LeadSummary;
  lead: Lead;
  patch: Patch;
  /** Their last mail in Gmail, so this lands in its thread. */
  replyTo?: string;
  /** On from Send until it is out, undone or failed: the page keeps this step. */
  hold: (on: boolean) => void;
  /** The lead as the server has it now: the page shows that one. */
  onRead: (l: Lead) => void;
  /** Sent. `after`: the lead as the send left it; missing when it could not be written. */
  onSent: (say: string, after?: Lead) => void;
  /** The way out: Tomorrow for a step that is due, Not now for a paper he asked for ahead of it. */
  later: { label: string; go: () => void };
  /** Opens the full form, with every field on the page. */
  more: () => void;
}) {
  const { kind } = doc;
  const quote = kind === "quote";
  const noun = quote ? "quote" : "invoice";
  const Noun = quote ? "Quote" : "Invoice";
  const first = l.name.split(" ")[0] || "there";

  // What he has not typed over follows the lead: a deposit logged while this is open comes off.
  const start = fieldsOf(lead, doc);
  const [edits, setEdits] = React.useState<Partial<DocFields>>({});
  const f: DocFields = { ...start, ...edits };
  const [typed, setTyped] = React.useState<string | null>(null);
  const [photo, setPhoto] = React.useState<Photo | null>(null);
  const [from, setFrom] = React.useState<InvoiceFrom | null>(null);
  const [nextNo, setNextNo] = React.useState("");
  const [days] = React.useState(() => docDays(now()));
  const [note, setNote] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  // No answer from Gmail: only the same draft may be tried again, so nothing on it changes.
  const before = doc.made && drafts.get(`${l.id}:${doc.made.no}`);
  const [unsure, setUnsure] = React.useState(!!before?.unsure);
  const [gone, setGone] = React.useState(!!before?.sent);

  // The PDF of an earlier try, good while the paper says the same.
  const file = React.useRef<{ says: string; name: string; data: string } | null>(null);
  // The paper itself is read from the lead each time, never kept: a payment logged while this is open is on it.
  const [savedNo, setSavedNo] = React.useState<string>();
  const byNo = (at: Lead, no?: string) => papersOf(at, kind).find((d) => d.no === no);
  const made = byNo(lead, savedNo) ?? byNo(lead, doc.made?.no);
  const latest = React.useRef(lead);
  React.useLayoutEffect(() => {
    latest.current = lead;
  }, [lead]);

  React.useEffect(() => {
    let live = true;
    const fail = (e: unknown) => live && setNote(errorText(e));
    deskCall<{ from: InvoiceFrom | null; no?: string; quoteNo?: string }>({ path: `/invoice-from?no=${days.date}` }).then((o) => {
      if (!live) return;
      setFrom(o.from);
      setNextNo((quote ? o.quoteNo : o.no) ?? "");
    }, fail);
    firstPhoto(lead).then((p) => live && setPhoto((has) => has ?? p), fail);
    return () => void (live = false);
    // Once: what the lead lends it is what it had when the step opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The shoot, never the call.
  const shoot = shootDay(l);
  const lines = linesOf(lead, doc, f);
  const paid = quote ? 0 : Number(f.paid) || 0;
  const b: Omit<InvoiceDetails, "photo"> = doc.from?.b
    ? { ...doc.from.b, due: days.due }
    : {
        due: days.due,
        to: { name: l.name, company: lead.company ?? "", email: l.email },
        project: (lead.company || l.name).slice(0, 40),
        caption: [lines[0].desc, shoot ? shortDate(ymdPT(Date.parse(shoot.length === 10 ? `${shoot}T20:00:00Z` : shoot)), true) : ""].filter(Boolean).join(" · ").slice(0, 40),
        note: ["Thank you.", "", ""],
        depositNote: "Paid at booking",
        crop: photo?.crop ?? CENTER,
        tone: photo?.tone ?? "dark",
      };
  const page: Pick<Invoice, "no" | "date" | "at" | "lines" | "paid" | "payments"> & { b?: Omit<InvoiceDetails, "photo"> } = made ?? {
    no: nextNo || (quote ? "Q" : ""),
    at: "",
    date: days.date,
    lines,
    paid,
    b,
  };
  const asDoc = page as Invoice;
  const amount = docAmount(kind, asDoc);
  const text = typed ?? docMail(kind, first, asDoc);
  const words = pageWords(asDoc, quote ? depositOfLead({ ...lead, quotes: made ? [made] : undefined }) : 0);

  const { left, start: startWindow, stop } = useUndoWindow((say) => {
    setNote(say);
    hold(false);
  });
  const running = left !== null;
  const held = running || busy || unsure;
  const touched = typed !== null || JSON.stringify(f) !== JSON.stringify(start) || (!!photo && !photo.key && photo.crop !== CENTER);
  useUnsaved(!gone && (touched || held), false);

  const set = (k: keyof DocFields) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = k === "desc" ? e.target.value.slice(0, 48) : e.target.value.replace(k === "photos" ? /\D/g : /[^\d.]/g, "");
    setEdits((o) => ({ ...o, [k]: v }));
  };

  /** Saved once. A quote that nothing was changed on becomes its invoice, as "Make invoice" does. */
  async function save(): Promise<{ doc: Invoice; lead: Lead }> {
    const same = doc.from && f.amount === start.amount && f.paid === start.paid && (!photo || photo.key === doc.from.b?.photo);
    let after: Lead;
    if (same) after = await patch({ quoteToInvoice: doc.from!.no });
    else {
      let key = photo!.key;
      if (!key) {
        const o = await adminCall<{ key?: string }>("/api/leads/invoice-photo", { method: "POST", body: JSON.stringify({ photo: photo!.src }) }, "Could not save the photo.");
        if (!o.key) throw new Error("Could not save the photo.");
        key = o.key;
        setPhoto((p) => p && { ...p, key });
      }
      const body = { date: days.date, lines, paid, b: { ...b, photo: key, crop: photo!.crop, tone: photo!.tone } };
      after = await patch(quote ? { quoteDoc: body, quote: subtotal(lines) } : { invoice: body });
    }
    const it = (quote ? after.quotes : after.invoices)?.at(-1);
    if (!it) throw new Error(`The ${noun} did not save.`);
    setSavedNo(it.no);
    return { doc: it, lead: after };
  }

  /** The paper as the server has it now, against what was on screen at the press. Null: nothing may go, and he is told why. */
  async function check(): Promise<{ doc: Invoice; lead: Lead } | null> {
    const { lead: read } = await deskCall<{ lead: Lead }>({ path: `?id=${encodeURIComponent(l.id!)}` }).catch((e: unknown) => {
      throw new Error(`Could not check the ${noun} first, so nothing was sent. ${errorText(e)}`);
    });
    // A read can lag a write this page has the answer to.
    const at = (read.rev ?? 0) < (latest.current.rev ?? 0) ? latest.current : read;
    const stop = (say: string) => (onRead(at), setNote(say), null);
    const close = (say: string) => (onSent(say, at), null);
    // Not saved yet: one that another screen saved since, or numbers that moved.
    const it = made ? byNo(at, made.no) : papersOf(at, kind).findLast((d) => !byNo(lead, d.no));
    if (it && isOut(at, it)) return close(`${Noun} ${it.no} is already sent. Nothing more went out.`);
    if (!made) {
      if (it) return stop(`${Noun} ${it.no} was made on another screen. Nothing was sent. Check it, then send.`);
      const next = docOf(at, kind, now());
      if (JSON.stringify([fieldsOf(at, next), next.from?.lines]) !== JSON.stringify([start, doc.from?.lines]))
        return stop("The numbers on this lead changed. Nothing was sent. Check them, then send.");
      return save();
    }
    if (!it) return close(`${Noun} ${made.no} is no longer on this lead. Nothing was sent.`);
    if (!quote && balance(it) <= 0) return close(`Invoice ${it.no} is paid. Nothing was sent.`);
    if (paperSays(at, kind, it) !== paperSays(lead, kind, made))
      return stop(`${Noun} ${it.no} changed: it is ${docAmount(kind, it as Invoice)} now. Nothing was sent. Check it, then send.`);
    return { doc: it as Invoice, lead: at };
  }

  type Answer = { sent?: boolean; unsure?: boolean; gone?: boolean; say: string; lead?: Lead };
  async function ask(body: { id: string; messageId: string; paper: string }): Promise<Answer> {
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
      if (typed !== null && dueOf(has.doc) !== dueOf(asDoc)) throw new Error(`The day on it is now ${shortDate(dueOf(has.doc))}. Check your message, then send.`);
      // Written from the paper as saved: its day is the server's.
      const say = typed ?? docMail(kind, first, has.doc);
      const key = `${l.id}:${no}`;
      // Its day too: a number can come back after a paper is deleted.
      const paper = `${key}:${has.doc.at}`;
      const says = paperSays(has.lead, kind, has.doc);
      const holds = `${says}${say}`;
      // An earlier try's draft: from this visit, or logged on the lead before a reload.
      const logged = has.lead.events.findLast((e) => e.kind === "drafted" && e.at >= has.doc.at && !!e.note && (quote ? namesQuote : namesInvoice)(e.note, no))?.ref;
      let draft = drafts.get(key);
      // Another screen's is newer than the one from here.
      if (logged && logged !== draft?.id) draft = { id: logged };
      // He was told it left Gmail and pressed Send again: a new one.
      if (draft?.gone) draft = undefined;
      else if (draft && (draft.unsure || !draft.messageId)) {
        const was = await ask({ id: draft.id, messageId: ASK, paper });
        if (was.sent || was.unsure || was.gone) return finish(key, draft, was, no);
      }
      if (file.current?.says !== says) {
        const pdf = await makePdf(has.doc, l, has.lead, photo && photo.key === has.doc.b?.photo ? photo.src : undefined);
        file.current = { says, name: mailName(pdf.name), data: await base64(pdf) };
      }
      if (!draft || draft.holds !== holds) {
        const { name, data } = file.current!;
        const o = await deskCall<{ draft: { id: string; messageId: string } }>({
          path: "/draft",
          method: "POST",
          body: JSON.stringify({
            to: l.email,
            // "Quote Q1226" and "Invoice 1226": the words the send route and the Gmail sync mark it sent by.
            subject: `${Noun} ${no}, ${has.doc.lines[0].desc.toLowerCase()}`,
            text: say,
            file: { name, data },
            ...(replyTo ? { replyTo } : {}),
            ...(draft ? { id: draft.id } : {}),
          }),
        });
        draft = { id: o.draft.id, messageId: o.draft.messageId, holds };
        drafts.set(key, draft);
      }
      finish(key, draft, await ask({ id: draft.id, messageId: draft.messageId!, paper }), no);
    } catch (e) {
      setNote(navigator.onLine === false ? "Offline. Send again when you are back." : errorText(e));
    } finally {
      setBusy(false);
      hold(false);
    }
  }

  const missing = !from?.name || (!quote && !from.bank);
  function send() {
    if (held && !unsure) return;
    if (running || busy) return;
    if (missing) return setNote("Add your details for invoices first: All fields.");
    if (!made && !photo) return setNote("The photo is not in yet.");
    if (!lines[0].desc) return setNote("Name the session.");
    if (subtotal(asDoc.lines) <= 0) return setNote("Add the price.");
    if (!quote && balance(asDoc) <= 0) return setNote("Nothing is left to pay on this invoice.");
    if (!text.trim()) return setNote("Write the message.");
    setNote(null);
    hold(true);
    startWindow(() => void go());
  }

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const got = e.target.files?.[0];
    if (got) shrink(got).then(framedAt).then(setPhoto, (x: unknown) => setNote(errorText(x)));
  };

  const goes = movesTo(kind, lead.stage);
  // Sent, but the lead could not be written: said here, and never offered again.
  if (gone)
    return (
      <>
        <h2>{Noun} sent</h2>
        <p className="jgo-why">It went out. This page shows it once the Gmail sync has read it, within ten minutes.</p>
      </>
    );

  const field = (label: string, k: keyof DocFields, mode: "text" | "decimal" | "numeric", fixed = false) => (
    <label>
      {label}
      <input value={f[k]} inputMode={mode} autoComplete="off" onChange={set(k)} disabled={held} readOnly={fixed} />
    </label>
  );
  const fact = (label: string, value: string) => (
    <div>
      {label}
      <output>{value}</output>
    </div>
  );

  return (
    <>
      <style>{PAGE_B_CSS}</style>
      <h2>Send the {noun}</h2>
      <p className="jgo-why">
        {made
          ? `${Noun} ${made.no} is made and not sent.`
          : quote
            ? `The price is ${lead.quote !== undefined ? "the one on this lead" : "today's rate"}. Good for 7 days.`
            : `${doc.from ? `From quote ${doc.from.no}. ` : ""}Due in 7 days.`}
      </p>
      <div className="jgo-do">
        <div>
          <div className="jgo-fs">
            {made ? (
              <>
                {fact(quote ? "Session" : "Total", quote ? made.lines[0].desc : usdTrim(subtotal(made.lines)))}
                {fact(quote ? "Price" : "Paid", usdTrim(quote ? subtotal(made.lines) : subtotal(made.lines) - balance(made)))}
                {fact(quote ? "Good until" : "Left", quote ? shortDate(dueOf(made)) : amount)}
              </>
            ) : quote ? (
              <>
                {field("Session", "desc", "text")}
                {field("Price, $", "amount", "decimal")}
                {field("Photos", "photos", "numeric")}
              </>
            ) : (
              <>
                {field("Total, $", "amount", "decimal", (doc.from?.lines.length ?? 0) > 1)}
                {field("Paid, $", "paid", "decimal")}
                {fact("Left", amount)}
              </>
            )}
          </div>
          <textarea
            aria-label={`Message to ${first}`}
            value={text}
            onChange={(e) => setTyped(e.target.value)}
            disabled={held}
            rows={9}
          />
          {typed !== null && !typed.includes(amount) && !held ? (
            <p className="jgo-warn">
              Your message does not say {amount}.{" "}
              <button type="button" onClick={() => setTyped(null)}>
                Write it again
              </button>
            </p>
          ) : null}
          <div className="jgo-act">
            <button type="button" data-main="" aria-disabled={running || busy} onClick={send}>
              {running ? `Goes out in ${left} s` : busy ? "Sending" : unsure ? "Try again" : `Send ${noun}`}
            </button>
            {running ? (
              <button
                type="button"
                onClick={() => {
                  stop();
                  hold(false);
                }}
              >
                Undo
              </button>
            ) : (
              <button type="button" onClick={later.go} disabled={busy || unsure}>
                {later.label}
              </button>
            )}
            {made || held ? null : (
              <button type="button" onClick={more}>
                All fields
              </button>
            )}
          </div>
          <p className="jgo-then" role="status">
            {note ?? (running ? `Nothing is sent or saved for ${UNDO_S} seconds.` : goes ? `Then it moves to ${goes}.` : "The stage stays where it is.")}
          </p>
        </div>
        <div className="jgo-doc">
          {/* A picture of the page: it is changed by the fields, or in the full form. */}
          <div className="jgo-paper" inert>
            <PageB
              no={page.no}
              date={page.date}
              due={dueOf(asDoc)}
              to={page.b?.to ?? b.to}
              project={page.b?.project ?? ""}
              caption={page.b?.caption ?? ""}
              note={page.b?.note ?? []}
              rows={[...page.lines.map((x) => ({ t: x.desc, sub: x.sub ?? "", n: x.qty * x.rate })), ...(words.taken ? [words.taken] : [])]}
              total={words.amount}
              w={words}
              from={from}
              src={photo?.src ?? null}
              crop={made?.b?.crop ?? photo?.crop ?? CENTER}
              setCrop={fixed}
              tone={made?.b?.tone ?? photo?.tone ?? "dark"}
            />
          </div>
          <div>
            <p>{Noun}, as a PDF</p>
            {made || held ? null : (
              <label className="jgo-pick">
                Change photo
                <input type="file" accept="image/*" onChange={pick} />
              </label>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
