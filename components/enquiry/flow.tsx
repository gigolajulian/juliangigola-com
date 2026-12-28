import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { INITIAL, submitOrKeep } from "@/components/enquiry/submit";
import { TurnstilePanel, useTurnstile } from "@/components/turnstile";
import { TURNSTILE_FIELD } from "@/lib/turnstile";
import { trailContext } from "@/components/analytics/visit-trail";
import type { ContactState } from "@/lib/leads/enquiry";
import type { Session } from "@/lib/booking/catalog";
import { emailProblem, pad } from "@/lib/utils";
import { useDs } from "@/lib/flags/ds";
import { track } from "@/lib/analytics/track";

/* JG V3 stepper ("one stepper" for booking and inquiry): the
   step rail, the head, the body, the action bar, and the sticky photo with
   a live summary. Each flow owns its state and fills these slots. */

import { Icon } from "@/components/site/icon";

/** What a flow fills in; the page adds the photo, the name and anything of its own. */
export type ShellParts = {
  steps: string[];
  at: number;
  ok?: string;
  head: React.ReactNode;
  sub?: React.ReactNode;
  body: React.ReactNode;
  bar?: React.ReactNode;
  sum: [string, React.ReactNode][];
  /** The step's Back, where the shell draws it itself (`WallShell`, components/booking/photo-wall.tsx). */
  back?: () => void;
};
export type Shell = (p: ShellParts) => React.ReactNode;

export function FlowShell({
  steps,
  at,
  ok,
  head,
  tag,
  sub,
  body,
  bar,
  photo,
  fades,
  name,
  sum,
  over,
  includes,
  foot,
  h1,
  lead,
}: {
  /** Step names; `at` is 1-based. An empty list draws no rail. */
  steps: string[];
  at: number;
  /** The last step's word over the head ("Booked", "Sent"). */
  ok?: string;
  head: React.ReactNode;
  /** A mono label under the head (the call's "Consultation · 15 min"). */
  tag?: React.ReactNode;
  sub?: React.ReactNode;
  body: React.ReactNode;
  bar?: React.ReactNode;
  photo: Session["photo"];
  /** Photos that fade over it, one at a time (the call's questions). */
  fades?: { src: string; on: boolean }[];
  name: string;
  sum: [string, React.ReactNode][];
  /** The caption over the photo, the photo running to the foot of the screen (Julian, every booking). */
  over?: boolean;
  /** What the session gets, listed on the photo in place of `sum`. */
  includes?: string[];
  /** Under the photo, beside the calendar (the studio line and the ways out). */
  foot?: React.ReactNode;
  /** The page's own heading (the booking page has no other). */
  h1?: boolean;
  /** A step done before this flow, first in the rail and a link back to it (/book's package cards). The rail only: `at` and `steps` stay the flow's own. */
  lead?: { name: string; href: string };
}) {
  const last = at === steps.length && steps.length > 0;
  /* A shorter step keeps the scroll of a taller one, which left the rail
     under the header on /book's You step at 1440x900. Bring it back. Each
     step may mount its own shell, so this keys on the step, never step 1:
     a fresh page (the homepage's Contact screen too) must not scroll. */
  const rail = React.useRef<HTMLOListElement>(null);
  React.useLayoutEffect(() => {
    if (at > 1 && rail.current && rail.current.getBoundingClientRect().top < 64) rail.current.scrollIntoView({ block: "start" });
  }, [at]);
  return (
    <div className="flow">
      <div className="f-main">
        {steps.length ? (
          <div className="rail-box">
            {/* the box the step row measures itself against (v3.css @container rail) */}
            <ol ref={rail} className="rail lbl" aria-label="Steps">
              {lead ? (
                <li className="done">
                  {/* full prefetch: /book renders on request (it reads ?session=), so the default prefetch carries no page and the step back waited ~1.4s */}
                  <Link href={lead.href} prefetch data-back data-step aria-label={`Step 1, ${lead.name}`}>
                    {/* one space each side of the name: with the name hidden on phones the two collapse into one */}
                    {pad(1)}{" "}
                    <span className="nm" aria-hidden="true">
                      {lead.name}
                    </span>{" "}
                    <span className="sr-only">{lead.name}</span> <Icon name="check" />
                  </Link>
                </li>
              ) : null}
              {steps.map((n, i) => {
                const done = i + 1 !== at && (i + 1 < at || last);
                return (
                  <li key={n} className={i + 1 === at ? "cur" : done ? "done" : undefined} aria-current={i + 1 === at ? "step" : undefined}>
                    {pad(i + (lead ? 2 : 1))} {/* a phone hides the names off the current step: the reader keeps them */}
                    <span className="nm" aria-hidden="true">
                      {n}
                    </span>
                    <span className="sr-only">{n}</span>
                    {done ? (
                      <>
                        {" "}
                        <Icon name="check" />
                      </>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </div>
        ) : null}
        <div className="f-head">
          {ok ? (
            <span className="f-ok lbl">
              <Icon name="check" />
              {ok}
            </span>
          ) : null}
          {/* keyed by step so a new heading mounts and rises (v3.css, motion plan 03) */}
          {React.createElement(
            h1 ? "h1" : "h2",
            null,
            <span key={at} className="rh">
              {head}
            </span>,
          )}
          {tag ? <span className="f-tag lbl">{tag}</span> : null}
          {sub ? <p>{sub}</p> : null}
        </div>
        <div className="f-body">{body}</div>
        {bar ? <div className="f-bar">{bar}</div> : null}
      </div>
      <figure className={over ? "f-photo over" : "f-photo"}>
        <div className="in">
          <div className="fr">
            <div className="ph">
              <Image
                className="v3d"
                src={photo.d}
                alt={photo.alt ?? `${name} sample frame`}
                fill
                sizes="(max-width: 800px) 100vw, 44vw"
                loading="eager"
                fetchPriority="high"
                decoding="sync"
                style={photo.at?.d ? ({ "--at": photo.at.d } as React.CSSProperties) : undefined}
              />
              <Image
                className="v3l"
                src={photo.l}
                alt={photo.alt ?? `${name} sample frame`}
                fill
                sizes="(max-width: 800px) 100vw, 44vw"
                loading="eager"
                decoding="sync"
                style={photo.at?.l ? ({ "--at": photo.at.l } as React.CSSProperties) : undefined}
              />
              {photo.desk ? <Image className="v3k" src={photo.desk} alt={photo.alt ?? `${name} sample frame`} fill sizes="44vw" /> : null}
              {photo.m ? (
                <Image
                  className="v3m"
                  src={photo.m}
                  alt={photo.alt ?? `${name} sample frame`}
                  fill
                  sizes="100vw"
                  loading="eager"
                  decoding="sync"
                />
              ) : null}
              {fades?.map((f) => (
                <Image
                  key={f.src}
                  className="cq-ph"
                  data-on={f.on || undefined}
                  src={f.src}
                  alt=""
                  fill
                  sizes="(max-width: 800px) 100vw, 44vw"
                  onLoad={(e) => e.currentTarget.setAttribute("data-in", "")}
                />
              ))}
            </div>
            <div className="cap">
              <b>{name}</b>
              <dl className={includes ? "lbl get" : "lbl"}>
                {(includes ? includes.map((x): [string, React.ReactNode] => [x, null]) : sum).map(([a, b]) => (
                  <div key={a}>
                    <dt>{a}</dt>
                    <dd>{b}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
          {foot ? <div className="f-foot">{foot}</div> : null}
        </div>
      </figure>
    </div>
  );
}

/** A labelled field; an error turns its rule red and adds a line under it. */
export function Field({
  k,
  label,
  hint,
  type = "text",
  value,
  onChange,
  err,
  ac = "off",
  area,
  req,
  onBlur,
  ph,
}: {
  k: string;
  label: string;
  hint?: string;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  err?: string;
  ac?: string;
  area?: boolean;
  /** Required: an asterisk after the label. */
  req?: boolean;
  onBlur?: () => void;
  ph?: string;
}) {
  const id = `f-${k}`;
  return (
    <div className={err ? "fld bad" : "fld"}>
      <label className="lbl mute" htmlFor={id}>
        <span>
          {label}
          {req ? (
            <span className="req" aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </span>
        <span>{hint}</span>
      </label>
      {area ? (
        <textarea
          id={id}
          name={k}
          rows={3}
          placeholder={ph}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          aria-invalid={!!err || undefined}
          aria-describedby={err ? `${id}-err` : undefined}
          aria-required={req || undefined}
        />
      ) : (
        <input
          id={id}
          name={k}
          type={type}
          autoComplete={ac}
          placeholder={ph}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          aria-invalid={!!err || undefined}
          aria-describedby={err ? `${id}-err` : undefined}
          aria-required={req || undefined}
        />
      )}
      {/* The error rule and a text line under the field (DESIGN.additions E1). */}
      {err ? (
        <p className="fe" id={`${id}-err`} role="alert">
          {err}
        </p>
      ) : null}
    </div>
  );
}

/** Name and a real email (master `check()`): field → the one sentence that fixes it. */
export const checkYou = (name: string, email: string) => {
  const err: Record<string, string> = {};
  if (!name.trim()) err.name = "Add your name";
  const bad = emailProblem(email);
  if (bad) err.email = bad;
  return err;
};

/** The email field on leaving it: a typed address that does not look right says so now, not at Send; a fixed one clears. Empty waits for Send. */
export const emailBlur = (email: string, setErr: React.Dispatch<React.SetStateAction<Record<string, string>>>) => () =>
  setErr((e) => {
    const rest = { ...e };
    delete rest.email;
    const bad = email.trim() && emailProblem(email);
    return bad ? { ...rest, email: bad } : rest;
  });

/* ── the enquiry, shared by the note, the commission stepper and weddings ── */
const simSent = () => process.env.NODE_ENV !== "production" && new URLSearchParams(location.search).get("sim") === "sent";
export const first = (name: string) => name.trim().split(" ")[0] ?? "";
export const NEED_MSG = "Tell me what you have in mind";

/** What the server could not take, with the mail-app way round it. */
export function Failed({ state }: { state: ContactState }) {
  if (state.status !== "error" && state.status !== "unconfigured") return null;
  return (
    <p className="err" role="alert">
      {state.message}
      {state.mailto ? (
        <>
          {" "}
          <a href={state.mailto}>Open in your mail app</a>
        </>
      ) : null}
    </p>
  );
}

const FILL = 1500; // the fill's one sweep (ds.css `ds-fill`)
const SENT_HOLD = 900; // how long the green Sent stays before the Sent screen

/** The form's send button. With the flag off it is the plain button; ds adds the fill and the three stacked labels. */
export function SendButton({
  st,
  pending,
  className = "btn fill",
  ts,
  children,
}: {
  st: 0 | 1 | 2;
  pending: boolean;
  className?: string;
  /** useEnquiry's Turnstile: its panel opens out of this button. */
  ts?: ReturnType<typeof useTurnstile>;
  children: React.ReactNode;
}) {
  const ds = useDs();
  const panel = ts ? <TurnstilePanel ts={ts} /> : null;
  if (!ds)
    return (
      <>
        <button type="submit" className={className} disabled={pending || !!ts?.phase}>
          {children}
        </button>
        {panel}
      </>
    );
  return (
    <>
      <button type="submit" className={`${className} ds-sb`} data-st={st} disabled={pending || st > 0 || !!ts?.phase}>
        <i aria-hidden />
        <span className="ds-sb-lb">
          <span className="ds-sb-ll">
            {[
              children,
              "Sending",
              <React.Fragment key="s">
                <Icon name="check" />
                Sent
              </React.Fragment>,
            ].map((l, k) => (
              <span key={k} aria-hidden={st !== k}>
                {l}
              </span>
            ))}
          </span>
        </span>
      </button>
      {panel}
    </>
  );
}

/** The enquiry: the trail goes in `context`, then the form posts to the server action. */
export function useEnquiry() {
  const [state, act, pending] = React.useActionState(submitOrKeep, INITIAL);
  const [sim, setSim] = React.useState(false);
  /* ds: the send button fills while the note is on its way (at least FILL ms), turns green on the server's yes,
     and only then does the form give way to its Sent screen. `st`: 0 at rest, 1 sending, 2 sent. */
  const ds = useDs();
  const t0 = React.useRef(0);
  const [filled, setFilled] = React.useState(false);
  const [held, setHeld] = React.useState(false);
  const real = sim || state.status === "sent";
  React.useEffect(() => {
    if (!real || !ds) return;
    const rest = Math.max(0, FILL - (performance.now() - t0.current));
    const a = setTimeout(() => setFilled(true), rest),
      b = setTimeout(() => setHeld(true), rest + SENT_HOLD);
    return () => (clearTimeout(a), clearTimeout(b));
  }, [real, ds]);
  /* The contact funnel of /admin's Traffic tab: the first input in an enquiry form, then the note sent. */
  React.useEffect(() => {
    const typed = (e: Event) => {
      if ((e.target as Element | null)?.closest("form")?.elements.namedItem("context")) track("contact");
    };
    document.addEventListener("input", typed, true);
    return () => document.removeEventListener("input", typed, true);
  }, []);
  React.useEffect(() => {
    if (state.status === "sent") track("sent");
  }, [state.status]);
  const ts = useTurnstile();
  // the button reads Sending while Turnstile checks, so the check adds no wait of its own
  const [checking, setChecking] = React.useState(false);
  // A second press while the check runs (or the post is in flight) is ignored: one press, one enquiry (QA #1756).
  const busy = React.useRef(false);
  const send = async (form: HTMLFormElement) => {
    if (busy.current || pending) return;
    busy.current = true;
    t0.current = performance.now();
    setChecking(true);
    // Turnstile: unseen unless Cloudflare wants a tap, then the button opens into its panel.
    const c = await ts.token(form.querySelector<HTMLElement>("[type=submit]")).finally(() => (busy.current = false));
    setChecking(false);
    if (c.cancel) return;
    if (simSent()) return setSim(true);
    const ctx = form.elements.namedItem("context");
    if (ctx instanceof HTMLInputElement) ctx.value = trailContext();
    const data = new FormData(form);
    if (c.token) data.set(TURNSTILE_FIELD, c.token);
    ts.reset();
    React.startTransition(() => act(data));
  };
  const st: 0 | 1 | 2 = real ? (filled ? 2 : 1) : pending || checking ? 1 : 0;
  return { state, pending: pending || checking, sent: ds ? held : real, st, send, ts };
}

export const Hidden = ({ type, detail }: { type: string; detail?: string }) => (
  <>
    {/* The honeypot: `lib/leads/enquiry-action.ts` drops a post that fills `company`. */}
    <input type="text" name="company" tabIndex={-1} autoComplete="off" aria-hidden="true" hidden />
    <input type="hidden" name="context" />
    <input type="hidden" name="type" value={type} />
    {detail ? <input type="hidden" name="detail" value={detail} /> : null}
  </>
);

/* How a visitor found me (Julian, 2026-12-06): leads kept landing as "Other". Posted as `source`, empty when skipped. */
export const SOURCES = ["Instagram", "Google", "ChatGPT / AI", "A friend or referral", "Other"];
/* What a chip shows when it differs from the value sent (lib/leads/source.ts FORM_SOURCES matches the value). */
const SOURCE_LABEL: Record<string, string> = { "A friend or referral": "Referral" };
export function FoundMe() {
  const [v, setV] = React.useState("");
  return (
    <div className="fld found" role="group" aria-labelledby="found-me">
      <span id="found-me" className="lbl mute">
        How did you find me?
      </span>
      <input type="hidden" name="source" value={v} />
      <div className="chips lbl">
        {SOURCES.map((s, i) => (
          <React.Fragment key={s}>
            {i === 3 ? <span className="brk" aria-hidden="true" /> : null}
            <button type="button" aria-pressed={v === s} onClick={() => setV(v === s ? "" : s)}>
              {SOURCE_LABEL[s] ?? s}
            </button>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}
