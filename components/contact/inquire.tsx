"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ReferencePicks } from "@/components/reference-picks";
import { DsEye, DsMeta } from "@/components/site/ds-head";
import { dsOn, useDs } from "@/lib/flags/ds";
import { PageFoot } from "@/components/site/foot";
import { CallDialog } from "@/components/booking/book";
import { Duo } from "@/components/site/duo";
import { Icon } from "@/components/site/icon";
import {
  Failed,
  Field,
  FoundMe,
  Hidden,
  NEED_MSG,
  checkYou,
  emailBlur,
  first,
  SendButton,
  useEnquiry,
} from "@/components/enquiry/flow";
import { Budget } from "@/components/enquiry/budget";
import { useDraft } from "@/components/enquiry/draft";
import { usePlanForm } from "@/lib/flags/planform";
import { budgetOf, budgetSaid, takeAnswers, type Answers } from "@/lib/booking/call-questions";
import { STILL, WallShell, type Drift } from "@/components/booking/photo-wall";
import { CALL_CARD, COMMISSION_WALL, DOORS } from "@/lib/photos";

/* Its own chunk: nothing of the planner loads while its flag is off. */
const PlanForm = dynamic(() => import("@/components/contact/plan-form").then((m) => m.PlanForm));

/* JG V3 Inquire (/inquire and /inquire/form). Both forms post
   through the site's enquiry action (`lib/leads/enquiry-action.ts`) with its
   honeypot and visit context; `?sim=sent` (dev only) shows Sent without
   sending, as `?sim` does on the deposit. */

/* ds, S2: a service page's Inquire names its session (`?from=Portraits`), so the note arrives labeled. */
function useFrom() {
  const ds = useDs();
  const [from, setFrom] = React.useState("");
  React.useEffect(() => {
    const f = new URLSearchParams(location.search).get("from") ?? "";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration, the page is static
    if (/^[A-Za-z &]{1,40}$/.test(f)) setFrom(f);
  }, []);
  return ds ? from : "";
}

function Note({ from = "" }: { from?: string }) {
  const { state, pending, sent, st, send, ts } = useEnquiry();
  const [about, setAbout] = React.useState(true); // the session chip can be turned off
  const [v, setV] = React.useState({ name: "", email: "", message: "" });
  const [err, setErr] = React.useState<Record<string, string>>({});
  useDraft("jg-note", { v, about }, (d) => (setV(d.v), setAbout(d.about)), sent);
  /* ds: the form keeps its height, so Sent can open above the screen or under the fixed header (the visitor was down at Send).
     It comes to just under the header, and focus goes to it without a scroll of its own. */
  const out = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const el = out.current;
    if (!sent || !el || !dsOn()) return;
    const top = el.getBoundingClientRect().top - (document.querySelector(".site-hdr")?.getBoundingClientRect().bottom ?? 0) - 24;
    if (top < 0) scrollBy(0, top);
    el.focus({ preventScroll: true });
  }, [sent]);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  const fld = (k: keyof typeof v, label: string, el: React.ReactNode) => (
    <div className={err[k] ? "fld bad" : "fld"}>
      <label className="lbl mute" htmlFor={`r-${k}`}>
        <span>
          {label}
          <span className="req" aria-hidden="true">
            {" "}
            *
          </span>
        </span>
        {err[k] && v[k] ? (
          <span className="fe" aria-hidden="true">
            {err[k]}
          </span>
        ) : null}
      </label>
      {err[k] && !v[k] && React.isValidElement<{ placeholder?: string }>(el) ? React.cloneElement(el, { placeholder: err[k] }) : el}
      {err[k] ? (
        <p className="sr-only" id={`r-${k}-err`} role="alert">
          {err[k]}
        </p>
      ) : null}
    </div>
  );
  return (
    <form
      className="reach-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        // ds: Sent takes the form's place at the form's height, so the page under it does not jump
        if (dsOn()) e.currentTarget.style.minHeight = `${e.currentTarget.offsetHeight}px`;
        const bad = checkYou(v.name, v.email);
        if (!v.message.trim()) bad.message = NEED_MSG;
        setErr(bad);
        const form = e.currentTarget;
        if (Object.keys(bad).length) return form.querySelector<HTMLElement>(`#r-${Object.keys(bad)[0]}`)?.focus();
        send(form);
      }}
    >
      <Hidden type={from && about ? "session" : "other"} detail={from && about ? from : undefined} />
      <div className="reach-fields" hidden={sent}>
        {from ? (
          <div className="chips lbl ds-from" role="group" aria-label="What it is about">
            <button type="button" aria-pressed={about} onClick={() => setAbout(true)}>
              {from}
            </button>
            <button type="button" aria-pressed={!about} onClick={() => setAbout(false)}>
              Other
            </button>
          </div>
        ) : null}
        <span className="lbl mute">Write to me</span>
        <h2>Start a project</h2>
        <p className="mute">A few lines is enough. Dates and a reference help.</p>
        <div className="reach-row">
          {fld(
            "name",
            "Name",
            <input
              id="r-name"
              name="name"
              autoComplete="name"
              aria-required
              placeholder="Your name"
              value={v.name}
              onChange={set("name")}
              aria-invalid={!!err.name || undefined}
              aria-describedby={err.name ? "r-name-err" : undefined}
            />,
          )}
          {fld(
            "email",
            "Email",
            <input
              id="r-email"
              name="email"
              type="email"
              autoComplete="email"
              aria-required
              placeholder="you@email.com"
              value={v.email}
              onChange={set("email")}
              aria-invalid={!!err.email || undefined}
              aria-describedby={err.email ? "r-email-err" : undefined}
            />,
          )}
        </div>
        {fld(
          "message",
          "Message",
          <textarea
            id="r-message"
            name="message"
            rows={4}
            aria-required
            placeholder="What are you planning, and when?"
            value={v.message}
            onChange={set("message")}
            aria-invalid={!!err.message || undefined}
            aria-describedby={err.message ? "r-message-err" : undefined}
          />,
        )}
        <ReferencePicks resync={state} v3 />
        <FoundMe />
        <Failed state={state} />
        <div className="reach-send">
          <SendButton st={st} pending={pending} ts={ts}>
            Send note
          </SendButton>
        </div>
      </div>
      <div className="reach-out" hidden={!sent} role="status" ref={out} tabIndex={-1}>
        <span className="f-ok lbl">
          <Icon name="check" />
          Sent
        </span>
        <b>Thanks, {first(v.name)}.</b>
        <p className="mute">A copy is in your inbox.</p>
      </div>
    </form>
  );
}

export function Contact() {
  const from = useFrom();
  const plan = usePlanForm();
  return (
    <div className="v3 contents">
      <section className="v3page" id="p-inquire">
        {plan ? (
          <PlanForm from={from} />
        ) : (
          <>
            <div className="pg-head">
              {from ? <DsEye path={`Contact · from ${from}`} /> : null}
              <h1 className="pg-t">Get in touch</h1>
              <DsMeta>
                <span>Write to me, or book a call</span>
              </DsMeta>
            </div>
            <div className="reach">
              <Note from={from} />
              <div className="reach-call">
                <Duo dark={CALL_CARD.d} light={CALL_CARD.l} alt="" sizes="(max-width: 800px) 100vw, 40vw" />
                <div className="rc-in">
                  <h2>Book a consultation</h2>
                  <p>15 minutes, phone or video. Pick a time on my calendar.</p>
                  <div>
                    <CallDialog />
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
        <div className="ab-steps in-steps">
          <h2 className="lbl mute">How a commission runs</h2>
          <ol>
            {STEPS.map(([t, d], i) => (
              <li key={t}>
                <span className="lbl mute">{`0${i + 1}`}</span>
                <b>{t}</b>
                <p>{d}</p>
              </li>
            ))}
          </ol>
        </div>
        <div className={plan ? "doors ch-doors solo" : "doors ch-doors"}>
          <Link className="door" href="/contact/form">
            <Duo dark={DOORS.commissions.d} light={DOORS.commissions.l} alt="" sizes={plan ? "100vw" : "(max-width: 800px) 100vw, 50vw"} />
            <span className="lbl mute">For art directors and artists</span>
            <h3>Commissions</h3>
            <p>Campaigns, editorial, cover art, and press kits. Three short steps.</p>
            <div>
              <span className="btn fill">Start an inquiry</span>
            </div>
          </Link>
          {/* the planner opens on the sessions already */}
          {plan ? null : (
            <Link className="door" href="/book">
              <Duo dark={DOORS.book.d} light={DOORS.book.l} alt="" sizes="(max-width: 800px) 100vw, 50vw" />
              <span className="lbl mute">For private clients</span>
              <h3>Book a session</h3>
              <p>Portraits, graduation, headshots, studio digitals, and weddings.</p>
              <div>
                <span className="btn fill">Pick a session</span>
              </div>
            </Link>
          )}
        </div>
        <div className="direct lbl">
          <span className="mute">Or write directly</span>
          <a href="mailto:hello@juliangigola.com">hello@juliangigola.com</a>
          <a href="https://instagram.com/juliangigola" rel="noopener">
            @juliangigola
          </a>
          <Link href="/brand-inquiry">Brand campaign inquiry</Link>
        </div>
        <PageFoot bare />
      </section>
    </div>
  );
}

const STEPS = [
  ["Brief", "References, usage, deliverables, and dates. A deck is welcome but not required."],
  ["Treatment", "A lighting and location approach, a shot list, and a quote covering crew and licensing."],
  ["Shoot", "Studio or location, Bay Area or traveling. Art direction on request."],
  ["Delivery", "Selects for approval, then final retouched files in the crops and color spaces you need."],
] as const;

/* ── /contact/form: the commission stepper (Project, Scope, You, Sent) ── */
const KINDS = ["Brand campaign", "Editorial", "Cover art", "Artist press kit", "Music video", "Event coverage", "Something else"];
const WHEN = ["This month", "Next month", "Later this year", "Flexible"];
/* The inbox's shoot types (lib/leads/enquiry.ts SHOOT_TYPES). */
const TYPE: Record<string, string> = {
  "Brand campaign": "campaign",
  Editorial: "editorial",
  "Cover art": "coverart",
  "Artist press kit": "presskit",
  "Music video": "video",
  "Event coverage": "event",
};

/** The call's questions, answered with a budget under the minimum, as this form words them ("Write to me instead"). */
const fromCall = ({ kind, budget, when }: Answers) => ({
  kinds: [kind === "Event" ? "Event coverage" : KINDS.includes(kind) ? kind : "Something else"],
  pick: { when: when === "No date yet" ? "Flexible" : when === "Later" ? "Later this year" : when, budget },
  msg: kind === "Wedding" ? "A wedding." : "",
});

export function CommissionForm() {
  const router = useRouter();
  const { state, pending, sent, st, send, ts } = useEnquiry();
  const [k, setK] = React.useState(1);
  const [kinds, setKinds] = React.useState<string[]>([]);
  const [pick, setPick] = React.useState({ when: "", budget: "" });
  const [v, setV] = React.useState({ place: "", name: "", email: "", org: "", msg: "" });
  const [err, setErr] = React.useState<Record<string, string>>({});
  const f = (key: keyof typeof v) => ({ k: key, value: v[key], err: err[key], onChange: (x: string) => setV({ ...v, [key]: x }) });
  const at = sent ? 4 : k;
  const drift = React.useRef<Drift>({ ...STILL }); // the wall goes on from where it was, step to step
  /** Set by Continue, Back, and a sent form, never by a draft coming back: then the new step's heading takes the focus, as on booking. */
  const moved = React.useRef(false);
  const page = React.useRef<HTMLDivElement>(null);
  const top = () => {
    moved.current = true;
    scrollTo(0, 0);
  };
  React.useEffect(() => {
    const h = moved.current || at === 4 ? page.current?.querySelector<HTMLElement>("h1") : null;
    moved.current = false;
    if (!h) return;
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
  }, [at]);
  // A project page's Inquire names the job (?type) and the set (?ref).
  const [seen, setSeen] = React.useState("");
  React.useEffect(() => {
    const q = new URLSearchParams(location.search);
    const kind = Object.keys(TYPE).find((x) => TYPE[x] === q.get("type"));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration, the page is static
    if (kind) setKinds([kind]);
    setSeen(q.get("ref")?.slice(0, 80) ?? "");
    const asked = takeAnswers();
    if (!asked) return;
    // before useDraft's own read: an older draft must not replace the answers just given
    try {
      sessionStorage.removeItem("jg-commission");
    } catch {}
    const a = fromCall(asked);
    setKinds(a.kinds);
    setPick(a.pick);
    setV((v) => ({ ...v, msg: a.msg }));
  }, []);
  React.useEffect(() => {
    if (sent) scrollTo(0, 0);
  }, [sent]);
  // after the ?type read, so a reload keeps what was picked since
  useDraft(
    "jg-commission",
    { k, kinds, pick, v },
    (d) => {
      setK(d.k);
      setKinds(d.kinds);
      // a draft from when the budget was a range comes back with none, as the dial shows it
      setPick({ ...d.pick, budget: budgetSaid(budgetOf(d.pick.budget)) });
      setV(d.v);
    },
    sent,
  );

  /** What this step has so far, on the button's right. */
  const picked =
    at === 1 && kinds.length ? `${kinds[0]}${kinds.length > 1 ? ` +${kinds.length - 1}` : ""}` : at === 2 ? pick.budget || pick.when : "";

  let head: string,
    sub: string,
    body: React.ReactNode,
    cta = "Continue";
  if (at === 1) {
    head = "Have something in mind?";
    sub = "Campaigns, editorial, cover art, and press kits. I’ll reply with an approach and a quote.";
    body = (
      <>
        <div className="fld" role="group" aria-label="Pick all that fit">
          <span className="lbl mute">Pick all that fit</span>
          <div className="wrapopts lbl">
            {KINDS.map((x) => {
              const on = kinds.includes(x);
              return (
                <button
                  key={x}
                  type="button"
                  className="opt"
                  aria-pressed={on}
                  onClick={() => setKinds(on ? kinds.filter((y) => y !== x) : [...kinds, x])}
                >
                  {x}
                </button>
              );
            })}
          </div>
        </div>
        <p className="lbl mute in-alt">
          Portrait or headshot? <Link href="/book">Book a session</Link>
        </p>
        {/* Every Inquire lands here now (critique); the call and the email stay one tap away. */}
        <p className="lbl mute in-alt">
          Rather talk first? <Link href="/book/consultation">Free 15 min call</Link> <span aria-hidden>·</span>{" "}
          <a href="mailto:hello@juliangigola.com">hello@juliangigola.com</a>
        </p>
      </>
    );
  } else if (at === 2) {
    head = "Scope";
    sub = "A rough answer is enough.";
    body = (
      <>
        <div className="fld" role="group" aria-label="When">
          <span className="lbl mute">When</span>
          <div className="wrapopts lbl">
            {WHEN.map((o) => (
              <button key={o} type="button" className="opt" aria-pressed={pick.when === o} onClick={() => setPick({ ...pick, when: o })}>
                {o}
              </button>
            ))}
          </div>
        </div>
        <Budget value={budgetOf(pick.budget)} onSet={(b) => setPick((p) => ({ ...p, budget: budgetSaid(b) }))} />
        <Field label="Where" {...f("place")} />
      </>
    );
  } else if (at === 3) {
    head = "About you";
    /* The master adds "usually the same day"; no reply promise on the site. */
    sub = "I reply to this email.";
    body = (
      <>
        <Field label="Name" ac="name" req {...f("name")} />
        <Field label="Email" type="email" ac="email" req {...f("email")} onBlur={emailBlur(v.email, setErr)} />
        <Field label="Company or artist" ac="organization" {...f("org")} />
        <ReferencePicks resync={state} v3 />
        <Field label="What you have in mind" area req {...f("msg")} />
        <FoundMe />
        <Failed state={state} />
      </>
    );
    cta = "Send inquiry";
  } else {
    head = "Sent.";
    sub = `Thanks${v.name.trim() ? `, ${first(v.name)}` : ""}. I’ll reply with an approach and a quote.`;
    body = (
      <div className="done-lines">
        {[
          `${kinds.length ? kinds.join(" and ") : "Your project"}${pick.when ? `, ${pick.when.toLowerCase()}` : ""}${pick.budget ? `, ${pick.budget}` : ""}.`,
          `A copy is in your inbox at ${v.email}.`,
          "If it is urgent, say so in a reply and I will call.",
        ].map((l) => (
          <p key={l}>{l}</p>
        ))}
      </div>
    );
    cta = "See the work";
  }

  const detail = [kinds.join(", "), pick.when, pick.budget, v.place.trim(), v.org.trim(), seen && `Seen: ${seen}`]
    .filter(Boolean)
    .join(" · ");
  const message = v.msg.trim();
  const next = (form: HTMLFormElement) => {
    if (at === 4) return router.push("/portfolio");
    if (at < 3) {
      setK(at + 1);
      return top();
    }
    const bad = checkYou(v.name, v.email);
    if (!v.msg.trim()) bad.msg = NEED_MSG;
    setErr(bad);
    if (Object.keys(bad).length) return form.querySelector<HTMLElement>(`#f-${Object.keys(bad)[0]}`)?.focus();
    send(form);
  };

  return (
    <div className="v3 contents" ref={page}>
      <section className="v3page" id="p-flow">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            next(e.currentTarget);
          }}
        >
          <Hidden type={TYPE[kinds[0]] ?? "other"} detail={detail} />
          <input type="hidden" name="message" value={message} />
          <WallShell
            h1
            steps={["Project", "Scope", "You", "Sent"]}
            at={at}
            ok={at === 4 ? "Sent" : undefined}
            head={head}
            sub={sub}
            body={body}
            back={
              at > 1 && at < 4
                ? () => {
                    setK(at - 1);
                    top();
                  }
                : undefined
            }
            bar={
              <SendButton st={at === 4 ? 0 : st} pending={pending} ts={ts} className="btn fill cw-go">
                {picked ? (
                  <>
                    <span>{cta}</span>{" "}
                    <span className="cw-pick" aria-hidden="true">
                      {picked}
                    </span>
                  </>
                ) : (
                  cta
                )}
              </SendButton>
            }
            sum={[]}
            photos={COMMISSION_WALL}
            drift={drift}
            name="Commissions"
          />
        </form>
      </section>
      <PageFoot bare />
    </div>
  );
}
