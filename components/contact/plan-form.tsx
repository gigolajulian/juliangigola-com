"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useDraft } from "@/components/enquiry/draft";
import { Failed, Field, FoundMe, Hidden, NEED_MSG, SendButton, checkYou, emailBlur, first, useEnquiry } from "@/components/enquiry/flow";
import { calm, flip, popAnswer, tap } from "@/components/contact/plan-feel";
import { SAY, sentence, words } from "@/components/contact/plan-words";
import { useReferences, type Upload } from "@/components/reference-picks";
import { Icon } from "@/components/site/icon";
import { scrollTop } from "@/components/site/smooth-scroll";
import { track } from "@/lib/analytics/track";
import { SESSION_TYPES, formatPrice } from "@/lib/booking/catalog";
import { handYou } from "@/lib/booking/handoff";
import { MAX_REFS } from "@/lib/leads/enquiry";
import { FIRST_WALL, POOL, WALL, follow, lookOf, shotFor, wallFor } from "@/lib/leads/plan-frames";
import { ASKS, asksFor, optionsFor, type Answers, type Ask } from "@/lib/leads/shoot-brief";

/* "Plan your shoot" (?planform=1, lib/flags/planform.ts): /contact's form as one sentence and a wall of photos. The shoot is
   a sentence they fill in: tap an underlined word and the wall shows its answers (on a phone, a row under the sentence). The
   wall follows the photos they pick. Name, email and message alone still send a note. One send, through the same enquiry
   action: the answers go as `brief` (lib/leads/shoot-brief.ts), the photos as `picks` and `refs`. */

const typeOf = (name = "") => SESSION_TYPES.find((s) => s.name === name);
const price = (name = "") => {
  const from = typeOf(name)?.from ?? null;
  return from === null ? "By quote" : formatPrice(from);
};
/** Why a session is quoted, not booked: Portraits is two looks, and there is no price for more. */
const overLooks = (a: Answers) => a.looks === "Three or more" && (!a.session || a.session === "Portraits");

/** The city stays on one line (DESIGN.md, the Whole City Rule). */
const whole = (x: string) => x.replace("San Jose", "San\u00a0Jose");

const WIDE = "(min-width: 1024px)";
const useWide = () =>
  React.useSyncExternalStore(
    (f) => {
      const m = matchMedia(WIDE);
      m.addEventListener("change", f);
      return () => m.removeEventListener("change", f);
    },
    () => matchMedia(WIDE).matches,
    () => false,
  );

const EMPTY = { name: "", email: "", message: "" };
type State = { v: typeof EMPTY; a: Answers };
/** A photo on its way out of a place on the wall: what it was, its turn, and which change it belongs to. */
type Out = { src: string; turn: number; id: number };

export function PlanForm({ from }: { from: string }) {
  const { state, pending, sent, st, send, ts } = useEnquiry();
  const refs = useReferences(state);
  const { uploads, picks, room } = refs;
  const wide = useWide();
  const seed = ASKS.session.options.find((s) => s === from);
  const [s, setS] = React.useState<State>({ v: EMPTY, a: {} });
  const [cur, setCur] = React.useState<Ask | "">("");
  const [wall, setWall] = React.useState(() => (picks.length ? wallFor(picks) : FIRST_WALL));
  const [out, setOut] = React.useState<Record<number, Out>>({});
  const [all, setAll] = React.useState(false);
  const [err, setErr] = React.useState<Record<string, string>>({});
  const [how, setHow] = React.useState<"book" | "ask">("book");
  const note = React.useRef(false); // "Just send" was the button
  const { v } = s;
  // a service page's Inquire names its session: filled in already, until they change it
  const a: Answers = React.useMemo(() => (seed && s.a.session === undefined ? { ...s.a, session: seed } : s.a), [s.a, seed]);
  useDraft("jg-plan", s, setS, sent, true);
  // the picks come back after a reload; an uploaded file can't, so the form says so
  const [lost, setLost] = React.useState(false);
  useDraft(
    "jg-plan-picks",
    { picks, files: uploads.length },
    (d) => {
      const back = d.picks.filter((x) => POOL.includes(x)).slice(0, MAX_REFS);
      refs.setPicks(back);
      setWall(back.length ? wallFor(back) : FIRST_WALL);
      setLost(d.files > 0);
    },
    sent,
    true,
  );

  const photos = uploads.length + picks.length;
  // a session named by the page they came from is not an answer of theirs: the message is still asked for
  const planned = Object.keys(s.a).length > 0;
  const started = planned || photos > 0;
  const quoted = a.session === "Weddings" || overLooks(a);
  const book = planned && !quoted && how === "book";

  React.useEffect(() => {
    if (started) track("plan");
  }, [started]);
  const done = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => {
    if (!sent) return;
    if (started) track("plansent");
    if (book) handYou(v.name.trim(), v.email.trim());
    scrollTop();
    done.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as Sent opens
  }, [sent]);

  const form = React.useRef<HTMLFormElement>(null);
  const line = React.useRef<HTMLParagraphElement>(null);
  const side = React.useRef<HTMLDivElement>(null);
  const strip = React.useRef<HTMLDivElement>(null);
  const tray = React.useRef<HTMLDivElement>(null);
  useLight(line, side);

  /* A question opens or closes: the wall starts from its top, and what was changing on it is done. */
  const at = React.useRef<Ask | "">(""); // the open question now, for what lands later
  const open = (k: Ask | "") => {
    at.current = k;
    setCur(k);
    setOut({});
    side.current?.scrollTo(0, 0);
    strip.current?.scrollTo(0, 0);
  };
  // on a short phone the row of answers would open behind Send
  React.useEffect(() => {
    if (cur) strip.current?.scrollIntoView?.({ block: "nearest", behavior: calm() ? "auto" : "smooth" });
  }, [cur]);
  /** Focus after a question changes: a keyboard goes on into the answers, a tap leaves it on the word. */
  const land = (k: Ask, keys: boolean) =>
    requestAnimationFrame(() => {
      const tile = keys ? form.current?.querySelector<HTMLElement>(":is(.pf-asks, .pf-strip) .ph") : null;
      (tile ?? line.current?.querySelector<HTMLElement>(`[data-w="${k}"]`))?.focus({ preventScroll: !tile });
    });
  const [landing, setLanding] = React.useState(""); // the answer popping before the next question opens
  const answer = (k: Ask, o: string, el: HTMLElement, keys: boolean) => {
    if (landing) return;
    const settle = () => {
      const n: Answers = { ...a, [k]: o };
      // another session asks other questions: what no longer fits goes
      if (k === "session")
        for (const x of Object.keys(ASKS) as Ask[]) if (!asksFor(o).includes(x) || (n[x] && !optionsFor(x, o).includes(n[x]))) delete n[x];
      setS((p) => ({ ...p, a: n }));
      setLanding("");
      // they went on by themselves while it landed: another question, or a field. That is left alone
      if (at.current !== k && (!at.current || asksFor(n.session).includes(at.current))) return;
      const next = asksFor(n.session).find((x) => !n[x]) ?? "";
      const busy = document.activeElement?.matches("input, textarea");
      open(next);
      if (!busy) land(next || k, keys && !!next);
    };
    if (calm()) return settle();
    setLanding(o);
    popAnswer(el);
    setTimeout(settle, 280);
  };

  const n = React.useRef(0);
  const change = (from: string[], now: string[], near: number, keep = out) => {
    const { wall: next, order } = follow(from, now, near);
    const id = ++n.current;
    setWall(next);
    setOut({ ...keep, ...Object.fromEntries(order.map((i, turn) => [i, { src: keep[i]?.src ?? from[i], turn, id }])) });
  };
  const pick = (i: number, old: boolean, el: HTMLElement) => {
    // a tap on a photo that is still leaving keeps it
    const keep = { ...out };
    const on = [...wall];
    if (old && out[i]) {
      // it may already have been dealt another place: they trade
      const twin = on.indexOf(out[i].src);
      if (twin >= 0) on[twin] = on[i];
      on[i] = out[i].src;
      delete keep[i];
    }
    const src = on[i];
    const adds = !picks.includes(src);
    if (adds && room <= 0) return;
    refs.toggle(src);
    change(on, adds ? [...picks, src] : picks.filter((p) => p !== src), i, keep);
    // after the paint that draws its number
    requestAnimationFrame(() => tap(el, adds, tray.current?.querySelector(`[data-src="${src}"]`)));
  };
  const gone = React.useCallback(
    (i: number, id: number) =>
      setOut((o) => {
        if (o[i]?.id !== id) return o;
        const rest = { ...o };
        delete rest[i];
        return rest;
      }),
    [],
  );
  const unpick = (src: string) => {
    refs.toggle(src);
    change(
      wall,
      picks.filter((p) => p !== src),
      Math.max(0, wall.indexOf(src)),
    );
  };
  /** The tray lost a photo: focus stays in it. */
  const refocus = (i: number) =>
    requestAnimationFrame(() => {
      const left = tray.current?.querySelectorAll<HTMLElement>("button") ?? [];
      (left[Math.min(i, left.length - 1)] ?? tray.current?.querySelector<HTMLElement>("input"))?.focus();
    });

  const set = (k: keyof typeof EMPTY) => (x: string) => {
    setS((p) => ({ ...p, v: { ...p.v, [k]: x } }));
    if (err[k] && !(k === "email" ? checkYou("x", x).email : !x.trim())) setErr((e) => ({ ...e, [k]: "" }));
  };
  const said = sentence(a.session).map((p) => (typeof p === "string" ? p : words(p[0], a[p[0]], a.session)));
  const long = said.join("").length > 74 ? " long" : "";
  const answers = cur ? <Answers k={cur} a={a} landing={landing} wide={wide} onPick={(o, el, keys) => answer(cur, o, el, keys)} /> : null;
  const like = (
    <b role="status">
      {photos ? (
        <>
          {photos} of {MAX_REFS} picked{" "}
          {picks.length ? <span className="mute">Showing more like {picks.length > 1 ? "these" : "it"}</span> : null}
        </>
      ) : (
        <>
          Which of these do you like? <span className="mute">Optional</span>
        </>
      )}
    </b>
  );

  const bar = (
    <div className="pf-bar">
      <Failed state={state} />
      <p>
        {!planned
          ? "Only the starred fields are needed."
          : a.session === "Weddings"
            ? "Weddings are by quote."
            : quoted
              ? "Portraits includes two looks. For more, I’ll send a quote."
              : a.session
                ? `${a.session}, ${price(a.session).toLowerCase().replace(" $", "\u00a0$")}.`
                : "I’ll reply with a quote."}
      </p>
      {planned && !quoted ? (
        // not a submit of its own: the send button beside it shows the progress and holds the check, whichever was pressed
        <button
          type="button"
          className="btn"
          disabled={pending || st > 0}
          onClick={(e) => {
            note.current = true;
            e.currentTarget.form?.requestSubmit();
          }}
        >
          Just send
        </button>
      ) : null}
      <SendButton st={st} pending={pending} ts={ts}>
        {!planned ? "Send note" : quoted ? "Send inquiry" : "Send and pick a time"}
      </SendButton>
    </div>
  );

  return (
    <>
      <form
        ref={form}
        className="pf"
        hidden={sent}
        noValidate
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !cur) return;
          open("");
          land(cur, false);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          setHow(note.current ? "ask" : "book");
          note.current = false;
          const bad = checkYou(v.name, v.email);
          if (!planned && !v.message.trim()) bad.message = NEED_MSG;
          setErr(bad);
          if (Object.keys(bad).length) return form.querySelector<HTMLElement>(`#f-${Object.keys(bad)[0]}`)?.focus();
          void send(form);
        }}
      >
        <Hidden type={a.session || from ? "session" : "other"} detail={a.session || from || undefined} />
        {refs.inputs}
        {planned ? <input type="hidden" name="brief" value={JSON.stringify(a)} /> : null}
        <div className="pf-in">
          <h1 className="pg-t">Get in touch</h1>
          <div>
            <p className={`pf-say${long}`} ref={line}>
              <Sentence
                a={a}
                cur={cur}
                onOpen={(k, keys) => {
                  open(k === cur ? "" : k);
                  if (keys && k !== cur) land(k, true);
                }}
              />
            </p>
            {planned ? null : <p className="pf-help">Tap an underlined word, or just write to me.</p>}
          </div>
          {cur && !wide ? (
            <div className="pf-strip" ref={strip} role="group" aria-label={SAY[cur].prompt}>
              {answers}
            </div>
          ) : null}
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
            label={planned ? "Anything else" : "Message"}
            area
            req={!planned}
            ph={planned ? "Links, dates, or details" : "What are you planning, and when?"}
            value={v.message}
            err={planned ? undefined : err.message}
            onChange={set("message")}
          />
          <div className="pf-own">
            <div className="pf-tray" ref={tray}>
              <span>
                {uploads.map((u, i) => (
                  <button key={u.url} type="button" onClick={() => (refs.drop(i), refocus(i))} aria-label={`Remove ${u.file.name}`}>
                    <Up u={u} />
                  </button>
                ))}
                {picks.map((p, i) => (
                  <button
                    key={p}
                    type="button"
                    data-src={p}
                    onClick={() => (unpick(p), refocus(uploads.length + i))}
                    aria-label={`Remove picked photo ${i + 1}`}
                  >
                    <Image src={p} alt="" fill sizes="44px" />
                  </button>
                ))}
                {photos ? null : <span className="mute">Photos of your own?</span>}
              </span>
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
            <p className="mute">I use what you upload to plan your shoot. I don’t post it or share it.</p>
            {lost && !uploads.length ? <p role="status">Your uploads weren’t kept. Add them again.</p> : null}
          </div>
          <FoundMe />
          <p className="pf-talk">
            <span className="mute">Rather talk first?</span>
            <Link href="/book/consultation">Free 15 min call</Link>
          </p>
        </div>

        {/* drawn under the form there, so it comes before the wall for a keyboard too */}
        {wide ? bar : null}

        {/* its own scroll on a desktop, so the page's smooth scroll leaves it alone */}
        <div className="pf-side" ref={side} data-lenis-prevent={wide ? "" : undefined}>
          <div className="pf-top">
            {cur && wide ? (
              <>
                <b>{SAY[cur].prompt}</b>
                <button
                  type="button"
                  className="pf-back"
                  onClick={() => {
                    open("");
                    line.current?.querySelector<HTMLElement>(`[data-w="${cur}"]`)?.focus({ preventScroll: true });
                  }}
                >
                  Back to the photos
                </button>
              </>
            ) : (
              like
            )}
          </div>
          {cur && wide ? (
            <div key={cur} className="pf-asks" role="group" aria-label={SAY[cur].prompt}>
              {answers}
            </div>
          ) : (
            <div className={all ? "pf-wall all" : "pf-wall"} role="group" aria-label="Photos to pick from">
              {columns(
                wall.map((_, i) => i),
                (i) => WALL[i].r,
                3,
              ).map((col, c) => (
                <div key={c}>
                  {col.map((i) => (
                    <Shot
                      key={i}
                      i={i}
                      src={wall[i]}
                      out={out[i]}
                      no={picks.indexOf(wall[i]) + 1}
                      full={room <= 0}
                      onPick={pick}
                      onGone={gone}
                    />
                  ))}
                </div>
              ))}
            </div>
          )}
          {all ? null : (
            <button
              type="button"
              className="btn pf-more"
              onClick={() => {
                setAll(true);
                // the button is gone after this
                requestAnimationFrame(() => side.current?.querySelector<HTMLElement>(".far")?.focus({ preventScroll: true }));
              }}
            >
              Show more
            </button>
          )}
        </div>

        {wide ? null : bar}
      </form>

      <div className="pf-sent" hidden={!sent}>
        <div role="status">
          <span className="f-ok lbl">
            <Icon name="check" />
            Sent
          </span>
          <h1 ref={done} tabIndex={-1}>
            Thanks, {first(v.name)}.
          </h1>
          {planned ? (
            <p className={`pf-say${long}`}>
              <Sentence a={a} />
            </p>
          ) : null}
          {photos ? (
            <span className="pf-kept">
              {uploads.map((u) => (
                <span key={u.url}>
                  <Up u={u} />
                </span>
              ))}
              {picks.map((p) => (
                <span key={p}>
                  <Image src={p} alt="" fill sizes="88px" />
                </span>
              ))}
            </span>
          ) : null}
          <p>
            {book
              ? "I got it. Your name and email carry over to the booking."
              : planned
                ? "I got it. I’ll reply with a quote."
                : "I got your note."}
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
      </div>
    </>
  );
}

/** Tiles into columns, each next one under the shortest. */
function columns<T>(tiles: T[], tall: (t: T) => number, count: number): T[][] {
  const cols = Array.from({ length: count }, () => [] as T[]);
  const h = cols.map(() => 0);
  for (const t of tiles) {
    const c = h.indexOf(Math.min(...h));
    cols[c].push(t);
    h[c] += tall(t);
  }
  return cols;
}

/** The sentence. With `onOpen` its questions are controls: real inline text, so a long answer wraps like the rest of the line. */
function Sentence({ a, cur, onOpen }: { a: Answers; cur?: Ask | ""; onOpen?: (k: Ask, keys: boolean) => void }) {
  const each = (t: string) =>
    t.split(" ").map((x, i) => (
      <React.Fragment key={i}>
        {i ? " " : null}
        <span className="x">{x}</span>
      </React.Fragment>
    ));
  return sentence(a.session).map((p, i) => {
    const sp = i ? " " : null;
    if (typeof p === "string")
      return (
        <React.Fragment key={p}>
          {sp}
          {each(p)}
        </React.Fragment>
      );
    const [k, mark] = p;
    const t = words(k, a[k], a.session);
    return (
      <React.Fragment key={k}>
        {sp}
        {onOpen ? (
          <span
            // a filled blank is a new element, so it fades in
            key={t}
            role="button"
            tabIndex={0}
            data-w={k}
            className={a[k] ? "w on" : "w"}
            aria-expanded={cur === k}
            aria-label={`${ASKS[k].label}: ${a[k] ? t : "not picked"}`}
            onClick={() => onOpen(k, false)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              onOpen(k, true);
            }}
          >
            {each(t)}
          </span>
        ) : (
          <span className={a[k] ? undefined : "mute"}>{t}</span>
        )}
        {mark ? <span className="x">{mark}</span> : null}
      </React.Fragment>
    );
  });
}

/** The sentence lights as the page or the wall scrolls: its fixed words, and the lines under its blanks. With no script it is lit. */
function useLight(line: React.RefObject<HTMLElement | null>, side: React.RefObject<HTMLElement | null>) {
  const light = React.useCallback(() => {
    const el = [...(line.current?.querySelectorAll<HTMLElement>(".x") ?? [])];
    const wide = matchMedia(WIDE).matches;
    // a finished sentence is lit whole
    const open = line.current?.querySelector(".w:not(.on)");
    const at = !open ? 1 : Math.min(1, Math.max(scrollY / (wide ? 200 : 170), wide ? (side.current?.scrollTop ?? 0) / 420 : 0));
    // at rest the first two words are lit
    const n = 2 + at * (el.length - 1);
    el.forEach((e, i) => {
      const k = String(+Math.max(0, Math.min(1, n - i)).toFixed(2));
      e.style.setProperty("--k", k);
      if (e === e.parentElement?.firstElementChild && e.parentElement.classList.contains("w")) e.parentElement.style.setProperty("--k", k);
    });
  }, [line, side]);
  // every render can bring new words
  React.useLayoutEffect(light);
  React.useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(light);
    };
    const wall = side.current;
    addEventListener("scroll", on, { passive: true });
    wall?.addEventListener("scroll", on, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("scroll", on);
      wall?.removeEventListener("scroll", on);
    };
  }, [light, side]);
}

/** One place on the wall. A photo that is leaving stays on top of the one that replaces it, grey, until its turn. */
function Shot({
  i,
  src,
  out,
  no,
  full,
  onPick,
  onGone,
}: {
  i: number;
  src: string;
  out?: Out;
  no: number;
  full: boolean;
  onPick: (i: number, old: boolean, el: HTMLElement) => void;
  onGone: (i: number, id: number) => void;
}) {
  const el = React.useRef<HTMLButtonElement>(null);
  const old = React.useRef(false); // the leaving photo is still what a tap means
  const id = out?.id;
  const turn = out?.turn ?? 0;
  React.useEffect(() => {
    if (!id || !el.current) return;
    const stop = new AbortController();
    old.current = true;
    void flip(el.current, turn, stop.signal, () => (old.current = false)).then(() => {
      if (!stop.signal.aborted) onGone(i, id);
    });
    return () => {
      stop.abort();
      old.current = false;
    };
  }, [id, turn, i, onGone]);
  const sizes = "(max-width: 1023px) 33vw, 17vw";
  return (
    <button
      ref={el}
      type="button"
      className={i >= 12 ? "ph far" : "ph"}
      data-i={i}
      aria-pressed={no > 0}
      aria-label={`${lookOf(src)}, photo ${i + 1}`}
      disabled={!no && full}
      onClick={(e) => onPick(i, old.current, e.currentTarget)}
      style={{ aspectRatio: `1 / ${WALL[i].r}` }}
    >
      <Image src={src} alt="" fill sizes={sizes} loading={out ? "eager" : undefined} />
      {out ? (
        <span className="old">
          <Image src={out.src} alt="" fill sizes={sizes} loading="eager" />
        </span>
      ) : null}
      {no ? <span className="num">{no}</span> : null}
    </button>
  );
}

/** One question's answers: my photos where there is one for the answer, large type where there is not. */
function Answers({
  k,
  a,
  landing,
  wide,
  onPick,
}: {
  k: Ask;
  a: Answers;
  landing: string;
  wide: boolean;
  onPick: (o: string, el: HTMLElement, keys: boolean) => void;
}) {
  const options = optionsFor(k, a.session);
  const tall = (o: string) => (shotFor(k, o, a.session) ? 1.25 : 0.62);
  const tile = (o: string) => {
    const shot = shotFor(k, o, a.session);
    return (
      <button
        key={o}
        type="button"
        className={`ph${shot ? "" : " no"}${landing && landing !== o ? " off" : ""}`}
        aria-pressed={a[k] === o || landing === o}
        // a click with no pointer behind it came from a keyboard
        onClick={(e) => onPick(o, e.currentTarget, e.detail === 0)}
        style={{ aspectRatio: wide ? `1 / ${tall(o)}` : undefined, animationDelay: `${options.indexOf(o) * 25}ms` }}
      >
        {shot ? (
          <>
            <Image src={shot} alt="" fill sizes="(max-width: 1023px) 168px, 25vw" />
            <span className="cap">
              {whole(o)}
              {k === "session" ? <small>{price(o)}</small> : null}
            </span>
          </>
        ) : (
          whole(o)
        )}
      </button>
    );
  };
  return wide ? columns([...options], tall, 2).map((c, i) => <div key={i}>{c.map(tile)}</div>) : options.map(tile);
}

/** An uploaded photo, or its name where the browser can't draw it (HEIC outside Safari). */
function Up({ u }: { u: Upload }) {
  const [bad, setBad] = React.useState(false);
  // eslint-disable-next-line @next/next/no-img-element -- a local blob
  return bad ? <span className="pf-file">{u.file.name}</span> : <img src={u.url} alt="" onError={() => setBad(true)} />;
}
