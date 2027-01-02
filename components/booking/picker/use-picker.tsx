"use client";

import * as React from "react";
import { takeYou } from "@/lib/booking/handoff";
import type { DepositBody } from "@/components/booking/deposit-step";
import { ORB_ROUND } from "@/components/effects/orb";
import { TZ } from "@/lib/time-zone";
import { track } from "@/lib/analytics/track";
import {
  e164,
  fromIso,
  minutesOf,
  PHONE_BAD,
  STEP_AT,
  WHERE,
  type PickedTime,
  type Step,
  type StepsSkin,
} from "@/components/booking/picker/parts";
import { takesDeposit } from "@/lib/leads/deposit-terms";
import {
  minutesOfExtra,
  atClient,
  offersOf,
  PAIR_WORD,
  PAIRS,
  pairOf,
  parseExtras,
  writeExtras,
  type ExtraKey,
  type Extras,
} from "@/lib/booking/extras";
import { byCodeUnit } from "@/lib/utils";
import { clockHere } from "@/components/booking/picker/dates";
import { forgetTimes, useSlots } from "@/components/booking/picker/use-slots";
import { usePickerDays } from "@/components/booking/picker/use-days";
import { warmGsap } from "@/lib/motion/gsap-lazy";
import { postJson } from "@/lib/http";
import { sourceField } from "@/lib/analytics/source";
import { useTurnstile } from "@/components/turnstile";
import { abandonOn, useAbandon } from "@/components/booking/picker/use-abandon";

/* ── the time picker ──────────────────────────────────────────────
 * The open times, in two plain steps: a day, then a time. Days
 * are cards (a week, or the month) with how open each is; the open times
 * of the day picked are buttons, and the one picked is the large number.
 * Julian: the ruler of ticks was too minimal to read at a glance.
 *
 * It reads and books through the site's own engine (`/api/slots`,
 * `/api/book`). If the times do not come, `fallback` is shown: Try again,
 * Inquire and the address (`components/booking/book-times.tsx`).
 * ─────────────────────────────────────────────────────────────── */

export type Props = {
  /** "username/event-slug" */
  path: string;
  title: string;
  className?: string;
  fallback: React.ReactNode;
  /** JG V3: the booking as the master's stepper, inside the page's shell. */
  skin?: StepsSkin;
  /** A time picked and confirmed: handed here instead of opening the form (a reschedule). */
  onPicked?: (start: string) => void;
  /** The days the card opens on: the month unless asked (the home opens on the week). */
  startView?: "week" | "month";
  /** A mini session (`/api/minis`): paid in full at `price` dollars, at its fixed `place`. */
  full?: Full;
  /** A booking with its longer extra, being moved: its minutes, the extra in. */
  long?: number;
};
/** Who booked, for the booked screen. `id`: the booking, once it is made. */
export type Booked = { name: string; email: string; where: string; phone: string; via: string; id?: string };
/** A mini session's terms, as `/api/minis` answers them. */
export type Full = { price: number; place: string };

/* The picker's state, times and motion; the cards below only draw it. */
export function usePicker({ path, title, className, skin, onPicked, startView, full, long }: Props): Picker {
  const [username, slug] = path.split("/");
  /* `own`: the visitor's zone, sent with a booking as before. `tz`: the zone the times are listed in. A shoot in
     person happens in San Jose, so its times list in Pacific; a call lists in the visitor's own (review F1). */
  const [own] = React.useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || TZ);
  const tz = full || takesDeposit(slug) ? TZ : own;
  const [here, setHere] = React.useState(clockHere);
  React.useEffect(() => {
    const t = setInterval(() => setHere(clockHere()), 15000);
    return () => clearInterval(t);
  }, []);
  const { length, needsWhere, session, days: every, tight, state, paid, load } = useSlots(username, slug, tz, !!full, long);
  const [opt, setOpt] = React.useState("");
  const [added, setAdded] = React.useState<Extras>({});
  /* "Book both" on /model-digitals links here with `?add=editorial` (`?add=modeltest` for a model test): on from the first step. */
  React.useEffect(() => {
    const asked = new URLSearchParams(location.search).get("add");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is the browser's: the server draws none
    if (pairOf(slug, asked)) setAdded(parseExtras(slug, asked));
  }, [slug]);
  /* Portraits or a model test on: only the times with room for the longer visit, so changing the time never drops them.
     Every time when none has room. */
  const pair = PAIRS.find((k) => added[k]);
  const days = React.useMemo(() => {
    if (!pair || !every || !tight?.length) return every;
    const no = new Set(tight);
    const room = Object.fromEntries(Object.entries(every).map(([d, l]) => [d, l.filter((x) => !no.has(x))]));
    return Object.values(room).some((l) => l.length) ? room : every;
  }, [pair, every, tight]);
  /* Who booked, for the page that follows; `via` is video (its Meet link) or phone. */
  const [booked, setBooked] = React.useState<Booked>({ name: "", email: "", where: "", phone: "", via: "" });
  /* The picker is not drawn while held: the effects that measure it
     re-run on `held`, or they ran on nothing and the week never fitted. */
  const [held, setHeld] = React.useState(true);
  const {
    view,
    setView,
    anchor,
    setAnchor,
    pick,
    setPick,
    chosen,
    setChosen,
    choose,
    today,
    week,
    month,
    shift,
    mstep,
    setMstep,
    switchView,
    atStart,
  } = usePickerDays(days, startView);
  /* An extra that adds time only where the time after is free. Picked, then the time changed to one without room: it is left
     out, and is back if the time is. The backdrop only at the client's own place. */
  const offers = offersOf(slug).filter((k) => (k !== "backdrop" || atClient(opt)) && (!minutesOfExtra(k) || (!!tight && !!pick && !tight.includes(pick.start))));
  const extras = writeExtras(slug, Object.fromEntries(offers.map((k) => [k, added[k]])));
  const [step, setStep] = React.useState<Step>("pick");
  const [deposit, setDeposit] = React.useState<DepositBody | null>(null);
  // the browser's Back only lands on a step there is something for
  const backTo = useStepHistory(step, setStep, (to) => (to === "pay" ? !!deposit : to === "form" ? chosen === "time" : true));
  /* JG V3: references picked on the details step, sent with the deposit. */
  const [refs, setRefs] = React.useState<FormData | null>(null);
  /* What was typed, put back when the deposit step goes back to the form. */
  const typed = React.useRef<Record<string, string>>({});
  // Left on the details step with an email typed: one beacon, so the lead desk keeps it (`use-abandon.ts`).
  useAbandon(abandonOn(step, paid, !!skin, !!onPicked, !!full), slug, pick ? new Date(pick.start).toISOString() : undefined, typed, extras);
  const [error, setError] = React.useState("");
  /* Julian: Confirm's words turn into the orbs, then a check, before the
     form opens. */
  const [ok, setOk] = React.useState<"" | "spin" | "tick">("");
  /* A reschedule takes the time here; read at the tick, so a parent drawn again never restarts it. */
  const handOff = React.useRef<(() => void) | null>(null);
  React.useEffect(() => {
    handOff.current = onPicked && pick ? () => onPicked(new Date(pick.start).toISOString()) : null;
  });
  /* Nothing is waited on here, so the orbs and the check in 1.05s
     (owner pick, do not tune). */
  React.useEffect(() => {
    if (!ok) return;
    const t = window.setTimeout(
      () => {
        if (ok === "spin") return setOk("tick");
        setOk("");
        if (handOff.current) handOff.current();
        else setStep("form");
      },
      ok === "spin" ? 450 : 600,
    );
    return () => window.clearTimeout(t);
  }, [ok]);

  React.useEffect(() => {
    void load();
  }, [load]);

  /* The booking funnel of /admin's Traffic tab: a paid session's times shown, then the step it reaches. A reschedule
     (`onPicked`) and the free call are not bookings; each step counts once per page view (`lib/analytics/track.ts`). */
  const counted = paid && !onPicked;
  React.useEffect(() => {
    if (!counted) return;
    if (state === "ready") track("book", slug);
    if (step === "form") track("time", slug);
    if (step === "pay") track("pay", slug);
    if (step === "done") track("paid", slug);
  }, [counted, state, step, slug]);

  const open = (date: string) => new Set((days?.[date] ?? []).map((s) => minutesOf(s)));

  /* First open day and time, once there are any. */
  React.useEffect(() => {
    if (state !== "ready" || !days || pick) return;
    const date = Object.keys(days)
      .filter((d) => days[d].length)
      .sort(byCodeUnit)[0];
    if (!date) return;
    const s = days[date][0];
    setPick({ date, min: minutesOf(s), start: s });
    setAnchor(fromIso(date));
  }, [state, days, pick, setPick, setAnchor]);

  /* The time picked went (taken while the form was filled in, and the
     times loaded again): the day stays, the time is to pick again. */
  React.useEffect(() => {
    if (!pick || chosen !== "time" || !days) return;
    if (!days[pick.date]?.some((x) => minutesOf(x) === pick.min)) {
      setChosen("day");
    }
  }, [days, pick, chosen, setChosen]);

  /* Both looks move with GSAP (each card's own layout hook): it loads once the picker mounts. */
  React.useEffect(warmGsap, []);

  /* The two looks book alike but for two things: the stepper's phone is
     optional, and only the editorial card's orb has a moment to wait for. */
  const phoneOptional = !!skin;
  const orbMoment = !skin;

  const ts = useTurnstile();
  const book = async (form: FormData, button?: HTMLElement | null) => {
    if (!pick) return;
    const f = readBookingForm(form, slug);
    typed.current = f.typed;
    setStep("sending");
    setError("");
    const began = Date.now();
    // JG V3: the phone is optional; one typed has to be a number.
    if (!f.phone && (!phoneOptional || f.phoneRaw)) {
      setError(PHONE_BAD);
      setStep("form");
      return;
    }
    const start = new Date(pick.start).toISOString();
    const extra = { ...(f.notes ? { notes: f.notes } : {}), ...(needsWhere ? { where: f.where } : {}) };
    if (paid) {
      setBooked({ name: f.firstName, email: f.email.trim(), where: f.where, phone: f.phone, via: "" });
      setDeposit({
        slug,
        start,
        timeZone: own,
        name: f.name,
        email: f.email,
        phone: f.phone,
        ...extra,
        ...(extras ? { extras } : {}),
        ...sourceField(),
        session,
      });
      setRefs(f.refs);
      setStep("pay");
      return;
    }
    /* Development only: `?sim=ok` books nothing, to see the page after. */
    let link = "";
    let id: string | undefined;
    const sim = process.env.NODE_ENV !== "production" && new URLSearchParams(location.search).get("sim") === "ok";
    /* Back to the form with a line on why: the route's refusal when there is one, else the general one. */
    const failed = (r?: { status: number; error?: string; code?: string }) => {
      let why = "That did not go through. Try again, or write to hello@juliangigola.com.";
      if (r?.code === "taken") why = "That time was just taken. Pick another.";
      // 429 and 503 carry the route's own words ("Too many tries. Wait a minute.", `app/api/book`).
      else if ((r?.status === 429 || r?.status === 503) && r.error) why = r.error;
      setError(why);
      setStep("form");
      void load(true);
    };
    try {
      // Turnstile: unseen unless Cloudflare wants a tap, then the button opens into its panel.
      const c = await ts.token(button ?? null);
      if (c.cancel) {
        setStep("form");
        return;
      }
      if (!sim) {
        const r = await postJson<{ id?: string; where?: string }>("/api/book", {
          ...(c.token ? { turnstile: c.token } : {}),
          slug,
          start,
          timeZone: own,
          name: f.name,
          email: f.email,
          phone: f.phone,
          via: f.via,
          ...extra,
          ...(skin?.answers ? { answers: skin.answers } : {}),
          ...sourceField(),
        });
        ts.reset();
        if (!r.ok) {
          failed(r);
          return;
        }
        link = r.data?.where ?? "";
        id = r.data?.id;
      }
      // a call has no place: `where` is its Meet link, or empty when Google made none
      setBooked({ name: f.firstName, email: f.email.trim(), where: link, phone: f.phone, via: f.via, id: sim ? "sim" : id });
      /* The orbs get their moment even when the server answers at once, then
         turn into the check, which is shown before the page that follows. */
      if (orbMoment) {
        await new Promise((go) => setTimeout(go, Math.max(0, ORB_ROUND.solving - (Date.now() - began))));
        setStep("check");
        await new Promise((go) => setTimeout(go, 1500));
      }
      // The time is taken now: the next picker asks again.
      forgetTimes(username, slug, tz);
      setStep("done");
    } catch {
      failed();
    }
  };

  /* What was typed, put back in a form drawn again. */
  /* Stable, so a form drawn again for its error lines keeps what is in it. Hidden and file inputs are the
     components' own (a file input refuses a typed value). */
  const refill = React.useCallback((f: HTMLFormElement | null) => {
    if (!f) return;
    // the planner on /contact hands over the name and email (lib/booking/handoff.ts)
    typed.current = { ...takeYou(), ...typed.current };
    for (const [k, v] of Object.entries(typed.current)) {
      const el = f.elements.namedItem(k);
      if ((el instanceof HTMLInputElement && !["radio", "file", "hidden"].includes(el.type)) || el instanceof HTMLTextAreaElement)
        el.value = v;
    }
  }, []);
  /* Kept as it is typed, so either Back (the step's own or the browser's) finds it again (review F2). */
  const keep = React.useCallback((f: HTMLFormElement) => {
    typed.current = typedOf(new FormData(f));
  }, []);
  return {
    title,
    className,
    skin,
    full,
    username,
    slug,
    tz,
    here,
    length,
    needsWhere,
    session,
    days,
    state,
    paid,
    load,
    held,
    unhold: () => setHeld(false),
    view,
    setView,
    anchor,
    setAnchor,
    pick,
    chosen,
    setChosen,
    choose,
    today,
    week,
    month,
    shift,
    mstep,
    setMstep,
    switchView,
    atStart,
    opt,
    // another place takes the backdrop off for good: back at theirs, its price never returns unasked
    setOpt: (label) => {
      setOpt(label);
      if (!atClient(label)) setAdded((x) => ({ ...x, backdrop: false }));
    },
    offers,
    extras,
    noRoom: pair && pick && !offers.includes(pair) ? PAIR_WORD[pair] : "",
    // Portraits or a model test, never both: picking one puts the other back
    setExtra: (k, on) =>
      setAdded((x) => ({
        ...x,
        ...(on && (PAIRS as readonly ExtraKey[]).includes(k) ? Object.fromEntries(PAIRS.map((p) => [p, false])) : {}),
        [k]: on,
      })),
    booked,
    setBooked,
    step,
    setStep,
    deposit,
    refs,
    error,
    ok,
    setOk,
    open,
    book,
    ts,
    refill,
    keep,
    backTo,
  };
}

/** A form's typed text, its files left out. */
const typedOf = (form: FormData) => Object.fromEntries([...form].filter((e): e is [string, string] => typeof e[1] === "string"));

/** The history entry a booking step adds: `bk` names the step, `bf` the picker that added it (state only, no URL, so a
    reload starts on the times). An entry left by an earlier picker (before a reload, or a visit back) counts as none. */
type Mark = { bk?: Step; bf?: string };
const markOf = (state: unknown, id: string) => ((state as Mark | null)?.bf === id ? (state as Mark).bk : undefined);

/* One history entry per step forward (You, Deposit), so the browser's Back steps back inside the flow and a phone's
   swipe back does too (review F2). The step's own Back takes the same entries back, so the two never drift apart.
   The entries carry the router's own state (`__NA`), as the frame viewer's do, so Next restores the same page. */
export function useStepHistory(step: Step, setStep: (s: Step) => void, can: (to: Step) => boolean) {
  const [id] = React.useState(() => Math.random().toString(36).slice(2));
  const was = React.useRef(step);
  const popped = React.useRef(false);
  const pushed = React.useRef(false);
  const allow = React.useRef(can);
  const now = React.useRef(step);
  React.useEffect(() => {
    allow.current = can;
  });
  React.useEffect(() => {
    now.current = step;
    const from = was.current;
    was.current = step;
    if (popped.current) return void (popped.current = false);
    if ((step === "form" || step === "pay") && STEP_AT[step] > STEP_AT[from]) {
      history.pushState({ ...history.state, bk: step, bf: id }, "");
      pushed.current = true;
    }
    // Booked: the steps' entries go, so Back leaves the page at once (the pops land on "done" and change nothing)
    const bk = markOf(history.state, id);
    if (step === "done" && bk) history.go(-STEP_AT[bk]);
  }, [step, id]);
  React.useEffect(() => {
    const pop = (e: PopStateEvent) => {
      const at = now.current;
      // booked is final; a send or a check under way finishes first
      if (at === "done" || at === "sending" || at === "check") return;
      const bk = markOf(e.state, id);
      const to: Step = bk === "form" || bk === "pay" ? bk : "pick";
      if (to === at || !allow.current(to)) return;
      popped.current = true;
      setStep(to);
    };
    addEventListener("popstate", pop);
    const path = location.pathname;
    return () => {
      removeEventListener("popstate", pop);
      /* Gone with its entries still on top (the home's rows swap the flow, the call's dialog closes): take them back,
         or the host page's Back would step through dead ones. After the commit, so a move to another page (its entry
         pushed by then) is never undone. */
      if (!pushed.current) return;
      setTimeout(() => {
        const bk = markOf(history.state, id);
        if (bk && location.pathname === path) history.go(-STEP_AT[bk]);
      });
    };
  }, [setStep, id]);
  /** Back to an earlier step: through the entries this flow added when they are on top, else in place. */
  const backTo = (to: Step) => {
    const bk = markOf(history.state, id);
    const n = STEP_AT[step] - STEP_AT[to];
    if (n > 0 && bk && STEP_AT[bk] === STEP_AT[step]) history.go(-n);
    else setStep(to);
  };
  return backTo;
}

/** A booking form as `book` reads it, both looks: JG V3 asks one Name, the editorial card first and last; the
    stepper's references ride along for a deposit. */
export function readBookingForm(form: FormData, slug: string) {
  const typed = typedOf(form);
  const opts = WHERE[slug];
  const picked = opts?.length === 1 ? opts[0][0] : String(form.get("opt") || "");
  const asked = opts?.find(([label]) => label === picked)?.[1];
  const where = opts
    ? [picked, asked ? String(form.get("detail") || "").trim() : ""].filter(Boolean).join(": ")
    : String(form.get("where") || "").trim();
  const phoneRaw = String(form.get("phone") || "").trim();
  const name = String(form.get("name") ?? `${String(form.get("first")).trim()} ${String(form.get("last")).trim()}`).trim();
  const refs = new FormData();
  form.getAll("refs").forEach((f) => f instanceof File && f.size && refs.append("refs", f));
  if (form.get("picks")) refs.append("picks", String(form.get("picks")));
  return {
    typed,
    where,
    phoneRaw,
    phone: e164(phoneRaw),
    notes: String(form.get("notes") || "").trim(),
    name,
    firstName: name.split(/\s+/)[0],
    /** As typed: the request sends it so, the page after shows it trimmed. */
    email: String(form.get("email")),
    // A call (editorial): by video on its Meet link, or I ring the number.
    via: String(form.get("via") || ""),
    refs: refs.has("refs") || refs.has("picks") ? refs : null,
  };
}

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;
type Slots = ReturnType<typeof useSlots>;
type Days = ReturnType<typeof usePickerDays>;
/** What the picker hands its cards: the booking's data and actions. Each card keeps its own layout (`usePickerLayout`
    in the editorial card, `useStepsLayout` beside the stepper). */
export type Picker = Pick<Props, "title" | "className" | "skin" | "full"> &
  /* the times as loaded */
  Pick<Slots, "length" | "needsWhere" | "session" | "days" | "state" | "paid" | "load"> &
  /* the days on show and the pick */
  Pick<
    Days,
    | "view"
    | "setView"
    | "anchor"
    | "setAnchor"
    | "pick"
    | "chosen"
    | "setChosen"
    | "choose"
    | "today"
    | "week"
    | "month"
    | "shift"
    | "mstep"
    | "setMstep"
    | "switchView"
    | "atStart"
  > & {
    username: string;
    slug: string;
    tz: string;
    here: ReturnType<typeof clockHere>;
    /** True until J and G let go; `unhold` is theirs to call. */
    held: boolean;
    unhold: () => void;
    /* the steps and the form */
    opt: string;
    setOpt: (label: string) => void;
    /** The extras open to the time picked, and those picked as text (`lib/booking/extras.ts`). */
    offers: ExtraKey[];
    extras: string;
    /** Portraits asked for ("Book both") at a time without room for them. */
    /** The added session no open time has room for ("portraits"), or "". */
    noRoom: string;
    setExtra: (k: ExtraKey, on: boolean) => void;
    booked: Booked;
    setBooked: Setter<Booked>;
    step: Step;
    setStep: Setter<Step>;
    deposit: DepositBody | null;
    refs: FormData | null;
    error: string;
    ok: "" | "spin" | "tick";
    setOk: Setter<"" | "spin" | "tick">;
    open: (date: string) => Set<number>;
    book: (form: FormData, button?: HTMLElement | null) => Promise<void>;
    ts: ReturnType<typeof useTurnstile>;
    refill: (f: HTMLFormElement | null) => void;
    keep: (f: HTMLFormElement) => void;
    backTo: (to: Step) => void;
  };

/** What a card draws from: the picker, with a time on show. */
export type CardCtx = Omit<Picker, "pick" | "days"> & {
  pick: PickedTime;
  days: Record<string, string[]>;
  t: string;
  ap: string;
  until: string;
  date: Date;
  sum: string;
};
