"use client";

/* ── a quote or an invoice, every field of it ─────────────────────
 * The full form: New quote and New invoice, on the lead page and on Money, and Edit on a paper that has not gone out. Every
 * field fills the page beside it (design B, `PageB`); the photo is dragged and zoomed inside its column. Under the fields is the
 * mail, and the same Send as the lead page's step (`paper-send.tsx`). Saved and not sent, it shows the page and the mail alone,
 * with Send, Edit, Download and Share. A paper goes out only from under its whole mail.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Deliver, PAGE_B_CSS, PageB } from "@/components/leads/invoice";
import { PAPER_CSS } from "@/components/leads/paper-css";
import { usePaperSend } from "@/components/leads/paper-send";
import { kindOf } from "@/components/leads/shared";
import { UNDO_S } from "@/components/leads/undo-window";
import { useUnsaved } from "@/components/leads/unsaved";
import { adminCall } from "@/lib/admin/admin-call";
import {
  depositOfLead,
  dueOf,
  MAX_INVOICE_ROWS,
  pageWords,
  shortDate,
  subtotal,
  THANKS_NOTES,
  usd,
  usdTrim,
  type Crop,
  type Invoice,
  type InvoiceDetails,
  type InvoiceFrom,
} from "@/lib/leads/invoice";
import { docAmount, docMail, movesTo } from "@/lib/leads/doc-send";
import { loadImage, shrink, toneFor } from "@/lib/leads/invoice-photo";
import { jobOf } from "@/lib/leads/job";
import { mailable } from "@/lib/leads/lead-crm";
import { dayLabel, deskCall, plusDays, ymdPT, type Patch } from "@/lib/leads/lead-desk";
import type { Lead, LeadSummary } from "@/lib/leads/leads";
import { papersOf, paperSays, type Doc } from "@/lib/leads/paper";
import { BOTH, bookedBoth } from "@/lib/leads/rates";
import { errorText } from "@/lib/utils";

type Line = { desc: string; sub: string; amt: string };
const CENTER: Crop = { x: 0.5, y: 0.5, z: 1 };
const fixed = () => {};
/** What the page says, to know whether the form still matches the paper as saved. */
const says = (d: Pick<Invoice, "date" | "lines" | "paid" | "b">) =>
  JSON.stringify([
    d.date,
    d.lines.map((x) => [x.desc.trim(), (x.sub ?? "").trim(), x.qty * x.rate]),
    d.paid,
    d.b && [d.b.due, d.b.to.name, d.b.to.company, d.b.to.email, d.b.project, d.b.caption, d.b.note, d.b.depositNote, d.b.photo, d.b.crop, d.b.tone],
  ]);

export function PaperSheet({
  l,
  full,
  patch,
  done,
  quote = false,
  paper,
  open = "edit",
  replyTo,
  hold = fixed,
  onLead = fixed,
}: {
  l: LeadSummary;
  full: Lead;
  patch: Patch;
  done: () => void;
  /** A new quote, not a new invoice. */
  quote?: boolean;
  /** One made before and not sent: `open` says whether he came to change it or to send it. */
  paper?: Doc;
  open?: "edit" | "send";
  /** Their last mail in Gmail, so this lands in its thread. */
  replyTo?: string;
  /** On from Send until it is out, undone or failed: nothing may take this form away. */
  hold?: (on: boolean) => void;
  /** The lead as the server has it now. Missing after a send that could not be written on it. */
  onLead?: (l?: Lead) => void;
}) {
  const kind = quote ? "quote" : "invoice";
  const Noun = quote ? "Quote" : "Invoice";
  const first = l.name.split(" ")[0] || "them";
  const [savedNo, setSavedNo] = React.useState(paper?.no);
  const [atOpen] = React.useState(() => papersOf(full, kind).map((d) => d.no));
  // Read from the lead each time, never kept: a payment logged while this is open is on it.
  const made = papersOf(full, kind).find((d) => d.no === savedNo);
  const [mode, setMode] = React.useState<"edit" | "send">(paper ? open : "edit");
  /** It is over: sent, or nothing left to send, in the words that say which. */
  const [end, setEnd] = React.useState<string | null>(null);

  const [from, setFrom] = React.useState<InvoiceFrom | null>(null);
  const [editFrom, setEditFrom] = React.useState(false);
  const [date, setDate] = React.useState(() => paper?.date ?? ymdPT());
  // Invoices are due and quotes valid for 7 days (Julian, 2026-12-04: all 7 days).
  const [due, setDue] = React.useState(() => (paper ? dueOf(paper) : plusDays(ymdPT(), 7)));
  const [no, setNo] = React.useState(paper?.no ?? "");
  // Typed over the month's next number: one he sent before the desk made invoices.
  const typedNo = React.useRef(false);
  const shot = (l.shootOn ?? l.when)?.slice(0, 10) ?? ymdPT();
  const b = paper?.b;
  const [project, setProject] = React.useState(b?.project ?? full.company ?? "");
  const [caption, setCaption] = React.useState(b?.caption ?? `Editorial · ${shortDate(shot, true)}`);
  const [to, setTo] = React.useState<InvoiceDetails["to"]>(b?.to ?? { name: l.name, company: full.company ?? "", email: mailable(l.email) ? l.email : "" });
  const [lines, setLines] = React.useState<Line[]>(
    paper?.lines.map((x) => ({ desc: x.desc, sub: x.sub ?? "", amt: String(x.qty * x.rate) })) ?? [
      { desc: bookedBoth(full) ? BOTH.name : (kindOf(l.kind) ?? "Photography"), sub: "", amt: full.quote !== undefined ? String(full.quote) : "" },
    ],
  );
  const [paid, setPaid] = React.useState(paper ? String(paper.paid) : full.deposit ? String(depositOfLead(full)) : "0");
  const [depositNote, setDepositNote] = React.useState(b?.depositNote ?? "Paid at booking");
  const [note, setNote] = React.useState<string[]>([...(b?.note ?? THANKS_NOTES)]);
  const [src, setSrc] = React.useState<string | null>(null);
  const [photoKey, setPhotoKey] = React.useState<string | null>(b?.photo ?? null);
  const [crop, setCropRaw] = React.useState<Crop>(b?.crop ?? CENTER);
  const [tone, setTone] = React.useState<"dark" | "light">(b?.tone ?? "dark");
  const [words, setWords] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [touched, setTouched] = React.useState(false);
  const [file, setFile] = React.useState<{ of: string; file: File } | null>(null);
  const img = React.useRef<HTMLImageElement | null>(null);
  const picked = React.useRef(false);
  const form = React.useRef<HTMLFormElement>(null);
  const head = React.useRef<HTMLHeadingElement>(null);
  const sendAt = React.useRef<HTMLButtonElement>(null);

  const numbered = !!savedNo;
  React.useEffect(() => {
    let live = true;
    deskCall<{ from: InvoiceFrom | null; no?: string; quoteNo?: string }>({ path: `/invoice-from?no=${date}` })
      .then((o) => {
        if (!live) return;
        if (!typedNo.current && !numbered) setNo((quote ? o.quoteNo : o.no) ?? "");
        setFrom((f) => f ?? { ...EMPTY_FROM, ...o.from });
        if (!o.from?.name || !o.from.bank) setEditFrom(true);
      })
      .catch((e: unknown) => live && setErr(errorText(e)));
    return () => void (live = false);
  }, [date, quote, numbered]);

  // A new one starts with the photo and framing of the last paper on this lead; one made before has its own.
  React.useEffect(() => {
    const last = b ?? [...(full.invoices ?? []), ...(full.quotes ?? [])].filter((i) => i.b).sort((x, y) => x.at.localeCompare(y.at)).at(-1)?.b;
    if (!last) return;
    let live = true;
    deskCall<{ photo?: string }>({ path: `/invoice-photo?key=${last.photo}` })
      .then((o) => {
        // His own pick came first: nothing of the last photo is kept.
        if (!live || !o.photo || picked.current) return;
        setSrc((has) => has ?? o.photo!);
        setPhotoKey((has) => has ?? last.photo);
        if (b) return;
        setCropRaw(last.crop);
        setTone(last.tone);
      })
      // Only a head start for a new one: without it the form opens empty, as a first invoice does.
      .catch((e: unknown) => live && b && setErr(errorText(e)));
    return () => void (live = false);
    // Once: a save puts this paper on the lead, and its photo is the one on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The tone follows the framing, read from the pixels under the wordmark.
  React.useEffect(() => {
    if (!src) return;
    let live = true;
    (img.current?.src === src ? Promise.resolve(img.current) : loadImage(src)).then(
      (i) => {
        img.current = i;
        if (live) setTone(toneFor(i, crop));
      },
      () => {},
    );
    return () => void (live = false);
  }, [src, crop]);

  const dep = quote ? 0 : Number(paid) || 0;
  const typed: Pick<Invoice, "date" | "lines" | "paid"> & { b: InvoiceDetails } = {
    date,
    lines: lines.map((x) => ({ desc: x.desc.trim(), sub: x.sub.trim(), qty: 1, rate: Math.round((Number(x.amt) || 0) * 100) / 100 })),
    paid: dep,
    // Trimmed as the server does, so a space at the end is no change.
    b: {
      due,
      to: { name: to.name.trim(), company: to.company.trim(), email: to.email.trim() },
      project: project.trim(),
      caption: caption.trim(),
      note: note.map((x) => x.trim()) as InvoiceDetails["note"],
      depositNote: depositNote.trim(),
      photo: photoKey ?? "",
      crop,
      tone,
    },
  };
  const changed = mode === "edit" && !!made && says(typed) !== says(made);
  // On screen: the form's page, or the paper as saved.
  const shown = (mode === "edit" || !made ? { ...typed, no: no || (quote ? "Q" : ""), at: "", payments: made?.payments } : made) as Invoice;
  const W = pageWords(shown, quote ? depositOfLead({ ...full, quotes: made ? [made] : undefined }) : 0);
  const text = words ?? docMail(kind, first === "them" ? "there" : first, shown);
  const canMail = mailable(l.email);

  /** Saved once: what is on the lead already is changed there, never made a second time. A new number is the server's. */
  async function save(): Promise<{ doc: Invoice; lead: Lead }> {
    let key = photoKey;
    if (!key) {
      const o = await adminCall<{ key?: string }>("/api/leads/invoice-photo", { method: "POST", body: JSON.stringify({ photo: src }) }, "Could not save the photo.");
      if (!o.key) throw new Error("Could not save the photo.");
      setPhotoKey((key = o.key));
    }
    const page = { ...typed, b: { ...typed.b, photo: key } };
    // An earlier save landed and its answer was lost: that one is this one, never a second.
    const landed = made ? undefined : papersOf(full, kind).find((d) => !atOpen.includes(d.no) && says(d) === says(page));
    if (landed) {
      setSavedNo(landed.no);
      return { doc: landed as Invoice, lead: full };
    }
    const lead = await patch(
      made ? { paperEdit: { no: made.no, page } } : quote ? { quoteDoc: page } : { invoice: { ...(typedNo.current ? { no } : {}), ...page } },
    );
    const doc = made ? papersOf(lead, kind).find((d) => d.no === made.no) : papersOf(lead, kind).at(-1);
    if (!doc) throw new Error(`The ${kind} did not save.`);
    setSavedNo(doc.no);
    setNo(doc.no);
    return { doc: doc as Invoice, lead };
  }

  const out = usePaperSend({
    kind,
    l,
    lead: full,
    made,
    start: paper?.no,
    changed,
    amount: docAmount(kind, shown),
    due: dueOf(shown),
    typed: words,
    photo: src ? { src, key: photoKey ?? undefined } : null,
    replyTo,
    hold,
    onRead: onLead,
    onSent: (say, after) => {
      setEnd(say);
      onLead(after);
    },
    save,
  });
  const held = out.held || saving;
  // With no answer from Gmail the page is locked, and he can still leave it.
  const going = out.running || out.busy || saving;
  useUnsaved(!end && ((mode === "edit" && touched) || words !== null || out.held), false);

  // Its PDF, ready before the tap: Share needs one in hand.
  const ready = (mode === "send" || !!end) && !out.held && made && !changed ? paperSays(full, kind, made) : "";
  React.useEffect(() => {
    if (!ready || !made || file?.of === ready) return;
    let live = true;
    out.pdf(made as Invoice, full).then(
      (x) => live && setFile({ of: ready, file: x }),
      (e: unknown) => live && setErr(errorText(e)),
    );
    return () => void (live = false);
    // The paper's own words are the key: a new render with the same paper makes nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // The page he comes to is read from its top.
  React.useEffect(() => {
    head.current?.focus({ preventScroll: true });
    head.current?.scrollIntoView?.({ block: "nearest" });
  }, [mode, end]);

  const pick = async (f?: File) => {
    if (!f) return;
    picked.current = true;
    setErr(null);
    try {
      setSrc(await shrink(f));
      setPhotoKey(null);
      setCropRaw(CENTER);
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const setLine = (i: number, k: keyof Line) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setLines(lines.map((x, j) => (j === i ? { ...x, [k]: k === "amt" ? e.target.value.replace(/[^\d.]/g, "") : e.target.value } : x)));

  /** The browser names a missing field; what it cannot see is said here. */
  const whole = () => {
    if (mode === "send") return true;
    if (form.current && !form.current.reportValidity()) return false;
    if (!src) return void setErr("Add a photo.");
    return true;
  };
  const keep = async () => {
    if (held || !whole()) return;
    setErr(null);
    out.setNote(null);
    setSaving(true);
    try {
      if (!made || changed) await save();
      setTouched(false);
      setMode("send");
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setSaving(false);
    }
  };
  const send = () => {
    if ((held && !out.unsure) || !whole()) return;
    setErr(null);
    if (!from?.name || (!quote && !from.bank)) {
      setMode("edit");
      setEditFrom(true);
      return setErr("Add your details for invoices first.");
    }
    if (subtotal(shown.lines) <= 0) return setErr("Add the price.");
    if (!quote && W.amount <= 0) return setErr("Nothing is left to pay on this invoice.");
    if (dueOf(shown) < ymdPT()) return setErr(`${quote ? "Its last day" : "Its due day"}, ${dayLabel(`${dueOf(shown)}T12:00:00`)}, has passed. Change the day, then send.`);
    if (!text.trim()) return setErr("Write the message.");
    out.send();
  };

  const page = (
    <div className="pp-page" inert={mode === "send" || held || !!end}>
      <PageB
        no={shown.no}
        date={shown.date}
        due={dueOf(shown)}
        to={shown.b?.to ?? to}
        project={shown.b?.project ?? ""}
        caption={shown.b?.caption ?? ""}
        note={shown.b?.note ?? []}
        rows={[...shown.lines.map((x) => ({ t: x.desc, sub: x.sub ?? "", n: x.qty * x.rate })), ...(W.taken ? [W.taken] : [])]}
        total={W.amount}
        w={W}
        from={from}
        src={src}
        crop={shown.b?.crop ?? crop}
        setCrop={setCropRaw}
        tone={shown.b?.tone ?? tone}
      />
    </div>
  );
  const files = file ? <Deliver file={file.file} /> : <span className="pp-soft">Making the PDF</span>;
  const said = err ?? out.note;
  const goes = movesTo(kind, full.stage);
  const status = (
    <p className={err ? "pp-err" : "pp-soft"} role={err ? "alert" : "status"}>
      {said ?? (out.running ? `Nothing is sent${mode === "edit" ? " or saved" : ""} for ${UNDO_S} seconds.` : saving ? "Saving" : canMail ? (goes ? `Send moves it to ${goes}.` : "") : "No email on this lead, so it can't be sent from here. Download or share it once it is saved.")}
    </p>
  );
  const mail = canMail ? (
    <fieldset>
      <legend>The mail to {l.email}</legend>
      <textarea aria-label={`Message to ${first}`} value={text} onChange={(e) => setWords(e.target.value)} disabled={held} rows={8} />
      {words !== null && !words.includes(docAmount(kind, shown)) && !held ? (
        <p className="pp-soft">
          Your message does not say {docAmount(kind, shown)}.{" "}
          <button type="button" className="pp-link" onClick={() => setWords(null)}>
            Write it again
          </button>
        </p>
      ) : null}
    </fieldset>
  ) : null;
  const sender = canMail ? (
    <>
      <button type="button" className="pp-b" data-main="" ref={sendAt} aria-disabled={going} onClick={send}>
        {out.running ? `Goes out in ${out.left} s` : out.busy ? "Sending" : out.unsure ? "Try again" : `Send ${kind}`}
      </button>
      {out.running ? (
        <button type="button" className="pp-b" onClick={() => (out.undo(), sendAt.current?.focus())}>
          Undo
        </button>
      ) : null}
    </>
  ) : null;

  if (end || out.gone)
    return (
      <div className="pp">
        <style>{PAGE_B_CSS + PAPER_CSS}</style>
        <div className="pp-two">
          {made ? page : null}
          <div className="pp-form">
            <h2 ref={head} tabIndex={-1} className="pp-h">
              {end ?? `${Noun} ${savedNo} is sent. This page shows it once the Gmail sync has read it.`}
            </h2>
            {said ? status : null}
            <div className="pp-act">
              <button type="button" className="pp-b" data-main="" onClick={done}>
                Done
              </button>
              {made ? files : null}
            </div>
          </div>
        </div>
      </div>
    );

  if (mode === "send" && made)
    return (
      <div className="pp">
        <style>{PAGE_B_CSS + PAPER_CSS}</style>
        <div className="pp-two">
          {page}
          <div className="pp-form">
            <div>
              <h2 ref={head} tabIndex={-1} className="pp-h">
                {Noun} {made.no}, not sent
              </h2>
              <p className="pp-soft">
                {docAmount(kind, made)}, {quote ? "good until" : "due"} {dayLabel(`${dueOf(made)}T12:00:00`)}. It is saved on {first === "them" ? "their" : `${first}'s`} page.
              </p>
            </div>
            {mail}
            <div className="pp-act">
              {sender}
              {held ? null : (
                <button type="button" className="pp-b" onClick={() => setMode("edit")}>
                  Edit
                </button>
              )}
            </div>
            {status}
            {going ? null : (
              <div className="pp-act">
                {out.unsure ? null : files}
                <button type="button" className="pp-b" onClick={done}>
                  Done
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );

  const { ours } = jobOf(full);
  const older = quote && !made ? papersOf(full, "quote").filter((q) => !("invoicedAs" in q && q.invoicedAs) && !("replacedBy" in q && q.replacedBy) && ours(q.at)) : [];
  return (
    <form
      ref={form}
      className="pp"
      onInput={() => setTouched(true)}
      onSubmit={(e) => {
        e.preventDefault();
        void keep();
      }}
    >
      <style>{PAGE_B_CSS + PAPER_CSS}</style>
      <h2 ref={head} tabIndex={-1} className="pp-h">
        {made ? `Edit ${kind} ${made.no}` : `New ${kind}`}
      </h2>
      <div className="pp-two">
        {page}
        <div className="pp-form">
          <fieldset disabled={held}>
            <legend>Photo</legend>
            <div className="pp-act">
              <label className="pp-b">
                {src ? "Replace photo" : "Add a photo"}
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
              </label>
              {src ? (
                <button type="button" onClick={() => setCropRaw(CENTER)} className="pp-b">
                  Reset framing
                </button>
              ) : null}
            </div>
            {src ? (
              <label className="pp-zoom">
                Zoom
                <input type="range" min={1} max={3} step={0.01} value={crop.z} onChange={(e) => setCropRaw({ ...crop, z: Number(e.target.value) })} />
                <span>{Math.round(crop.z * 100)}%</span>
              </label>
            ) : null}
            <p className="pp-soft">Drag the photo on the page to move it.</p>
          </fieldset>
          <fieldset disabled={held}>
            <legend>Caption on the photo</legend>
            <label>
              Project
              <input required maxLength={40} value={project} onChange={(e) => setProject(e.target.value)} />
            </label>
            <label>
              Line under it
              <input maxLength={40} value={caption} onChange={(e) => setCaption(e.target.value)} />
            </label>
          </fieldset>
          <fieldset disabled={held} className="pp-c3">
            <legend>{Noun}</legend>
            <label>
              {made ? "No., stays the same" : "No."}
              {/* A quote's number is its own series and the server's to give, and a made paper keeps its own: shown, never typed. */}
              <input
                inputMode="numeric"
                maxLength={9}
                readOnly={quote || !!made}
                pattern={quote || made ? undefined : "\\d{4,6}(-\\d{1,2})?"}
                value={no}
                onChange={(e) => {
                  typedNo.current = true;
                  setNo(e.target.value.trim());
                }}
              />
            </label>
            <label>
              Issued
              <input type="date" required value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </label>
            <label>
              {quote ? "Valid until" : "Due"}
              <input type="date" required value={due} onChange={(e) => e.target.value && setDue(e.target.value)} />
            </label>
          </fieldset>
          <fieldset disabled={held}>
            <legend>{W.to}</legend>
            <label>
              Name
              <input required maxLength={60} value={to.name} onChange={(e) => setTo({ ...to, name: e.target.value })} />
            </label>
            <label>
              Company
              <input maxLength={60} value={to.company} onChange={(e) => setTo({ ...to, company: e.target.value })} />
            </label>
            <label>
              Email on the page
              <input type="email" maxLength={80} value={to.email} onChange={(e) => setTo({ ...to, email: e.target.value })} />
            </label>
          </fieldset>
          <fieldset disabled={held}>
            <legend>Lines</legend>
            {lines.map((x, i) => (
              <div key={i} className="pp-ln">
                <input aria-label={`Line ${i + 1} title`} required maxLength={48} value={x.desc} onChange={setLine(i, "desc")} />
                <input aria-label={`Line ${i + 1} amount`} required inputMode="decimal" value={x.amt} onChange={setLine(i, "amt")} placeholder="0" />
                {lines.length > 1 ? (
                  <button type="button" className="pp-x" aria-label={`Remove line ${i + 1}`} onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                    ×
                  </button>
                ) : (
                  <span aria-hidden="true" />
                )}
                <input aria-label={`Line ${i + 1}, what was done`} maxLength={60} value={x.sub} onChange={setLine(i, "sub")} placeholder="What was done" />
              </div>
            ))}
            {lines.length + (dep ? 1 : 0) < MAX_INVOICE_ROWS ? (
              <button type="button" onClick={() => setLines([...lines, { desc: "", sub: "", amt: "" }])} className="pp-b">
                Add a line
              </button>
            ) : null}
          </fieldset>
          {quote ? null : (
            <fieldset disabled={held} className="pp-c2">
              <legend>Deposit received</legend>
              <label>
                Amount
                <input inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value.replace(/[^\d.]/g, ""))} />
              </label>
              <label>
                Line under it
                <input maxLength={60} value={depositNote} onChange={(e) => setDepositNote(e.target.value)} />
              </label>
              <p className="pp-soft">0 leaves it off. Above 0 it shows as a line and comes off the total.</p>
            </fieldset>
          )}
          <fieldset disabled={held}>
            <legend>Note</legend>
            {note.map((n, i) => (
              <input key={i} aria-label={`Note, line ${i + 1}`} maxLength={44} value={n} onChange={(e) => setNote(note.map((m, j) => (j === i ? e.target.value : m)))} />
            ))}
          </fieldset>
          <p className="pp-tot">
            {W.total} <b>{usd(W.amount)}</b>
          </p>
          {mail}
          {older.length ? (
            <p className="pp-note">
              {older.map((q) => `${q.no} at ${usdTrim(subtotal(q.lines))}`).join(" and ")} will show as Replaced once this is saved or sent.
            </p>
          ) : null}
          <div className="pp-act">
            {sender}
            {held ? null : (
              <>
                <button type="submit" className="pp-b" data-main={canMail ? undefined : ""} disabled={!quote && !no}>
                  {made ? "Save changes" : canMail ? "Save, send later" : `Save ${kind}`}
                </button>
                {from && !editFrom ? (
                  <button type="button" onClick={() => setEditFrom(true)} className="pp-b">
                    Your details
                  </button>
                ) : null}
              </>
            )}
            {going ? null : (
              <button type="button" onClick={() => (made && !paper ? setMode("send") : done())} className="pp-b">
                Cancel
              </button>
            )}
          </div>
          {status}
          {from && editFrom && !held ? (
            <FromForm
              from={from}
              saved={(f) => {
                setFrom(f);
                setEditFrom(false);
                out.forget();
                setFile(null);
              }}
            />
          ) : null}
        </div>
      </div>
    </form>
  );
}

const EMPTY_FROM: InvoiceFrom = {
  name: "",
  a1: "",
  a2: "",
  a3: "",
  email: "hello@juliangigola.com",
  phone: "",
  ein: "",
  signoff: "Best,",
  notes: "",
  bank: "",
  routing: "",
  account: "",
  late: "Late payments add 5% per week.",
  tax: "",
};
const FROM_FIELDS: [keyof InvoiceFrom, string][] = [
  ["name", "Name on the invoice"],
  ["a1", "Address, line 1"],
  ["a2", "Address, line 2"],
  ["a3", "City, state, zip"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["ein", "EIN line"],
  ["signoff", "Sign-off"],
  ["notes", "Notes on every invoice"],
  ["bank", "Bank name"],
  ["routing", "Routing number"],
  ["account", "Account number"],
  ["late", "Late fee line"],
  ["tax", "Tax number"],
];

/** His details, once: sealed on the Worker, never in the code (the repo is public). */
function FromForm({ from, saved }: { from: InvoiceFrom; saved: (f: InvoiceFrom) => void }) {
  const [f, setF] = React.useState(from);
  const [err, setErr] = React.useState<string | null>(null);
  const save = () =>
    adminCall<{ from?: InvoiceFrom }>("/api/leads/invoice-from", { method: "PUT", body: JSON.stringify({ from: f }) }, "Could not save.")
      .then((o) => {
        if (!o.from) throw new Error("Could not save.");
        saved(o.from);
      })
      .catch((e: unknown) => setErr(errorText(e)));
  return (
    <fieldset
      onKeyDown={(e) => {
        // Enter here saves these, never the paper around them.
        if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        void save();
      }}
    >
      <legend>Your details for invoices</legend>
      {FROM_FIELDS.map(([k, t]) => (
        <label key={k}>
          {t}
          {k === "notes" ? (
            <textarea
              value={f[k]}
              onChange={(e) => setF({ ...f, [k]: e.target.value })}
              rows={3}
            />
          ) : (
            <input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} autoComplete="off" />
          )}
        </label>
      ))}
      {err ? (
        <p role="alert" className="pp-err">
          {err}
        </p>
      ) : null}
      <button type="button" onClick={save} className="pp-b">
        Save details
      </button>
    </fieldset>
  );
}
