"use client";

import * as React from "react";
import Link from "next/link";
import { createPortal, preload } from "react-dom";
import { getImageProps } from "next/image";
import { JG_COVER, mountCover } from "@/components/splash/jg-cover";
import { ROLL_IF, ROLL_IN, rollOn } from "@/components/booking/picker/roll-in";
import { earlySlotsScript } from "@/components/booking/picker/early-slots";
import { useRouter } from "next/navigation";
import { BookTimes } from "@/components/booking/book-times";
import { STILL, WALL_SIZES, WallShell } from "@/components/booking/photo-wall";
import { PageFoot } from "@/components/site/foot";
import { CallQuestions } from "@/components/booking/call-questions";
import { Calendar } from "@/components/booking/flow";
import { weekdayDateLabel, localDayKey } from "@/components/booking/picker/dates";
import { Icon } from "@/components/site/icon";
import { Failed, Field, FlowShell, Hidden, SendButton, emailBlur, useEnquiry, type Shell } from "@/components/enquiry/flow";
import { duration } from "@/lib/booking/rules";
import { LENGTH, SESSIONS, TAB_ORDER, priceLabel, type SessionSlug } from "@/lib/booking/catalog";
import type { Answers } from "@/lib/booking/call-questions";
import { CALL_QUESTIONS } from "@/lib/flags/callquestions";
import { emailProblem, noSubscribe } from "@/lib/utils";

/* JG V3 booking (/book/<session>): one stepper. The sessions
   with a time book through the site's own engine and take the deposit
   (`time-picker.tsx`, `deposit-step.tsx`); weddings are on request and post
   through the enquiry action. */

const TILES: SessionSlug[] = TAB_ORDER.filter((x) => x !== "consultation");
/* The session picked by key: the route change remounts the tiles, and the
   first one drawn on that session's page takes the focus back and clears it. */
let keyed: SessionSlug | null = null;
/** Whether the tiles drawn for `at` are the ones a key pick opened; true once. */
function takeKeyed(at: SessionSlug) {
  if (keyed !== at) return false;
  keyed = null;
  return true;
}

/** The Time step's session line: the session and its price, and Change, which opens the tiles in place (booking mock, pick B). */
function SessionLine({ at }: { at: SessionSlug }) {
  // a tile picked by key opens its page with the tiles still open, so the arrows keep moving
  const [open, setOpen] = React.useState(() => keyed === at);
  const S = SESSIONS[at];
  return (
    <div className="sline">
      <p className="sline-row">
        <b>{S.name}</b> <span className="lbl mute">{priceLabel(S)}</span>
        <button type="button" className="sline-chg lbl" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Close" : "Change"}
        </button>
      </p>
      {open ? <Tabs at={at} /> : null}
    </div>
  );
}

function Tabs({ at }: { at: SessionSlug }) {
  const router = useRouter();
  /* One session at a time: the tapped tile lights at once, so the old one never
     stays lit beside it while the route loads on a slow tablet. */
  const [tap, setTap] = React.useState<{ from: SessionSlug; x: SessionSlug } | null>(null);
  const cur = tap?.from === at ? tap.x : at;
  const keepFocus = React.useCallback(
    (el: HTMLButtonElement | null) => {
      if (el && takeKeyed(at)) el.focus();
    },
    [at],
  );
  const go = (x: SessionSlug) => {
    markTab(x);
    setTap({ from: at, x });
    router.replace(`/book/${x}`, { scroll: false });
  };
  /* The call is a way in, not a session: a quiet link under the grid (critique). */
  return (
    <>
      {/* A radio group moves on the arrow keys, one Tab stop for the group (QA on #589). */}
      <div
        className="stabs lbl"
        role="radiogroup"
        aria-label="Session"
        onKeyDown={(e) => {
          const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          const i = TILES.indexOf(cur);
          const n =
            e.key === "Home" ? 0 : e.key === "End" ? TILES.length - 1 : step ? (Math.max(i, 0) + step + TILES.length) % TILES.length : -1;
          if (n < 0) return;
          e.preventDefault();
          (e.currentTarget.children[n] as HTMLElement).focus();
          go(TILES[n]);
          markKeyed(TILES[n]);
        }}
      >
        {TILES.map((x, k) => (
          <button
            key={x}
            type="button"
            role="radio"
            aria-checked={x === cur}
            ref={x === cur ? keepFocus : undefined}
            tabIndex={x === cur || (k === 0 && !TILES.includes(cur)) ? 0 : -1}
            onClick={() => go(x)}
          >
            <b>{SESSIONS[x].name}</b>
            <span>{priceLabel(SESSIONS[x])}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/** The two ways out of the session grid: under the tiles on phones and upright
    tablets, as ruled rows under the photo beside the calendar. */
function More({ on, go }: { on: boolean; go: (x: SessionSlug) => void }) {
  return (
    <div className="stabs-more">
      {/* The call's own page does not link to itself (booking mock, call desktop A). */}
      {on ? null : (
        <button type="button" className="stabs-call lbl" onClick={() => go("consultation")}>
          <span className="q">Rather talk first?</span>{" "}
          <span className="a">
            Free 15 min call <Icon name="right" />
          </span>
        </button>
      )}
      {/* The art director's way out of the session flow (booking critique). */}
      <Link href="/contact/form" prefetch={false} className="stabs-call lbl">
        <span className="q">Commission or campaign?</span>{" "}
        <span className="a">
          Inquire <Icon name="right" />
        </span>
      </Link>
    </div>
  );
}

/* What the photo lists: the includes without the length line (the length is
   on the confirmation), the turnaround, then the price. */
const includesList = (S: (typeof SESSIONS)[SessionSlug]) => {
  const r = priceLabel(S);
  return [
    ...S.includes.filter((x) => !/^(one hour|\d+ minutes)\b/i.test(x)),
    ...(S.turnaround ? [`Ready in ${S.turnaround}`] : []),
    /deposit$/.test(r) ? `${r} required` : r,
  ];
};

/** Whether the page opens on the call's questions and not on a calendar. */
const asks = (slug: SessionSlug) => CALL_QUESTIONS && slug === "consultation";

const LEAD = { name: "Session", href: "/book" };
/** `tabs`: false where the page is already about one booking (the service pages). */
export function BookFlow({
  slug,
  tabs = true,
  h1 = false,
  lead = false,
  startView,
  call = false,
}: {
  slug: SessionSlug;
  tabs?: boolean;
  h1?: boolean;
  /** /book: the package cards were step 01, first in the rail. */
  lead?: boolean;
  startView?: "week" | "month";
  /** the home's inline flow: the free call under the times, as /book has in its ways out */
  call?: boolean;
}) {
  const S = SESSIONS[slug];
  const router = useRouter();
  const more = tabs && TAB_ORDER.includes(slug);
  /* The photos first, its place kept here so every step goes on from it. Not in the home's own flow (`call`): its title
     and photo are already over it. */
  const photos = call ? undefined : S.photos;
  const drift = React.useRef({ ...STILL });
  // the call is not a session: it keeps its own subtitle and no Change
  const line = more && slug !== "consultation";
  // phones open the call on a day strip and its times as rows (booking mock, call phone A); the server and hydration read month
  const callView = React.useSyncExternalStore(
    noSubscribe,
    () => (slug === "consultation" && matchMedia("(max-width:700px)").matches ? "week" : undefined),
    () => undefined,
  );
  /* The other sessions' photographs, once the page is idle, at the very
     copy the photo slot will ask for (its `sizes`, the theme showing, the
     phone frame where there is one). Safari shows a swapped src as an
     empty slot until the new file comes. */
  React.useEffect(() => {
    /* Save-Data or a slow line skips it, as the portfolio's warm does: the
       five photos are ~550 KB on a 3x phone (audit). */
    const net = navigator.connection;
    if (!more || net?.saveData || /2g|3g/.test(net?.effectiveType ?? "")) return;
    const warm = () => {
      const light = document.documentElement.dataset.theme === "light";
      const phone = matchMedia("(max-width: 800px)").matches;
      for (const x of TAB_ORDER) {
        if (x === slug) continue;
        const ph = SESSIONS[x].photo;
        const first = SESSIONS[x].photos?.[0];
        const src = first ? first : phone && ph.m ? ph.m : light ? ph.l : ph.d;
        const { props } = getImageProps({
          src,
          alt: "",
          fill: true,
          sizes: first ? WALL_SIZES : phone && ph.m ? "100vw" : "(max-width: 800px) 100vw, 44vw",
        });
        preload(props.src, { as: "image", imageSrcSet: props.srcSet, imageSizes: props.sizes, fetchPriority: "low" });
      }
    };
    const idle = "requestIdleCallback" in window ? requestIdleCallback(warm, { timeout: 2000 }) : setTimeout(warm, 1200);
    return () => ("cancelIdleCallback" in window ? cancelIdleCallback(idle as number) : clearTimeout(idle));
  }, [more, slug]);
  const shell = (p: Parameters<Shell>[0], instead?: Partial<React.ComponentProps<typeof FlowShell>>) => {
    const body =
      p.at === 1 ? (
        <>
          {line ? <SessionLine at={slug} /> : null}
          {p.body}
          {/* Phones and upright tablets: what the session gets, the studio, the ways out, under the times (desktop has them on the photo). */}
          <ul className="inc">
            {[...S.includes, ...(S.turnaround ? [`Ready in ${S.turnaround}`] : [])].map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
          {(line || photos) && p.sub ? <p className="f-studio">{p.sub}</p> : null}
          {more ? <More on={slug === "consultation"} go={(x) => (markTab(x), router.replace(`/book/${x}`, { scroll: false }))} /> : null}
          {call && slug !== "consultation" ? (
            <div className="f-talk">
              <Link href="/book/consultation" prefetch={false} className="stabs-call lbl">
                <span className="q">Rather talk first?</span>{" "}
                <span className="a">
                  Free 15 min call <Icon name="right" />
                </span>
              </Link>
            </div>
          ) : null}
        </>
      ) : (
        p.body
      );
    const foot =
      p.at === 1 ? (
        <>
          {p.sub ? <p className="f-where">{p.sub}</p> : null}
          {more ? <More on={slug === "consultation"} go={(x) => (markTab(x), router.replace(`/book/${x}`, { scroll: false }))} /> : null}
        </>
      ) : undefined;
    if (photos)
      return (
        <WallShell
          {...p}
          sub={p.at === 1 ? undefined : p.sub}
          h1={h1}
          lead={lead ? LEAD : undefined}
          body={body}
          foot={foot}
          photos={photos}
          drift={drift}
          name={S.name}
        />
      );
    return (
      <FlowShell
        {...p}
        // the session line takes the subtitle's place; the studio line moves under the times
        sub={line && p.at === 1 ? undefined : p.sub}
        tag={slug === "consultation" && p.at === 1 ? "Consultation · 15 min" : undefined}
        h1={h1}
        lead={lead ? LEAD : undefined}
        body={body}
        sum={[["Session", priceLabel(S)], ...p.sum]}
        photo={S.photo}
        name={S.name}
        over
        includes={p.at === 1 ? includesList(S) : undefined}
        foot={foot}
        {...instead}
      />
    );
  };
  if (!S.cal) return <OnRequest key={slug} slug={slug} shell={shell} />;
  const cal = S.cal;
  const times = (shell: Shell, answers?: Answers) => (
    <BookTimes
      key={slug}
      path={cal}
      title={`Pick a time for ${S.name}`}
      skin={{ shell, name: S.name, from: S.from, includes: S.includes, turnaround: S.turnaround, answers, wall: !!photos }}
      startView={startView ?? callView}
    />
  );
  return asks(slug) ? <CallQuestions h1={h1} photo={S.photo} shell={shell} times={times} /> : times(shell);
}

/* A session tab was picked: the next booking page is the same visit, and
   keeps the J and G that fill instead of the cover again. Set only when the
   pick opens another page, which reads the flag once and clears it. */
let tabbed = false;
function markTab(x: SessionSlug) {
  tabbed = location.pathname !== `/book/${x}`;
  keyed = null;
}
/** The tab just picked was picked by key: its page's tiles take the focus. */
function markKeyed(x: SessionSlug) {
  if (tabbed) keyed = x;
}

/* Cards to calendar. The cards (the old page's picture) fade out over 250 as this page fades in over 400, both from
   the trip's first frame, as v3.css always asked. They did not: nothing outside the page changes between the two steps,
   so React hides the root's pictures for the trip (a zero-length animation on `::view-transition-group(root)`), the cards
   were cut as it began and this page came up from nothing: one black frame. That animation is cancelled here, and the
   fade is the picture's own (`mp-in`, v3.css), so only the slide is left to this script. The step's own entrance
   (`pk-step`) is for a step that mounts in place and is dropped: with the page fading too, the two multiplied. */
function stepIn(el: HTMLElement) {
  el.querySelector(".f-body")
    ?.getAnimations()
    .forEach((a) => a.cancel());
  const slide = (fade: boolean) =>
    void el.animate(
      [
        { opacity: fade ? 0 : 1, translate: "7vw 0" },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: 400, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
    );
  const trip = (document as Document & { activeViewTransition?: { ready: Promise<void> } | null }).activeViewTransition;
  // No trip (a browser without view transitions): the page fades itself in, as before.
  if (!trip) return slide(true);
  trip.ready.then(
    () => {
      for (const a of document.getAnimations())
        if ((a.effect as KeyframeEffect | null)?.pseudoElement === "::view-transition-group(root)") a.cancel();
      slide(false);
      /* Phone: the step's cover lands after the picture is taken (iPhone, about 185ms) and cut in on one frame.
         It waits for its photo, then fades, as it did when the whole page faded. */
      const ph = matchMedia("(max-width:800px)").matches ? el.querySelector<HTMLElement>(".f-photo .ph") : null;
      const im = ph?.querySelector("img");
      if (!ph || !im) return;
      ph.style.opacity = "0";
      im.decode()
        .catch(() => {})
        .then(() => {
          ph.style.opacity = "";
          ph.animate({ opacity: [0, 1] }, { duration: 400, easing: "ease-out" });
        });
    },
    () => slide(true),
  );
}

export function SessionBook({ slug }: { slug: SessionSlug }) {
  // the tab flag as read for this slug: a ref, since React's dev double effect would read it twice
  const fromTab = React.useRef<{ slug: SessionSlug; tab: boolean } | null>(null);
  const page = React.useRef<HTMLElement>(null);
  // The cover and the early request for the times are for a page that opens on its calendar: only the calendar lifts the cover.
  const cal = asks(slug) ? undefined : SESSIONS[slug].cal;
  const waits = !!cal;
  /* Reached by a move inside the site (the header's Book a session), the
     cover's script never runs: React runs no script it inserts. So it goes
     up here too, before the page paints; on a full load the script has put
     it up already and this does nothing. */
  React.useLayoutEffect(() => {
    if (fromTab.current?.slug !== slug) {
      /* Reached from a package card (`data-nav-step`, page-transition.tsx): the page comes in from
         the right as the cards leave to the left, and no cover goes up over it. By script, since the root attribute
         is gone before a CSS animation keyed on it would end. */
      const step = "navStep" in document.documentElement.dataset;
      fromTab.current = { slug, tab: tabbed || step };
      tabbed = false;
      if (step && page.current && !matchMedia("(prefers-reduced-motion: reduce)").matches) stepIn(page.current);
    }
    if (waits && !fromTab.current.tab && !rollOn()) mountCover();
  }, [slug, waits]);
  // the script only in the server's markup: rendered on a move inside the site it would never run, and React warns
  const fromServer = React.useSyncExternalStore(
    noSubscribe,
    () => false,
    () => true,
  );
  return (
    <div className="v3 contents">
      <section ref={page} className="v3page bk" id="p-flow">
        <BookFlow slug={slug} h1 lead />
      </section>
      <PageFoot bare />
      {/* the booking wait, up before the page paints: the dates roll in (roll-in.tsx), or the cover (jg-cover.ts) without the Month picker or with `?loader`; only where there is a calendar to wait for; after the page, so the calendar's box is there to cover. The times are asked for first, before the bundle (early-slots.ts) */}
      {fromServer && cal ? <script dangerouslySetInnerHTML={{ __html: earlySlotsScript(cal) }} /> : null}
      {fromServer && cal ? <script dangerouslySetInnerHTML={{ __html: `if(${ROLL_IF}){${ROLL_IN}}else{${JG_COVER}}` }} /> : null}
    </div>
  );
}

/* Weddings: Date, Shoot, You, Sent. Nothing is booked; the request is an
   enquiry and the date is confirmed with a quote. */

/* Client only: the page is prerendered, so a date baked in at build time
   no longer matches the visitor's today and hydration fails. */
function OnRequest(props: { slug: SessionSlug; shell: Shell }) {
  const stamp = React.useSyncExternalStore(
    noSubscribe,
    () => new Date().toDateString(),
    () => "",
  );
  if (stamp) return <OnRequestFlow {...props} stamp={stamp} />;
  // on the server and until hydration: the same first step without its calendar, so the page is not empty before JS
  return props.shell({
    steps: ["Date", "Shoot", "You", "Sent"],
    at: 1,
    head: props.slug === "weddings" ? "Pick a date" : "Book a session",
    sub: "My studio is in San Jose, and I travel across the Bay Area.",
    body: <p className="lbl mute">{SESSIONS[props.slug].name} is on request. Pick a preferred date and I’ll confirm it with a quote.</p>,
    sum: [],
  });
}

function OnRequestFlow({ slug, shell, stamp }: { slug: SessionSlug; shell: Shell; stamp: string }) {
  const S = SESSIONS[slug];
  const { state, pending, sent, st, send, ts } = useEnquiry();
  const today = React.useMemo(() => new Date(stamp), [stamp]);
  const [k, setK] = React.useState(1);
  const [view, setView] = React.useState<"week" | "month">("week");
  const [day, setDay] = React.useState(() => new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1));
  const [anchor, setAnchor] = React.useState(day);
  const [where, setWhere] = React.useState<"studio" | "location">(slug === "weddings" ? "location" : "studio");
  const [v, setV] = React.useState({ idea: "", name: "", email: "", phone: "", note: "" });
  const [err, setErr] = React.useState<Record<string, string>>({});
  const f = (key: keyof typeof v) => ({ k: key, value: v[key], err: err[key], onChange: (x: string) => setV({ ...v, [key]: x }) });
  const at = sent ? 4 : k;
  React.useEffect(() => {
    if (sent) scrollTo(0, 0);
  }, [sent]);
  const go = (n: number) => {
    setK(n);
    scrollTo(0, 0);
  };
  const place = where === "studio" ? "Studio in San Jose" : "On location";
  const sum: [string, React.ReactNode][] = [
    ["Date", weekdayDateLabel(day)],
    ...(LENGTH[slug] ? [["Length", duration(LENGTH[slug])] as [string, string]] : []),
  ];
  const monday = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  const canBack =
    view === "week"
      ? +monday(anchor) > +monday(today)
      : anchor.getFullYear() * 12 + anchor.getMonth() > today.getFullYear() * 12 + today.getMonth();
  const steps = ["Date", "Shoot", "You", "Sent"];

  let parts: Omit<Parameters<Shell>[0], "steps" | "at" | "sum">;
  if (at === 1) {
    parts = {
      head: slug === "weddings" ? "Pick a date" : "Book a session",
      sub: "My studio is in San Jose, and I travel across the Bay Area.",
      body: (
        <>
          <Calendar
            view={view}
            setView={(x) => {
              setView(x);
              setAnchor(day);
            }}
            anchor={anchor}
            shift={(dir) => {
              const d = new Date(anchor);
              if (view === "week") d.setDate(d.getDate() + 7 * dir);
              else d.setMonth(d.getMonth() + dir, 1);
              setAnchor(d);
            }}
            canBack={canBack}
            picked={localDayKey(day)}
            tag={(d) => (d > today ? "Open" : null)}
            onPick={setDay}
          />
          <p className="lbl mute">{S.name} is on request. Pick a preferred date and I’ll confirm it with a quote.</p>
        </>
      ),
      bar: (
        <button type="button" className="btn fill" onClick={() => go(2)}>
          Continue
        </button>
      ),
    };
  } else if (at === 2) {
    parts = {
      head: "Your shoot",
      sub: "Tell me what you have in mind and I’ll send a quote.",
      body: (
        <>
          <div className="fld" role="group" aria-label="Where">
            <span className="lbl mute">Where</span>
            <div className="times lbl" style={{ gridTemplateColumns: "1fr 1fr" }}>
              {(["studio", "location"] as const).map((x) => (
                <button key={x} type="button" className="opt" aria-pressed={x === where} onClick={() => setWhere(x)}>
                  {x === "studio" ? "Studio in San Jose" : "On location"}
                </button>
              ))}
            </div>
          </div>
          <Field label="What you have in mind" area {...f("idea")} />
        </>
      ),
      bar: (
        <>
          <button type="button" className="btn" onClick={() => go(1)}>
            Back
          </button>
          <button type="button" className="btn fill" onClick={() => go(3)}>
            Continue
          </button>
        </>
      ),
    };
  } else if (at === 3) {
    parts = {
      head: "About you",
      sub: "I reply to this email.",
      body: (
        <>
          <Field label="Name" ac="name" req {...f("name")} />
          <Field label="Email" type="email" ac="email" req {...f("email")} onBlur={emailBlur(v.email, setErr)} />
          <Field label="Phone" type="tel" ac="tel" {...f("phone")} />
          <Field label="Anything I should know" {...f("note")} />
          <Failed state={state} />
        </>
      ),
      bar: (
        <>
          <button type="button" className="btn" onClick={() => go(2)}>
            Back
          </button>
          <SendButton st={st} pending={pending} ts={ts}>
            Send request
          </SendButton>
        </>
      ),
    };
  } else {
    parts = {
      ok: "Sent",
      head: "Sent.",
      sub: "I’ll reply with a quote.",
      body: (
        <div className="done-lines">
          {[
            `${S.name}, around ${weekdayDateLabel(day)}${where === "studio" ? ", in the San Jose studio." : ", on location."}`,
            "A copy of your request is in your inbox.",
            "Nothing is charged until you accept the quote.",
          ].map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      ),
      bar: (
        <Link className="btn fill" href="/portfolio">
          See the work
        </Link>
      ),
    };
  }

  /* The enquiry needs a message; the date stands in when nothing is written. */
  const message =
    [v.idea.trim(), v.phone.trim() && `Phone: ${v.phone.trim()}`, v.note.trim()].filter(Boolean).join("\n\n") ||
    `${S.name}, preferred date ${weekdayDateLabel(day)}.`;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const no: Record<string, string> = {};
        if (!v.name.trim()) no.name = "Add your name";
        const mail = emailProblem(v.email);
        if (mail) no.email = mail;
        setErr(no);
        if (Object.keys(no).length) return e.currentTarget.querySelector<HTMLElement>(`#f-${Object.keys(no)[0]}`)?.focus();
        send(e.currentTarget);
      }}
    >
      <Hidden type={S.type ?? "session"} detail={`${weekdayDateLabel(day)} · ${place}`} />
      <input type="hidden" name="session" value={S.name} />
      <input type="hidden" name="message" value={message} />
      {shell({ steps, at, sum, ...parts })}
    </form>
  );
}

/** "Schedule a call" on Inquire: the consultation as a card over the page.
    Out of the photo card's markup (its light type), in a `.v3` of its own. */
export function CallDialog() {
  const dlg = React.useRef<HTMLDialogElement>(null);
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    if (open) dlg.current?.showModal();
  }, [open]);
  return (
    <>
      <Link
        className="btn fill"
        href="/book/consultation"
        onClick={(e) => {
          e.preventDefault();
          setOpen(true);
        }}
      >
        Schedule a call
      </Link>
      {open
        ? createPortal(
            <div className="v3 contents">
              <dialog
                ref={dlg}
                className="calldlg"
                aria-label="Book a consultation"
                onClose={() => setOpen(false)}
                onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
              >
                <div className="dlg-x">
                  <button type="button" aria-label="Close" onClick={() => dlg.current?.close()}>
                    <Icon name="close" size={20} />
                  </button>
                </div>
                {/* No tiles and no ways out over the page that already is Inquire (booking mock, call dialog B). */}
                <BookFlow slug="consultation" tabs={false} />
              </dialog>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
