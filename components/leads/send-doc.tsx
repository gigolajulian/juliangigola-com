"use client";

/* ── send the quote or the invoice from the lead page ─────────────
 * The step he is on, done in place: the numbers, the mail and the page it carries. How it goes out is in `paper-send.tsx`.
 * A paper made before and not sent goes as it is.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { PAGE_B_CSS, PageB } from "@/components/leads/invoice";
import { usePaperSend } from "@/components/leads/paper-send";
import { UNDO_S } from "@/components/leads/undo-window";
import { useUnsaved } from "@/components/leads/unsaved";
import { adminCall } from "@/lib/admin/admin-call";
import { docAmount, docDays, docMail, fieldsOf, linesOf, movesTo, type DocFields, type DocToSend, docOf } from "@/lib/leads/doc-send";
import { balance, depositOfLead, dueOf, pageWords, shortDate, subtotal, usdTrim, type Crop, type Invoice, type InvoiceDetails, type InvoiceFrom } from "@/lib/leads/invoice";
import { loadImage, shrink, toneFor } from "@/lib/leads/invoice-photo";
import { deskCall, now, shootDay, ymdPT, type Patch } from "@/lib/leads/lead-desk";
import type { Lead, LeadSummary } from "@/lib/leads/leads";
import { papersOf } from "@/lib/leads/paper";
import { SESSION_SHOTS } from "@/lib/leads/plan-frames";
import { siteRateOf } from "@/lib/leads/rates";
import { errorText } from "@/lib/utils";

type Photo = { src: string; key?: string; crop: Crop; tone: "dark" | "light" };
const CENTER: Crop = { x: 0.5, y: 0.5, z: 1 };
const fixed = () => {};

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
  // The paper itself is read from the lead each time, never kept: a payment logged while this is open is on it.
  const [savedNo, setSavedNo] = React.useState<string>();
  const byNo = (at: Lead, no?: string) => papersOf(at, kind).find((d) => d.no === no);
  const made = byNo(lead, savedNo) ?? byNo(lead, doc.made?.no);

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

  const out = usePaperSend({
    kind,
    l,
    lead,
    made,
    start: doc.made?.no,
    amount,
    due: dueOf(asDoc),
    typed,
    photo,
    replyTo,
    hold,
    onRead,
    onSent,
    save,
    moved: (at) => {
      const next = docOf(at, kind, now());
      return JSON.stringify([fieldsOf(at, next), next.from?.lines]) !== JSON.stringify([start, doc.from?.lines]);
    },
  });
  const { left, running, busy, unsure, gone, held, note, setNote } = out;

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
    const it = papersOf(after, kind).at(-1) as Invoice | undefined;
    if (!it) throw new Error(`The ${noun} did not save.`);
    setSavedNo(it.no);
    return { doc: it, lead: after };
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
    out.send();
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
                onClick={out.undo}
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
