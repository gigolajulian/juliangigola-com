"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useDraft } from "@/components/enquiry/draft";
import { Failed, Field, FoundMe, Hidden, NEED_MSG, SendButton, checkYou, emailBlur, first, useEnquiry } from "@/components/enquiry/flow";
import { useReferences, type Upload } from "@/components/reference-picks";
import { Icon } from "@/components/site/icon";
import { glideTo, scrollTop } from "@/components/site/smooth-scroll";
import { track } from "@/lib/analytics/track";
import { SESSION_TYPES, formatPrice } from "@/lib/booking/catalog";
import { handYou } from "@/lib/booking/handoff";
import { MAX_REFS } from "@/lib/leads/enquiry";
import { LOOKS, WALL, shotFor, type Look } from "@/lib/leads/plan-frames";
import { ASKS, LINK_MAX, asksFor, optionsFor, said, type Answers, type Ask } from "@/lib/leads/shoot-brief";

/* "Plan your shoot" (?planform=1, lib/flags/planform.ts): /contact's form with the photo wall in it. Name, email and
   message come first and Send stays pinned, so a short note is as quick as before. A tap on a photo or an answer starts
   the brief; an answered question folds to a row and the next one opens. One send, through the same enquiry action:
   the answers go as `brief` (lib/leads/shoot-brief.ts), the photos as `picks` and `refs`. */

const QUESTION: Record<Ask, [title: string, sub: string]> = {
  session: ["What is it for?", "Prices are where each session starts."],
  place: ["Where do you see it?", "My studio is in San\u00a0Jose, and I travel across the Bay Area."],
  wear: ["What would you wear?", "A direction is enough. The exact clothes can wait."],
  looks: ["How many looks?", "A look is one outfit."],
  when: ["When?", "Rough is enough. This doesn’t hold a date."],
};
const question = (k: Ask, session?: string): [string, string] =>
  session !== "Weddings" || (k !== "place" && k !== "when")
    ? QUESTION[k]
    : k === "place"
      ? ["Where is the wedding?", "I travel across the Bay Area."]
      : ["When is the wedding?", QUESTION.when[1]];

const typeOf = (name = "") => SESSION_TYPES.find((s) => s.name === name);
const price = (name = "") => {
  const from = typeOf(name)?.from ?? null;
  return from === null ? "By quote" : formatPrice(from);
};
/** Why a session is quoted, not booked: Portraits is two looks, and there is no price for more. */
const overLooks = (a: Answers) => a.looks === "Three or more" && (!a.session || a.session === "Portraits");
const canBook = (a: Answers) => a.session !== "Weddings";

/** The city stays on one line (DESIGN.md, the Whole City Rule). */
const whole = (x: string) => x.replace("San Jose", "San\u00a0Jose");

const EMPTY = { name: "", email: "", message: "", link: "" };
type State = { v: typeof EMPTY; a: Answers; skip: Ask[]; fork: "" | "book" | "ask" };

export function PlanForm({ from, call }: { from: string; call: React.ReactNode }) {
  const { state, pending, sent, st, send, ts } = useEnquiry();
  const refs = useReferences(state);
  const { uploads, picks, room } = refs;
  const seed = ASKS.session.options.find((s) => s === from);
  const [s, setS] = React.useState<State>({ v: EMPTY, a: {}, skip: [], fork: "" });
  const [row, setRow] = React.useState<Ask | "">("");
  const [look, setLook] = React.useState<Look | "">("");
  const [all, setAll] = React.useState(false);
  const [err, setErr] = React.useState<Record<string, string>>({});
  const { v, skip } = s;
  // a service page's Inquire names its session: answered already, until they change it
  const a: Answers = React.useMemo(() => (seed && s.a.session === undefined ? { ...s.a, session: seed } : s.a), [s.a, seed]);
  useDraft("jg-plan", s, setS, sent);
  // the picks come back after a reload; an uploaded file can't, so the form says so
  const [lost, setLost] = React.useState(false);
  useDraft(
    "jg-plan-picks",
    { picks, files: uploads.length },
    (d) => {
      refs.setPicks(WALL.map((f) => f.src).filter((x) => d.picks.includes(x)));
      setLost(d.files > 0);
    },
    sent,
  );

  const asks = asksFor(a.session);
  const cur = row || asks.find((k) => !a[k] && !skip.includes(k)) || "";
  const answered = asks.filter((k) => a[k]).length;
  const photos = uploads.length + picks.length;
  // a session named by the page they came from is not an answer of theirs: the message is still asked for
  const planned = Object.keys(s.a).length > 0 || !!v.link.trim();
  const started = planned || photos > 0;
  const next = cur ? "ask" : s.fork && (s.fork === "ask" || canBook(a)) ? s.fork : canBook(a) && !overLooks(a) ? "book" : "ask";
  const book = planned && next === "book";

  React.useEffect(() => {
    if (started) track("plan");
  }, [started]);
  React.useEffect(() => {
    if (!sent) return;
    if (started) track("plansent");
    if (book) handYou(v.name.trim(), v.email.trim());
    scrollTop();
    out.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as Sent opens
  }, [sent]);

  const out = React.useRef<HTMLHeadingElement>(null);
  const head = React.useRef<HTMLHeadingElement>(null);
  const rows = React.useRef<HTMLDivElement>(null);
  /* The question that just opened: focus goes to its title, which comes to just under the header. With none left to open, to the last row. */
  const [moved, setMoved] = React.useState(0);
  React.useEffect(() => {
    const el = head.current ?? (rows.current?.lastElementChild as HTMLElement | null);
    if (!moved || !el) return;
    el.focus({ preventScroll: true });
    const top = document.querySelector(".site-hdr")?.getBoundingClientRect().bottom ?? 0;
    const title = el.getBoundingClientRect().top - Math.max(0, top) - 32;
    // never past the form's own end, or the brief beside it slides up under the header
    const end = (el.closest(".pf")?.getBoundingClientRect().bottom ?? innerHeight) - innerHeight;
    glideTo(Math.max(0, scrollY + Math.min(title, end)), () => {}, 0.5);
  }, [moved]);
  const open = (k: Ask | "") => {
    setRow(k);
    setMoved((n) => n + 1);
  };

  const answer = (k: Ask, o: string) => {
    setS((p) => {
      const n: Answers = { ...a, [k]: o };
      // another session asks other questions: what no longer fits goes
      if (k === "session")
        for (const x of Object.keys(ASKS) as Ask[]) if (!asksFor(o).includes(x) || (n[x] && !optionsFor(x, o).includes(n[x]))) delete n[x];
      return { ...p, a: n, skip: p.skip.filter((x) => x !== k), fork: k === "session" || k === "looks" ? "" : p.fork };
    });
    open("");
  };
  const pass = (k: Ask) => {
    if (!a[k]) setS((p) => ({ ...p, skip: [...new Set([...p.skip, k])] }));
    open("");
  };

  const remove = (i: number) => {
    refs.drop(i);
    requestAnimationFrame(() => {
      const left = document.querySelectorAll<HTMLElement>(".pf-ups button");
      (left[Math.min(i, left.length - 1)] ?? document.querySelector<HTMLElement>(".pf-up input"))?.focus();
    });
  };
  const set = (k: keyof typeof EMPTY) => (x: string) => {
    setS((p) => ({ ...p, v: { ...p.v, [k]: x } }));
    if (err[k] && !(k === "email" ? checkYou("x", x).email : !x.trim())) setErr((e) => ({ ...e, [k]: "" }));
  };
  const brief = JSON.stringify({ ...a, link: v.link.trim() });
  const wall = WALL.filter((f) => !look || f.look === look);
  const liked = WALL.filter((f) => picks.includes(f.src)).map((f) => f.look);
  const most = LOOKS.find((l) => liked.filter((x) => x === l).length > Math.max(1, picks.length / 2));

  const Brief = <TheBrief name={v.name} a={a} asks={asks} link={v.link} note={v.message} uploads={uploads} picks={picks} />;
  const sheet = React.useRef<HTMLDialogElement>(null);

  return (
    <>
      <div className="pf" hidden={sent}>
        <form
          className="pf-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const bad = checkYou(v.name, v.email);
            if (!planned && !v.message.trim()) bad.message = NEED_MSG;
            setErr(bad);
            if (Object.keys(bad).length) return form.querySelector<HTMLElement>(`#f-${Object.keys(bad)[0]}`)?.focus();
            void send(form);
          }}
        >
          <Hidden type={a.session || from ? "session" : "other"} detail={a.session || from || undefined} />
          {refs.inputs}
          {planned ? <input type="hidden" name="brief" value={brief} /> : null}
          <div className="pf-grp">
            <div className="pf-hd">
              <h2>Start a project</h2>
              <p>A few lines is enough.</p>
            </div>
            <div className="pf-two">
              <Field k="name" label="Name" ac="name" req ph="Your name" value={v.name} err={err.name} onChange={set("name")} />
              <Field
                k="email"
                label="Email"
                type="email"
                ac="email"
                req
                ph="you@email.com"
                value={v.email}
                err={err.email}
                onChange={set("email")}
                onBlur={emailBlur(v.email, setErr)}
              />
            </div>
            <Field
              k="message"
              label="Message"
              area
              req={!planned}
              ph="What are you planning, and when?"
              value={v.message}
              err={planned ? undefined : err.message}
              onChange={set("message")}
            />
            <FoundMe />
          </div>

          <div className="pf-grp">
            <div className="pf-hd">
              <h2>Tap what you like</h2>
              <p role="status">
                {photos
                  ? `${photos} of ${MAX_REFS} picked.${most ? ` Mostly ${most.toLowerCase()} so far.` : ""}`
                  : "These are my photos. Pick up to eight, or bring your own."}
              </p>
            </div>
            <div className="chips lbl pf-looks" role="group" aria-label="Look">
              {(["", ...LOOKS] as const).map((l) => (
                <button key={l} type="button" aria-pressed={look === l} onClick={() => setLook(l)}>
                  {l || "All"}
                </button>
              ))}
            </div>
            <div className={all ? "pf-wall all" : "pf-wall"}>
              {wall.map((f) => {
                const n = picks.indexOf(f.src);
                return (
                  <button
                    key={f.src}
                    type="button"
                    aria-pressed={n >= 0}
                    aria-label={`${f.look}, photo ${WALL.filter((x) => x.look === f.look).indexOf(f) + 1}`}
                    disabled={n < 0 && room <= 0}
                    onClick={() => refs.toggle(f.src)}
                    style={{ aspectRatio: `1 / ${f.r}` }}
                  >
                    <Image src={f.src} alt="" fill sizes="(max-width: 1023px) 50vw, 15vw" />
                    {n >= 0 ? <span className="num">{n + 1}</span> : null}
                  </button>
                );
              })}
            </div>
            <div className="pf-acts">
              <button type="button" className="btn" aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? "Show fewer" : "Show more"}
              </button>
              <label className={room <= 0 ? "btn pf-up full" : "btn pf-up"}>
                Upload references
                <input
                  type="file"
                  accept="image/*,.heic,.heif"
                  multiple
                  className="sr-only"
                  disabled={room <= 0}
                  onChange={(e) => {
                    void refs.add(e.currentTarget.files);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
            </div>
            {uploads.length ? (
              <ul className="pf-ups">
                {uploads.map((u, i) => (
                  <li key={u.url}>
                    <Up u={u} />
                    <button type="button" onClick={() => remove(i)} aria-label={`Remove ${u.file.name}`}>
                      <Icon name="close" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="pf-note">I use what you upload to plan your shoot. I don’t post it or share it.</p>
            {lost && !uploads.length ? (
              <p className="pf-note" role="status">
                The page reloaded. Add your uploads again.
              </p>
            ) : null}
            {started ? (
              // Enter after a pasted link is not Send
              <div className="pf-link" onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}>
                <Field
                  k="link"
                  label="Links to photos you like"
                  ph="A Cosmos board, a few links"
                  value={v.link}
                  onChange={(x) => set("link")(x.slice(0, LINK_MAX))}
                />
              </div>
            ) : null}

            <div className="pf-asks" ref={rows}>
              {asks.map((k) => {
                const [title, sub] = question(k, a.session);
                const shot = a[k] ? shotFor(k, a[k], a.session) : undefined;
                if (k === cur)
                  return (
                    <section key={k} className="pf-ask">
                      <div className="pf-hd">
                        <h2 ref={head} tabIndex={-1}>
                          {title}
                        </h2>
                        <p>{sub}</p>
                      </div>
                      <Tiles k={k} a={a} label={title} onPick={(o) => answer(k, o)} />
                      {started || seed ? (
                        <button type="button" className="btn" onClick={() => pass(k)}>
                          {a[k] ? "Keep it" : "Skip"}
                        </button>
                      ) : null}
                    </section>
                  );
                if (!a[k] && !skip.includes(k)) return null;
                return (
                  <button key={k} type="button" className={shot ? "pf-ans" : "pf-ans t"} onClick={() => open(k)}>
                    {shot ? (
                      <span className="im">
                        <Image src={shot} alt="" fill sizes="64px" />
                      </span>
                    ) : null}
                    <span>
                      <span className="lbl mute">{ASKS[k].label}</span>
                      <b className={a[k] ? undefined : "mute"}>{a[k] ? whole(said(k, a[k])) : "Open"}</b>
                    </span>
                    <span className="lbl">{a[k] ? "Change" : "Add"}</span>
                  </button>
                );
              })}
            </div>
            {planned && !cur ? (
              <div className="pf-next">
                <h2 ref={head} tabIndex={-1}>
                  What happens next?
                </h2>
                <div className={canBook(a) ? "pf-fork" : "pf-fork one"} role="group" aria-label="What happens next">
                  {canBook(a) ? (
                    <button type="button" className="kind" aria-pressed={next === "book"} onClick={() => setS({ ...s, fork: "book" })}>
                      <b>Book a session</b>
                      <span>
                        {a.session ? `${a.session}, ${price(a.session).replace("From", "from")}. ` : ""}Your brief goes to me, then you pick
                        a time.
                      </span>
                    </button>
                  ) : null}
                  <button type="button" className="kind" aria-pressed={next === "ask"} onClick={() => setS({ ...s, fork: "ask" })}>
                    <b>Inquire</b>
                    <span>Your brief goes to me and I reply with a quote.</span>
                  </button>
                </div>
                {overLooks(a) ? (
                  <p className="pf-note" role="status">
                    Portraits includes two looks. For more, send this as an inquiry and I’ll quote it.
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="pf-bar">
            <Failed state={state} />
            {started ? (
              <button type="button" className="pf-dock" onClick={() => sheet.current?.showModal()}>
                <span className="pf-dk">
                  {uploads.slice(0, 2).map((u) => (
                    <span key={u.url}>
                      <Up u={u} />
                    </span>
                  ))}
                  {picks.slice(0, Math.max(0, 2 - uploads.length)).map((p) => (
                    <span key={p}>
                      <Image src={p} alt="" fill sizes="36px" />
                    </span>
                  ))}
                </span>
                <span className="t">
                  {[photos ? `${photos} photo${photos > 1 ? "s" : ""}` : "", answered ? `${answered} of ${asks.length} answered` : ""]
                    .filter(Boolean)
                    .join(", ") || "Your brief"}
                </span>
                <span className="lbl">Brief</span>
              </button>
            ) : (
              <p>Only the starred fields are needed.</p>
            )}
            <SendButton st={st} pending={pending} ts={ts}>
              {!planned ? "Send note" : book ? "Send and pick a time" : "Send inquiry"}
            </SendButton>
          </div>
        </form>
        {started ? (
          <aside className="pf-side" aria-label="Your brief">
            {Brief}
            <p className="pf-talk">
              <span>Rather talk first?</span>
              <Link href="/book/consultation">Free 15 min call</Link>
            </p>
          </aside>
        ) : (
          call
        )}
        <dialog
          ref={sheet}
          className="pf-sheet"
          data-lenis-prevent
          aria-label="Your brief"
          onClick={(e) => e.target === e.currentTarget && sheet.current?.close()}
        >
          <div className="top">
            <span className="lbl mute">Your brief so far</span>
            <button type="button" className="btn" onClick={() => sheet.current?.close()}>
              Close
            </button>
          </div>
          {Brief}
        </dialog>
      </div>
      <div className="pf pf-sent" hidden={!sent}>
        <div role="status">
          <span className="f-ok lbl">
            <Icon name="check" />
            Sent
          </span>
          <h2 ref={out} tabIndex={-1}>
            Thanks, {first(v.name)}.
          </h2>
          <p>
            {book
              ? "I have your brief. Your name and email carry over to the booking."
              : planned
                ? "I have your brief. I’ll reply with a quote."
                : "I have your note."}
          </p>
          {book ? (
            <Link className="btn fill" href={typeOf(a.session) ? `/book/${typeOf(a.session)!.slug}` : "/book"}>
              Pick a time
            </Link>
          ) : (
            <Link className="btn" href="/portfolio">
              See the work
            </Link>
          )}
        </div>
        {started ? Brief : null}
      </div>
    </>
  );
}

/** An uploaded photo, or its name where the browser can't draw it (HEIC outside Safari). */
function Up({ u }: { u: Upload }) {
  const [bad, setBad] = React.useState(false);
  // eslint-disable-next-line @next/next/no-img-element -- a local blob
  return bad ? <span className="pf-file">{u.file.name}</span> : <img src={u.url} alt="" onError={() => setBad(true)} />;
}

/** One question's answers: my photos where there is one for each, large type where there is not. */
function Tiles({ k, a, label, onPick }: { k: Ask; a: Answers; label: string; onPick: (o: string) => void }) {
  const options = optionsFor(k, a.session);
  const pictured = options.some((o) => shotFor(k, o, a.session));
  return (
    <div className={pictured ? `pf-pics n${options.length}${k === "session" ? " ses" : ""}` : "pf-kinds"} role="group" aria-label={label}>
      {options.map((o) => {
        const shot = shotFor(k, o, a.session);
        return pictured ? (
          <button key={o} type="button" className={shot ? "pic" : "pic no"} aria-pressed={a[k] === o} onClick={() => onPick(o)}>
            <span className="im">{shot ? <Image src={shot} alt="" fill sizes="(max-width: 1023px) 50vw, 13vw" /> : o}</span>
            {shot ? (
              <span>
                {whole(o)}
                {k === "session" ? <small>{price(o)}</small> : null}
              </span>
            ) : null}
          </button>
        ) : (
          <button key={o} type="button" className="kind" aria-pressed={a[k] === o} onClick={() => onPick(o)}>
            <b>{o}</b>
          </button>
        );
      })}
    </div>
  );
}

/** The one-page brief as it builds: beside the form on a desktop, behind the bottom bar on a phone. */
function TheBrief({
  name,
  a,
  asks,
  link,
  note,
  uploads,
  picks,
}: {
  name: string;
  a: Answers;
  asks: Ask[];
  link: string;
  note: string;
  uploads: Upload[];
  picks: string[];
}) {
  const n = uploads.length + picks.length;
  return (
    <div className="pf-brief">
      <h2>{name.trim() ? `${first(name)}’s shoot` : "Your shoot"}</h2>
      <div className={`pf-shots n${Math.min(n, 3)}`}>
        {picks.map((p) => (
          <span key={p}>
            <Image src={p} alt="" fill sizes="(max-width: 1023px) 60vw, 22vw" />
          </span>
        ))}
        {uploads.map((u) => (
          <span key={u.url}>
            <Up u={u} />
          </span>
        ))}
        {n ? null : <span>The photos you pick land here</span>}
      </div>
      <dl>
        {asks.map((k) => (
          <div key={k}>
            <dt className="lbl">{ASKS[k].label}</dt>
            <dd className={a[k] ? undefined : "mute"}>
              {a[k] ? whole(said(k, a[k])) : "Open"}
              {k === "session" && a[k] ? <span className="mute">, {price(a[k]).toLowerCase()}</span> : null}
            </dd>
          </div>
        ))}
        {[
          ["Links", link],
          ["Note", note],
        ].map(([t, x]) =>
          x.trim() ? (
            <div key={t}>
              <dt className="lbl">{t}</dt>
              <dd>{x}</dd>
            </div>
          ) : null,
        )}
      </dl>
    </div>
  );
}
