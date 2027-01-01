"use client";

/* ── Ask Claude, in the step to do now ───────────────────────────
 * From the mock Julian approved 2027-01-01 ("Ask Claude on a lead"): a quiet button in the lead's step panel asks
 * "What's my next move?" (`app/api/leads/ask`). The answer opens in place under the step: one line on what to do, one on
 * why, chips for what it read, and the one button that does it. A reply comes with its draft, which Save puts in hello@'s
 * Gmail drafts in their thread (`app/api/leads/draft`, logged as Claude's). Nothing here sends.
 * While an answer is open its button is the step's one filled button.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { adminCall } from "@/lib/admin/admin-call";
import type { Answer } from "@/lib/leads/ask";
import { dayLabel } from "@/lib/leads/lead-desk";
import { errorText } from "@/lib/utils";
import { useUnsaved } from "@/components/leads/unsaved";

export function Star() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="jga-star">
      <path fill="currentColor" d="M8 0c.5 4.1 3.9 7.5 8 8-4.1.5-7.5 3.9-8 8-.5-4.1-3.9-7.5-8-8C4.1 7.5 7.5 4.1 8 0z" />
    </svg>
  );
}

type State =
  | { at: "rest" }
  | { at: "read" }
  | { at: "answer"; a: Answer; subject: string; text: string; saving?: boolean; err?: string }
  | { at: "saved"; a: Answer }
  | { at: "fail"; why: string };

type Props = Parameters<typeof Ask>[0];
/** The button and its answer, with their styles. */
export const AskClaude = (p: Props) => (
  <>
    <style>{ASK_CSS}</style>
    <Ask {...p} />
  </>
);

function Ask({
  id,
  to,
  replyTo,
  onWait,
  onPaper,
  onSaved,
  onOpen,
}: {
  /** The lead's plain id. */
  id: string;
  /** Their address when mail to them works; without it a reply is only the step. */
  to: string | null;
  /** Their last mail in Gmail, so the draft lands in its thread. */
  replyTo?: string;
  onWait: (day: string) => void;
  /** Send a quote or an invoice, where the page can. */
  onPaper?: (kind: "quote" | "invoice") => void;
  /** After a save: the page reads the lead again, so History shows the draft. */
  onSaved: () => void;
  /** Its answer is open: the page's other filled buttons go quiet, so there is one. */
  onOpen?: (open: boolean) => void;
}) {
  const [s, setS] = React.useState<State>({ at: "rest" });
  const panel = React.useRef<HTMLDivElement>(null);
  const opener = React.useRef<HTMLButtonElement>(null);
  // Each ask is numbered: an answer or a save that lands after a newer ask, or after Close, is dropped.
  const n = React.useRef(0);
  // The Gmail draft Claude's text went to: a later save updates it, never a second draft in the thread.
  const saved = React.useRef<string | undefined>(undefined);
  // A draft he has not saved is held like any typed text: leaving the lead asks first.
  useUnsaved(s.at === "answer" && s.a.draft ? s.text : "", "");

  const ask = () => {
    const mine = ++n.current;
    setS({ at: "read" });
    adminCall<{ answer: Answer }>("/api/leads/ask", { method: "POST", body: JSON.stringify({ id }) })
      .then(({ answer: a }) => mine === n.current && setS({ at: "answer", a, subject: a.draft?.subject ?? "", text: a.draft?.text ?? "" }))
      .catch((e: unknown) => mine === n.current && setS({ at: "fail", why: errorText(e) }));
  };
  // Only an answer takes the page's filled button: while it reads, the step's own still leads.
  const open = s.at === "answer" || s.at === "saved";
  React.useEffect(() => {
    onOpen?.(open);
    return () => onOpen?.(false);
  }, [onOpen, open]);
  // Focus follows the panel: onto it while it reads, onto the answer's line when it comes, back to the button when it closes.
  React.useEffect(() => {
    if (s.at === "rest") return;
    (panel.current?.querySelector<HTMLElement>("h3,.jga-done") ?? panel.current)?.focus({ preventScroll: true });
  }, [s.at]);
  const close = () => {
    n.current++;
    setS({ at: "rest" });
    requestAnimationFrame(() => opener.current?.focus());
  };

  const save = () => {
    if (s.at !== "answer" || !to || s.saving) return;
    const mine = n.current;
    setS({ ...s, saving: true, err: undefined });
    const body = { to, subject: s.subject, text: s.text, replyTo, by: "claude", ...(saved.current ? { id: saved.current } : {}) };
    adminCall<{ draft: { id: string } }>("/api/leads/draft", { method: "POST", body: JSON.stringify(body) })
      .then(({ draft }) => {
        saved.current = draft.id;
        if (mine !== n.current) return;
        setS((p) => (p.at === "answer" ? { at: "saved", a: p.a } : p));
        onSaved();
      })
      .catch((e: unknown) => mine === n.current && setS((p) => (p.at === "answer" ? { ...p, saving: false, err: errorText(e) } : p)));
  };

  if (s.at === "rest")
    return (
      <div className="jga-row">
        <button ref={opener} type="button" className="jga-ask" onClick={ask}>
          <Star />
          Ask Claude
        </button>
      </div>
    );

  const head = (
    <div className="jga-h">
      <Star />
      <span>Claude, on your next move</span>
      {s.at === "read" ? null : (
        <button type="button" onClick={close}>
          Close
        </button>
      )}
    </div>
  );
  if (s.at === "read")
    return (
      <div ref={panel} className="jga" data-open="" role="status" tabIndex={-1} aria-label="Claude is reading">
        {head}
        <div className="jga-read" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <p className="jga-why">Reading the thread, the money and the papers.</p>
      </div>
    );
  if (s.at === "fail")
    return (
      <div ref={panel} className="jga" data-open="" role="alert" tabIndex={-1}>
        {head}
        <p className="jga-why">{s.why}</p>
        <div className="jga-act">
          <button type="button" onClick={ask}>
            Try again
          </button>
        </div>
      </div>
    );

  const { a } = s;
  const saw = (
    <ul className="jga-saw" aria-label="What Claude read">
      {a.saw.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  );
  if (s.at === "saved")
    return (
      <div ref={panel} className="jga" data-open="" role="status">
        {head}
        <p className="jga-done" tabIndex={-1}>In Gmail drafts, in their thread. Nothing was sent.</p>
        <p className="jga-fine">Logged on the lead as drafted by Claude.</p>
        <div className="jga-act">
          <a href={DRAFTS} target="_blank" rel="noreferrer">
            Open drafts
          </a>
          <button type="button" onClick={ask}>
            Ask again
          </button>
        </div>
      </div>
    );

  const draft = a.move === "reply" && a.draft && to;
  const main =
    a.move === "wait" && a.until ? (
      <button type="button" data-main="" onClick={() => (onWait(a.until!), close())}>
        Back on {dayLabel(`${a.until}T12:00:00`)}
      </button>
    ) : (a.move === "quote" || a.move === "invoice") && onPaper ? (
      <button type="button" data-main="" onClick={() => (onPaper(a.move as "quote" | "invoice"), close())}>
        Send {a.move === "quote" ? "a quote" : "an invoice"}
      </button>
    ) : draft ? (
      <button type="button" data-main="" aria-disabled={s.saving} onClick={save}>
        {s.saving ? "Saving" : "Save to Gmail drafts"}
      </button>
    ) : null;
  const marked = draft && /\[\[.*?\]\]/.test(s.text);
  return (
    <div ref={panel} className="jga" data-open="" aria-live="polite">
      {head}
      <h3 tabIndex={-1}>{a.step}</h3>
      {a.why ? <p className="jga-why">{a.why}</p> : null}
      {saw}
      {draft ? (
        <>
          <label className="jga-sub">
            Subject
            <input value={s.subject} onChange={(e) => setS({ ...s, subject: e.target.value })} />
          </label>
          <textarea aria-label="Draft reply" value={s.text} onChange={(e) => setS({ ...s, text: e.target.value })} />
        </>
      ) : null}
      <div className="jga-act">
        {main}
        <button type="button" aria-disabled={s.saving} onClick={() => !s.saving && ask()}>
          Ask again
        </button>
      </div>
      {s.err ? (
        <p className="jga-err" role="alert">
          {s.err}
        </p>
      ) : null}
      {draft ? (
        <p className="jga-fine">
          {marked ? "Check anything in [[brackets]]: the records don't hold it. " : ""}Nothing sends from here. It goes to hello@ drafts, in their thread, for you to send.
        </p>
      ) : null}
    </div>
  );
}

// hello@ is the second account in his browser, as in `components/leads/shared.tsx`.
const DRAFTS = "https://mail.google.com/mail/u/1/#drafts";
const FOCUS = "outline:2px solid var(--color-accent);outline-offset:2px";
export const ASK_CSS = `
.jga-row{margin-top:12px}
.jga-ask,.jga-act :is(button,a){text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:0 18px;border:0;border-radius:12px;background:var(--veil,rgb(127 127 127/.12));color:var(--color-text-primary);font:500 15px/1.2 var(--font-family-body);cursor:pointer}
.jga-star{width:14px;height:14px;flex:none}
.jga{margin-top:14px;padding:14px;border-radius:14px;background:light-dark(rgb(255 255 255/.55),rgb(0 0 0/.22));color:var(--color-text-primary);font:400 14px/1.45 var(--font-family-body)}
.jga :is(p,ul){margin:0;padding:0;list-style:none}
.jga-h{display:flex;align-items:center;gap:8px;color:var(--soft,var(--color-text-secondary));font-size:13px}
.jga-h .jga-star{width:13px;height:13px;color:var(--acc,var(--color-accent))}
.jga-h button{position:relative;margin:-4px -8px -4px auto;padding:4px 8px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;cursor:pointer}
.jga-h button::after{content:"";position:absolute;inset:-10px 0}
.jga h3{margin:8px 0 2px;font:500 18px/1.3 var(--font-family-body);letter-spacing:-.01em;text-wrap:pretty}
.jga-why,.jga-fine{color:var(--soft,var(--color-text-secondary))}.jga-fine{margin-top:10px!important;font-size:13px}
.jga-done{margin-top:8px!important;font-weight:500}.jga-err{margin-top:10px!important;font-size:13px}.jga :is(h3,.jga-done):focus{outline:none}
.jga-saw{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px!important}
.jga-saw li{padding:4px 9px;border-radius:8px;background:var(--veil,rgb(127 127 127/.12));color:var(--soft,var(--color-text-secondary));font-size:13px}
.jga-read{display:flex;gap:6px;margin-top:12px}.jga-read+p{margin-top:8px!important}
.jga-read i{position:relative;flex:1;height:6px;border-radius:3px;background:var(--veil,rgb(127 127 127/.12));overflow:hidden}
.jga-read i::after{content:"";position:absolute;inset:0;background:var(--acc,var(--color-accent));transform:scaleX(0);transform-origin:0;animation:jga-fill 1.1s cubic-bezier(.22,1,.36,1) forwards}
.jga-read i:nth-child(2)::after{animation-delay:.35s}
/* The last bar keeps moving while the answer takes longer than the first two: never a bar that looks stuck. */
.jga-read i:nth-child(3)::after{animation:jga-fill 1.1s cubic-bezier(.22,1,.36,1) .7s forwards,jga-breathe 1.6s ease-in-out 1.8s infinite alternate}
.jga-sub{display:flex;align-items:center;gap:10px;margin-top:12px;color:var(--soft,var(--color-text-secondary));font-size:13px}
.jga-sub input{flex:1;min-width:0;height:44px;padding:0 11px;border:0;border-radius:10px;background:var(--veil,rgb(127 127 127/.12));color:var(--color-text-primary);font:400 16px/1.3 var(--font-family-body)}
.jga textarea{display:block;width:100%;min-height:184px;margin-top:8px;padding:12px;border:0;border-radius:12px;background:var(--veil,rgb(127 127 127/.12));color:var(--color-text-primary);font:400 16px/1.5 var(--font-family-body);resize:vertical;field-sizing:content}
.jga-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.jga-act [data-main]{flex:1 1 170px;background:var(--color-text-primary);color:light-dark(#fff,#111)}.jga-act [aria-disabled=true]{cursor:default;opacity:.75}
/* One filled button in the step: while an answer is open, the step's own goes quiet. */
.jgo-step:has(.jga[data-open]) .jgo-act [data-main]{background:var(--veil);color:var(--color-text-primary)}
.jga :is(button,a,input,textarea):focus-visible,.jga-ask:focus-visible{${FOCUS}}
@keyframes jga-fill{to{transform:scaleX(1)}}
@keyframes jga-breathe{from{opacity:1}to{opacity:.35}}
@media (prefers-reduced-motion:no-preference){.jga[data-open]{animation:jga-in .32s cubic-bezier(.22,1,.36,1) both}}
@keyframes jga-in{from{opacity:0;transform:translateY(6px)}}
@media (prefers-reduced-motion:reduce){.jga-read i:nth-child(n)::after{animation:none;transform:none;opacity:.5}}
@container(max-width:760px){.jga{padding:12px;margin-inline:-4px}.jga-act button{padding:0 13px}}
`;
