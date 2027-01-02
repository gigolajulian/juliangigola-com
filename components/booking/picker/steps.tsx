"use client";

import * as React from "react";
import Link from "next/link";
import { atClient, atStudio, depositWith, extraLines, extraMinutes, extrasTotal, extraWords, pairOf, parseExtras } from "@/lib/booking/extras";
import { ExtrasPicker } from "@/components/booking/picker/extras-picker";
import { cn, emailProblem } from "@/lib/utils";
import { FoundMe } from "@/components/booking/found-me";
import { DepositStep, LEFT_ROW } from "@/components/booking/deposit-step";
import { ReferencePicks } from "@/components/reference-picks";
import { Calendar, rove } from "@/components/booking/flow";
import { weekdayDateLabel, localDayKey, weekCells } from "@/components/booking/picker/dates";
import { Waitlist, waitsFor } from "@/components/booking/waitlist";
import { DEPOSIT_POLICY, duration, MINI_POLICY } from "@/lib/booking/rules";
import { takesDeposit } from "@/lib/leads/deposit-terms";
import { clockLabel } from "@/lib/booking/clock";
import { emailBlur, type Shell } from "@/components/enquiry/flow";
import { Icon } from "@/components/site/icon";
import {
  AHEAD,
  e164,
  fromIso,
  minutesOf,
  LIGHTS_NOTE,
  PHONE_BAD,
  STUDIO_NOTE,
  STEP_AT,
  WHERE,
  clock,
  clockIn,
  zoneAbbr,
  type PickedTime,
  type Step,
  type StepsSkin,
} from "@/components/booking/picker/parts";
import type { CardCtx, Full } from "@/components/booking/picker/use-picker";
import { forgetTimes } from "@/components/booking/picker/use-slots";
import { SkyTimes, SkyWeather } from "@/components/booking/picker/sky-times";
import { skyOn } from "@/lib/flags/sky-flag";
import { daypickOn } from "@/lib/flags/daypick";
import { rollOn } from "@/components/booking/picker/roll-in";
import { DayPicker, SessionHead, SessionLine, type Shown } from "@/components/booking/picker/day-picker";
import { hourLabel, longDay, pickLabel } from "@/components/booking/picker/day-grid";
import { partOf, pacific, sunsetLabel, skyColors } from "@/lib/booking/sky";
import { SETUP_NOTE, TRAVEL_FAR, TRAVEL_MILES, TRAVEL_NEAR, TRAVEL_NOTE, TRAVEL_ROWS } from "@/lib/booking/travel";
import { DAY_MS } from "@/lib/time-zone";
import { TurnstilePanel } from "@/components/turnstile";

/** The quiet that ends a trackpad flick: events closer than this are still the same push. */
const GESTURE_GAP_MS = 120;

/** The stepper's steps and subtitle, by whether the session takes a deposit. A mini (`full`) is paid in full, at its own place. */
export function stepsCopy(paid: boolean, slug: string, full?: Full) {
  const v3paid = paid || !!full || takesDeposit(slug);
  return {
    v3paid,
    v3steps: full ? ["Time", "You", "Payment", "Booked"] : v3paid ? ["Time", "You", "Deposit", "Booked"] : ["Time", "You", "Booked"],
    // The same subtitle as the picker, so nothing below it jumps when the times arrive.
    v3sub: full
      ? full.place
      : v3paid
        ? "Studio in San Jose. I travel across the Bay Area."
        : "Phone or video call. Bring your dates and references.",
  };
}

/** What a call can be about; the pick goes into the note, so the booking API is unchanged. */
const WHAT = ["Portraits", "Headshots", "Digitals", "Graduation", "Weddings", "Something else"];

/* The stepper's own state and boxes. `BookSteps` is called, not mounted, so
   it has no hooks: the picker calls this beside `usePicker` and hands it over. */
export function useStepsLayout({ step, pick, days }: { step: Step; pick: PickedTime | null; days: Record<string, string[]> | null }) {
  /* Option B's row of times: where a swipe on the big number began, and
     whether the row runs past its edge, which fades it and shows the hint. */
  const swipeX = React.useRef<number | null>(null);
  const wheelGate = React.useRef({ at: -Infinity, owned: false });
  /* A field's one sentence (master `check()`). */
  const [bad, setBad] = React.useState<Record<string, string>>({});
  const [stripEl, stripRef] = React.useState<HTMLDivElement | null>(null);
  const [more, setMore] = React.useState(false);
  const v3root = React.useRef<HTMLDivElement>(null);
  const was = React.useRef(step);
  React.useLayoutEffect(() => {
    const dir = Math.sign(STEP_AT[step] - STEP_AT[was.current]);
    was.current = step;
    // Back to the taller Time step keeps You’s scroll too; FlowShell only sees forward steps.
    const rail = v3root.current?.querySelector<HTMLElement>(".rail,.bw-top");
    if (dir < 0 && rail && rail.getBoundingClientRect().top < 64) rail.scrollIntoView({ block: "start" });
    // The new step's heading takes the focus, so a keyboard or a screen reader starts there, not on <body> (review F15).
    const h = dir ? v3root.current?.querySelector<HTMLElement>(":is(h1,h2)") : null;
    if (h) {
      h.tabIndex = -1;
      h.focus({ preventScroll: true });
    }
  }, [step]);
  /* The time picked kept in view in option B's row, and the fade and hint
     only while times run past its edge. */
  React.useEffect(() => {
    // The row mounts after the times arrive (a state ref, not useRef, so this runs then).
    const ix = stripEl;
    if (!ix) return;
    const on = ix.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (on && (on.offsetLeft < ix.scrollLeft || on.offsetLeft + on.offsetWidth > ix.scrollLeft + ix.clientWidth))
      ix.scrollTo({ left: Math.max(0, on.offsetLeft - on.offsetWidth) });
    const fit = () => setMore(ix.scrollLeft + ix.clientWidth < ix.scrollWidth - 4);
    fit();
    // The row's own box keeps its width as the times grow or the fonts land: watch the buttons too.
    const ro = new ResizeObserver(fit);
    ro.observe(ix);
    for (const b of ix.children) ro.observe(b);
    void document.fonts?.ready.then(fit);
    return () => ro.disconnect();
  }, [stripEl, pick?.date, pick?.min, days, step]);
  /* The call's "What's it for?" pick (booking mock, Your details B): none until one is tapped. */
  const [what, setWhat] = React.useState<string | null>(null);
  /* How a free call is held. Video needs no number, so it is the one picked. */
  const [via, setVia] = React.useState<"Video" | "Phone">("Video");
  // The deposit was a gift code's: the booked screen says so.
  const [gift, setGift] = React.useState<"deposit" | "full" | null>(null);
  /* `day-picker.tsx`: why the time on show is not the hour asked for, said over Continue. */
  const [note, setNote] = React.useState("");
  const [dayPage, setDayPage] = React.useState<Shown>({ month: "", open: false });
  return {
    dayPage,
    setDayPage,
    note,
    setNote,
    swipeX,
    wheelGate,
    bad,
    setBad,
    stripRef,
    more,
    setMore,
    v3root,
    what,
    setWhat,
    via,
    setVia,
    gift,
    setGift,
  };
}

/* The V3 stepper: Time, You, (Deposit), Booked. The same
   times, booking and deposit as the cards; only the look is new. */
export function BookSteps({ c, l }: { c: CardCtx & { skin: StepsSkin }; l: ReturnType<typeof useStepsLayout> }) {
  const {
    skin,
    username,
    slug,
    tz,
    length,
    needsWhere,
    opt,
    setOpt,
    offers,
    noRoom,
    extras,
    setExtra,
    booked,
    setBooked,
    days,
    view,
    setView,
    anchor,
    setAnchor,
    pick,
    chosen,
    step,
    setStep,
    paid,
    deposit,
    refs,
    error,
    load,
    choose,
    today,
    book,
    ts,
    refill,
    keep,
    backTo,
    date,
    full,
  } = c;
  const {
    dayPage,
    setDayPage,
    note,
    setNote,
    swipeX: swipeXRef,
    wheelGate,
    stripRef,
    more,
    setMore,
    v3root,
    bad,
    setBad,
    what,
    setWhat,
    via,
    setVia,
    gift,
    setGift,
  } = l;
  const { v3steps, v3sub } = stepsCopy(paid, slug, full);
  const wall = !!skin.wall;
  // Portraits or a model test on a digitals visit: a second session, so the heading and the hours name both
  const pair = pairOf(slug, extras);
  const both = !!pair;
  // the extra half hour counts once it is picked, from the details on; Portraits or a model test are on from the times
  const long = length + (step === "pick" && !both ? 0 : extraMinutes(slug, extras));
  const end = pick.min + long;
  /** "10 to 11:45 AM", but "11 AM to 12:45 PM". */
  const sameHalf = pick.min < 720 === end < 720;
  const usd = full?.price ?? depositWith(slug, extras);
  const range = `${clockLabel(pick.min)} to ${clockLabel(end)}`;
  // the zone the times are in (Pacific for a shoot in person), on every line that states one (review F1)
  const abbr = zoneAbbr(pick.start, tz);
  const at = step === "done" ? v3steps.length : STEP_AT[step] + 1;
  const rows: [string, React.ReactNode][] = [
    ["Day", weekdayDateLabel(date)],
    ["Time", `${range} ${abbr}`],
    ["Length", duration(long)],
  ];
  const shell = (p: Omit<Parameters<Shell>[0], "steps" | "at" | "sum">) => (
    <div ref={v3root} className="contents">
      {skin.shell({ steps: v3steps, at, sum: rows, ...p })}
    </div>
  );
  const back = (to: typeof step) => (
    <button
      type="button"
      className="btn"
      onClick={() => {
        setBad({});
        backTo(to);
      }}
    >
      Back
    </button>
  );
  if (step === "pay" && deposit) {
    const price = skin.from != null ? `$${skin.from}` : "Quoted";
    const more = extraLines(slug, extras);
    const total = skin.from != null ? skin.from + extrasTotal(slug, extras) : null;
    const away = !!booked.where && !atStudio(booked.where);
    // where the shoot is and what it gets, above the bill (review I3); the place as the done step words it
    const place = full ? full.place.replace(/\.$/, "") : !booked.where || atStudio(booked.where) ? "San Jose studio" : booked.where;
    return (
      <DepositStep
        shell={(p) => shell({ ...p, back: wall ? () => backTo("form") : undefined })}
        wall={
          wall
            ? {
                head: `Hold ${date.toLocaleDateString("en-US", { weekday: "long" })}, ${hourLabel(pick.min)}`,
                sub: `${weekdayDateLabel(date)}, ${range} ${abbr}. ${place}.`,
                extras: extrasTotal(slug, extras),
                total: total ?? undefined,
              }
            : undefined
        }
        head={
          wall ? null : (
            <>
              <div className="fig">
                <b>${usd}</b>
                <span className="lbl mute">
                  Holds {weekdayDateLabel(date)}, {clockLabel(pick.min)} {abbr}
                </span>
              </div>
              <div className="paysum lbl">
                <p>
                  {skin.name} · {duration(length)} · {place}
                </p>
                {skin.includes?.length ? (
                  <p className="mute">
                    {skin.includes
                      .filter((x) => !/^(one hour|\d+ minutes)\b/i.test(x))
                      .slice(0, 2)
                      .join(" · ")}
                  </p>
                ) : null}
              </div>
            </>
          )
        }
        body={deposit}
        refs={refs}
        price={full?.price}
        after="After you pay, I email your confirmation with a link to move or cancel."
        rows={
          full
            ? [
                [`${skin.name}, ${duration(length)}`, `$${usd}`],
                ["Paid in full", `$${usd}`],
              ]
            : [
                [`${skin.name}, ${duration(length)}`, price],
                ...more.map(([what, cost]): [string, string] => [what, `$${cost}`]),
                ...(wall && total != null ? ([["Total", `$${total}`]] as [string, string][]) : []),
                ...(wall ? [] : ([["Deposit today", `$${usd}`]] as [string, string][])),
                [wall ? LEFT_ROW : "Balance after the shoot", total != null ? `$${total - usd}` : "Rest of the quote"],
                ...(!away ? [] : ([[`Travel past ${TRAVEL_MILES} miles`, `Adds $${TRAVEL_NEAR} or $${TRAVEL_FAR}`]] as [string, string][])),
              ]
        }
        onBooked={(o) => {
          forgetTimes(username, slug, tz);
          setGift(o?.gift ?? null);
          setBooked((b) => ({ ...b, id: o?.id }));
          setStep("done");
        }}
        onTaken={() => {
          backTo("pick");
          void load(true);
        }}
        onBack={() => backTo("form")}
      />
    );
  }
  if (step === "done") {
    const studio = !booked.where || atStudio(booked.where);
    const lines = paid
      ? [
          `${weekdayDateLabel(date)}, ${range}, ${duration(long)}.`,
          ...(extras ? [`Extras: ${extraWords(slug, extras).join(", ")}.`] : []),
          studio ? "San Jose studio. I send the address myself, after this confirmation." : `${booked.where}.`,
          full
            ? "Need to move it? Use the link in the confirmation, once, up to 24 hours before."
            : "Need to move it? Use the link in the confirmation, up to 24 hours before.",
          ...(gift === "full"
            ? [
                `Paid with a gift code. ${extras ? `Your extras, $${extrasTotal(slug, extras)}, are due after the shoot.` : "Nothing to pay on the day."}`,
              ]
            : gift
              ? ["Paid with a gift code. No deposit was charged."]
              : []),
        ]
      : [
          `${weekdayDateLabel(date)}, ${range}, ${duration(length)}.`,
          booked.via === "Phone"
            ? `I call ${booked.phone}.`
            : booked.where.startsWith("http")
              ? "Video call. The link is in your confirmation."
              : "Video call. I email you the link before the call.",
          "Need to move it? Reply to the confirmation.",
        ];
    const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
    const s0 = +new Date(pick.start);
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      `UID:${s0}@juliangigola.com`,
      `DTSTAMP:${stamp(s0)}`,
      `DTSTART:${stamp(s0)}`,
      `DTEND:${stamp(s0 + long * 6e4)}`,
      `SUMMARY:${skin.name} with Julian Gigola`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    return shell({
      ok: "Booked",
      head: `${booked.name}, you’re in.`,
      sub: `Your confirmation is on its way to ${booked.email}.`,
      body: (
        <>
          <div className="done-lines">
            {lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
          </div>
          {booked.id ? <FoundMe id={booked.id} /> : null}
        </>
      ),
      bar: (
        <>
          <a className="btn" href={`data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`} download="julian-gigola.ics">
            Add to calendar
          </a>
          <Link className="btn fill" href="/portfolio">
            See the work
          </Link>
        </>
      ),
    });
  }
  if (step !== "pick") {
    const opts = needsWhere ? WHERE[slug] : undefined;
    const at = opts && (opt || opts[0][0]);
    const asking = opts?.find(([label]) => label === at)?.[1];
    const ring = !paid && via === "Phone";
    const f = (
      k: string,
      label: string,
      {
        type = "text",
        ac = "off",
        area = false,
        req = false,
        ph,
        hint,
      }: { type?: string; ac?: string; area?: boolean; req?: boolean; ph?: string; hint?: React.ReactNode } = {},
    ) => {
      const id = `f-${k}`;
      return (
        <div className={bad[k] ? "fld bad" : "fld"}>
          <label className="lbl mute" htmlFor={id}>
            <span>
              {label}
              {req && !wall ? (
                <span className="req" aria-hidden="true">
                  {" "}
                  *
                </span>
              ) : null}
            </span>
          </label>
          {area ? (
            <textarea
              id={id}
              name={k}
              rows={3}
              placeholder={ph}
              aria-invalid={!!bad[k] || undefined}
              aria-describedby={bad[k] ? `${id}-err` : undefined}
              aria-required={req || undefined}
            />
          ) : (
            <input
              id={id}
              name={k}
              type={type}
              autoComplete={ac}
              onBlur={type === "email" ? (e) => emailBlur(e.currentTarget.value, setBad)() : undefined}
              onChange={
                // said at Continue, never on blur: its two lines would move the next button from under the tap that left the field
                type === "tel" && bad.phone
                  ? (e) => {
                      const raw = e.currentTarget.value.trim();
                      if (!raw || e164(raw)) setBad((now) => ({ ...now, phone: "" }));
                    }
                  : undefined
              }
              aria-invalid={!!bad[k] || undefined}
              aria-describedby={bad[k] ? `${id}-err` : hint ? `${id}-hint` : undefined}
              aria-required={req || undefined}
            />
          )}
          {bad[k] ? (
            <p className="fe" id={`${id}-err`} role="alert">
              {bad[k]}
            </p>
          ) : null}
          {hint ? (
            <div className="lbl mute" id={`${id}-hint`}>
              {hint}
            </div>
          ) : null}
        </div>
      );
    };
    const keepLine =
      paid && !full ? <p className="lbl mute">If you leave before paying, I keep your email to send you the link back.</p> : null;
    const where = at && !atStudio(at);
    const total = skin.from != null ? skin.from + extrasTotal(slug, extras) : null;
    return (
      <form
        ref={refill}
        onInput={(e) => keep(e.currentTarget)}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          const no: Record<string, string> = {};
          if (!String(data.get("name") || "").trim()) no.name = "Add your name";
          const mail = emailProblem(String(data.get("email") || ""));
          if (mail) no.email = mail;
          const tel = String(data.get("phone") || "").trim();
          if (tel && !e164(tel)) no.phone = PHONE_BAD;
          else if (!tel && ring) no.phone = "Add the number to call";
          setBad(no);
          if (Object.keys(no).length) return form.querySelector<HTMLElement>(`#f-${Object.keys(no)[0]}`)?.focus();
          // the call's pick heads the note it sends
          if (!paid && what) data.set("notes", [`For: ${what}`, String(data.get("notes") || "").trim()].filter(Boolean).join("\n\n"));
          void book(data, (e.nativeEvent as SubmitEvent).submitter);
        }}
      >
        {shell({
          head: "Your details",
          sub: wall ? (
            <span aria-live="polite">
              {both
                ? `${skin.name} and ${pair === "modeltest" ? "a model test" : "portraits"}, ${sameHalf ? pickLabel(pick).replace(/ [AP]M$/, "") : pickLabel(pick)} to ${hourLabel(end)} ${abbr}`
                : `${skin.name}, ${pickLabel(pick)} ${abbr}`}
            </span>
          ) : undefined,
          back: wall ? () => (setBad({}), backTo("pick")) : undefined,
          body: (
            <>
              {/* The photo's summary hides on phones: the day and time stay in view here (booking critique). */}
              {wall ? null : (
                <p className="f-when">
                  {weekdayDateLabel(date)} · {clockLabel(pick.min)} {abbr} · {skin.name}
                </p>
              )}
              {/* Two labelled groups (DESIGN.additions F1). */}
              <fieldset className="grp">
                <legend className="lbl">You</legend>
                {f("name", "Name", { ac: "name", req: true })}
                {f("email", "Email", { type: "email", ac: "email", req: true })}
                {/* What the site does with it: the beacon of `use-abandon.ts`, a paid session's details step only. */}
                {wall ? null : keepLine}
                {paid ? null : (
                  <div className="fld" role="group" aria-label="How should I call?">
                    <span className="lbl mute">How should I call?</span>
                    <input type="hidden" name="via" value={via} />
                    <div className="wrapopts lbl">
                      {(["Video", "Phone"] as const).map((x) => (
                        <button
                          key={x}
                          type="button"
                          className="opt"
                          aria-pressed={via === x}
                          onClick={() => {
                            setVia(x);
                            setBad((now) => ({ ...now, phone: "" }));
                          }}
                        >
                          {x}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {f("phone", wall ? "Phone, optional" : "Phone", { type: "tel", ac: "tel", req: ring })}
                {wall ? keepLine : null}
              </fieldset>
              <fieldset className="grp">
                <legend className="lbl">{paid ? "The shoot" : "The call"}</legend>
                {opts && opts.length > 1 ? (
                  <div className="fld" role="group" aria-label="Where">
                    <span className="lbl mute">Where</span>
                    <input type="hidden" name="opt" value={opt || opts[0][0]} />
                    <div className="wrapopts lbl">
                      {opts.map(([label]) => (
                        <button
                          key={label}
                          type="button"
                          className="opt"
                          aria-pressed={(opt || opts[0][0]) === label}
                          onClick={() => setOpt(label)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {asking
                  ? f("detail", asking, {
                      hint: (
                        <>
                          {atClient(at) ? `${LIGHTS_NOTE} ` : null}
                          {TRAVEL_NOTE}
                          <div className="bill mt-2">
                            {TRAVEL_ROWS.map(([far, fee]) => (
                              <div key={far}>
                                <span>{far}</span> <span className="text-(--ink)">{fee}</span>
                              </div>
                            ))}
                          </div>
                          {/* without the photos there are no Extras to pick it from */}
                          {atClient(at) && !wall ? <p className="mt-2">{SETUP_NOTE}</p> : null}
                        </>
                      ),
                    })
                  : null}
                {paid && !full && at && !asking ? <p className="lbl mute">{STUDIO_NOTE}</p> : null}
                {needsWhere && !WHERE[slug] ? f("where", "Where") : null}
                {/* answered before the calendar (call-questions.tsx): not asked twice */}
                {paid || skin.answers ? null : (
                  <div className="fld" role="group" aria-label="What's it for?">
                    <span className="lbl mute">What&rsquo;s it for?</span>
                    <div className="wrapopts lbl">
                      {WHAT.map((x) => (
                        <button
                          key={x}
                          type="button"
                          className="opt"
                          aria-pressed={what === x}
                          onClick={(e) => {
                            setWhat(x);
                            // the last chip says it in words: the note takes the focus
                            if (x === WHAT[WHAT.length - 1]) e.currentTarget.form?.querySelector<HTMLElement>("#f-notes")?.focus();
                          }}
                        >
                          {x}
                          {x === WHAT[WHAT.length - 1] ? <Icon name="right" /> : null}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {wall && offers.length ? (
                  <ExtrasPicker
                    slug={slug}
                    offers={offers}
                    picked={parseExtras(slug, extras)}
                    set={setExtra}
                    turnaround={skin.turnaround}
                  />
                ) : null}
                {paid
                  ? f("notes", "Anything I should know", { area: true })
                  : f("notes", "Anything else", { area: true, ph: "e.g. a cover for my single, two looks" })}
                {paid ? <ReferencePicks resync={null} v3 /> : null}
                {error ? (
                  <p className="err" role="alert">
                    {error}
                  </p>
                ) : null}
                {/* The deposit terms before the commit, in deposit-step's wording. */}
                {paid ? <p className="lbl mute">{full ? MINI_POLICY : `${DEPOSIT_POLICY} The balance is due after the shoot.`}</p> : null}
                {/* the doubt a deposit raises, answered where it comes up; a mini is a fixed set, so no call there */}
                {paid && !full ? (
                  <p className="lbl mute in-alt">
                    Rather talk first?{" "}
                    <Link href="/book/consultation" prefetch={false}>
                      Free 15 min call
                    </Link>
                  </p>
                ) : null}
                {wall && total != null ? (
                  <p className="bx-total">
                    <span>Total{where ? <small> before travel</small> : null}</span> <output>${total}</output>
                  </p>
                ) : null}
                {/* extras change the deposit, so the line under the total says how */}
                {extras && total != null ? (
                  <p className="lbl mute bx-half">Half holds the date. The other ${total - usd} is due after the shoot.</p>
                ) : null}
              </fieldset>
            </>
          ),
          bar: (
            <>
              {wall ? null : back("pick")}
              <button type="submit" className={wall ? "dp-go" : "btn fill"} disabled={step === "sending" || step === "check"}>
                {wall ? (
                  <>
                    <span>Continue</span> <span>${usd} deposit</span>
                  </>
                ) : paid ? (
                  `Continue to $${usd} ${full ? "payment" : "deposit"}`
                ) : (
                  "Book the call"
                )}
              </button>
              <TurnstilePanel ts={ts} />
            </>
          ),
        })}
      </form>
    );
  }
  /* ?daypick (lib/flags/daypick.ts): one month, a day's times under its week. The first open time counts as picked
     (Julian: "Keep it"), so Continue is ready at once; a time taken meanwhile holds it until another is picked. Continue
     follows the month in the body, not the bar, so what the session gets comes after it. */
  if (daypickOn()) {
    const mine = clockIn(pick.start, Intl.DateTimeFormat().resolvedOptions().timeZone);
    const away = Math.round(pacific(Date.parse(pick.start)).hour * 60) !== pick.min;
    const taken = !days[pick.date]?.some((x) => minutesOf(x) === pick.min);
    const span = `${hourLabel(pick.min)} to ${hourLabel(end)} ${abbr}`;
    // on screen only when the pill does not say it all: the hour changed, went, or is read on another clock
    const say = taken
      ? `${hourLabel(pick.min)} was just taken. Pick another.`
      : [note, noRoom ? `No open time fits the ${noRoom} too. This books digitals alone.` : "", mine ? `${span}, ${mine.replace(":00", "")} your time.` : away ? `${span}.` : ""].filter(Boolean).join(" ");
    return shell({
      head: <SessionHead skin={skin} slug={slug} full={full} extras={extras} />,
      sub: v3sub,
      body: (
        <div className={rollOn() ? "f-in f-set" : "f-in"}>
          <SessionLine skin={skin} length={length} slug={slug} full={full} extras={extras} />
          <DayPicker
            days={days}
            pick={pick}
            shown={dayPage}
            setShown={setDayPage}
            slug={slug}
            full={!!full}
            away={away}
            lit={!chosen && rollOn()}
            onPick={(d, m, why) => {
              choose(d, m, true);
              setNote(why);
            }}
          />
          <p role="status" className={say ? "dp-sum" : "sr-only"}>
            {say || `${longDay(pick.date)}, ${span}`}
          </p>
          <button
            type="button"
            className="dp-go"
            disabled={taken}
            onClick={() => {
              choose(pick.date, pick.min, true);
              setStep("form");
            }}
          >
            <span>Continue</span> <span>{taken ? "Pick a time" : pickLabel(pick)}</span>
          </button>
        </div>
      ),
    });
  }
  const monday = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  const sky = skyOn();
  /* Sky week: the next five days with a time, paged from the earliest, so the week follows my calendar as it is. */
  const open = Object.keys(days)
    .filter((k) => days[k]?.length)
    .sort();
  const first = open.findIndex((k) => k >= localDayKey(anchor));
  const page = sky && view === "week" && open.length ? Math.floor((first < 0 ? open.length - 1 : first) / 5) * 5 : -1;
  const canBack =
    page >= 0
      ? page > 0
      : view === "week"
        ? +monday(anchor) > +monday(today)
        : anchor.getFullYear() * 12 + anchor.getMonth() > today.getFullYear() * 12 + today.getMonth();
  const canNext =
    page >= 0
      ? page + 5 < open.length
      : +(view === "week" ? monday(anchor) : new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0)) < +today + AHEAD * DAY_MS;
  const times = days[pick.date] ?? [];
  /* A month (or the old picker's week) on show with no open day: in place of the time, the line and "Tell me when a
     date opens" for that month (review A2). Paid sessions only: the route refuses a call or a mini. */
  const ym = localDayKey(anchor).slice(0, 7);
  const shown =
    view === "month"
      ? open.filter((k) => k.startsWith(ym))
      : page >= 0
        ? open
        : weekCells(anchor).filter((d): d is Date => !!d && !!days[localDayKey(d)]?.length);
  const wait = !shown.length && !full && waitsFor(slug);
  const [hh, mm] = clock(pick.min)[0].split(":");
  const at0 = times.findIndex((x) => minutesOf(x) === pick.min);
  const stepTime = (dir: number) => {
    const next = times[at0 + dir];
    if (next) choose(pick.date, minutesOf(next), true);
  };
  /* ?sky (lib/flags/sky-flag.ts): the times in the hour's light, the readout under them, the day's dots by part of day. */
  const zone =
    new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longGeneric" })
      .formatToParts(0)
      .find((p) => p.type === "timeZoneName")
      ?.value.replace(/ Time$/, "") ?? tz;
  return shell({
    head: paid || skin?.name === "Consultation" ? "Pick a time" : "Book a call",
    sub: v3sub,
    body: (
      // Rises in once the times arrive, in place of "Loading availability".
      <div className={paid ? "f-in" : "f-in call"}>
        <Calendar
          view={view}
          setView={(v) => {
            setView(v);
            setAnchor(fromIso(pick.date));
          }}
          anchor={anchor}
          shift={(dir) => {
            if (page >= 0) return setAnchor(fromIso(open[Math.max(0, page + 5 * dir)]));
            const d = new Date(anchor);
            if (view === "week") d.setDate(d.getDate() + 7 * dir);
            else d.setMonth(d.getMonth() + dir, 1);
            setAnchor(d);
          }}
          canBack={canBack}
          canNext={canNext}
          picked={pick.date}
          tag={(d) => {
            const n = days[localDayKey(d)]?.length ?? 0;
            return n ? `${n} open` : null;
          }}
          onPick={(d) => choose(localDayKey(d), pick.min, false)}
          strip={page >= 0 ? open.slice(page, page + 5).map(fromIso) : undefined}
          parts={
            sky
              ? (d) => {
                  const l = days[localDayKey(d)];
                  if (!l?.length) return null;
                  const p = [false, false, false];
                  for (const x of l) p[partOf(Math.round(pacific(Date.parse(x)).hour * 60))] = true;
                  return p;
                }
              : undefined
          }
        />
        {wait ? (
          <div className="wl-box">
            <p className="wl-none">No open times this {view === "month" ? "month" : "week"}.</p>
            <Waitlist key={ym} slug={slug} month={ym} call />
          </div>
        ) : (
          <>
            {sky ? (
              <SkyTimes
                times={times}
                picked={pick.min}
                tapped={chosen === "time"}
                length={length}
                ruler={view === "month"}
                choose={(m) => choose(pick.date, m, true)}
                zone={paid ? "Pacific time" : undefined}
              />
            ) : null}
            {/* The time big, stepped with
              the arrows, a wheel, a swipe or the arrow keys; the day's open times
              in one row under it, faded with a hint when they run past the edge. */}
            <div
              className="fig scrub"
              style={
                sky
                  ? (({ dark, light }) => ({ "--tc": dark, "--tcl": light }) as React.CSSProperties)(skyColors(Date.parse(pick.start)))
                  : undefined
              }
            >
              <div className="num">
                <b
                  ref={(el) => {
                    if (!el) return;
                    /* A wheel over the number steps the time: a mouse once a notch, a
                   trackpad once a flick (its stream of events, until a gap of
                   GESTURE_GAP_MS, read as one). A flick that starts at
                   the first or last time is the page's. React's onWheel is passive. */
                    const wheel = (e: WheelEvent) => {
                      if (e.ctrlKey || !e.deltaY) return;
                      const g = wheelGate.current;
                      const fresh = e.timeStamp - g.at > GESTURE_GAP_MS;
                      g.at = e.timeStamp;
                      // Any pixel stream is one gesture: fast trackpad events pass NOTCH_PX on 2x screens.
                      const pad = e.deltaMode === 0;
                      const dir = e.deltaY > 0 ? 1 : -1;
                      if (fresh || !pad) g.owned = !!times[at0 + dir];
                      if (!g.owned) return;
                      e.preventDefault();
                      if (fresh || !pad) stepTime(dir);
                    };
                    el.addEventListener("wheel", wheel, { passive: false });
                    return () => el.removeEventListener("wheel", wheel);
                  }}
                  data-lenis-prevent
                  tabIndex={0}
                  role="spinbutton"
                  aria-label="Time"
                  aria-valuetext={clockLabel(pick.min)}
                  data-scrub=""
                  /* A spinbutton: Up and Right go later, Down and Left earlier, Home and End to the day's first and last time. */
                  onKeyDown={(e) => {
                    const dir =
                      e.key === "ArrowRight" || e.key === "ArrowUp"
                        ? 1
                        : e.key === "ArrowLeft" || e.key === "ArrowDown"
                          ? -1
                          : e.key === "Home"
                            ? -at0
                            : e.key === "End"
                              ? times.length - 1 - at0
                              : null;
                    if (dir === null) return;
                    e.preventDefault();
                    if (dir) stepTime(dir);
                  }}
                  onPointerDown={(e) => {
                    swipeXRef.current = e.clientX;
                  }}
                  /* One step per swipe, however long: the start clears until the finger lifts. */
                  onPointerMove={(e) => {
                    const x0 = swipeXRef.current;
                    if (x0 != null && Math.abs(e.clientX - x0) > 36) {
                      stepTime(e.clientX < x0 ? 1 : -1);
                      swipeXRef.current = null;
                    }
                  }}
                  onPointerUp={() => {
                    swipeXRef.current = null;
                  }}
                  onPointerCancel={() => {
                    swipeXRef.current = null;
                  }}
                >
                  {hh}
                  <span className="cn">:</span>
                  {mm}
                </b>
                <span className="lbl mute ap">{pick.min < 720 ? "AM" : "PM"}</span>
              </div>
              <div className="arrs">
                <button type="button" className="arr" aria-label="Earlier time" disabled={at0 <= 0} onClick={() => stepTime(-1)}>
                  <Icon name="left" />
                </button>
                <button
                  type="button"
                  className="arr"
                  aria-label="Later time"
                  disabled={at0 < 0 || at0 >= times.length - 1}
                  onClick={() => stepTime(1)}
                >
                  <Icon name="right" />
                </button>
              </div>
              <span className="lbl mute mline">
                {weekdayDateLabel(date)}
                {chosen === "time" ? ` | until ${clockLabel(end)}` : ""}
              </span>
              {sky ? (
                <dl className="sky-meta lbl">
                  <div>
                    <dt className="mute">Time zone</dt>
                    <dd>{zone}</dd>
                  </div>
                  {paid ? (
                    <div>
                      <dt className="mute">Sunset, San Jose</dt>
                      <dd>{sunsetLabel(pacific(Date.parse(pick.start)).ymd)}</dd>
                    </div>
                  ) : null}
                  <SkyWeather ms={Date.parse(pick.start)} />
                </dl>
              ) : null}
            </div>
            {sky ? null : (
              <div className={cn("strip", more && "more")}>
                <div
                  ref={stripRef}
                  className="idx lbl"
                  onKeyDown={(e) => rove(e, "[data-slot]")}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
                  }}
                >
                  {times.map((x) => {
                    const m = minutesOf(x);
                    const [h, a] = clock(m);
                    return (
                      <button
                        key={x}
                        type="button"
                        data-slot=""
                        // the default time is only tinted (data-at); filled and pressed once the visitor picks one (QA #2330)
                        data-at={m === pick.min ? "" : undefined}
                        aria-pressed={chosen === "time" && m === pick.min}
                        aria-label={clockLabel(m)}
                        // one Tab stop for the row, the arrows inside it (review F15)
                        tabIndex={m === pick.min ? 0 : -1}
                        onClick={() => choose(pick.date, m, true)}
                      >
                        {h}
                        <small>{a}</small>
                      </button>
                    );
                  })}
                </div>
                <p className="lbl mute swipe" aria-hidden>
                  Swipe for more times <Icon name="right" />
                </p>
              </div>
            )}
          </>
        )}
      </div>
    ),
    bar: (
      <>
        {/* the default day and clock show as picked, so say why Continue is still off (audit 2026-12-12) */}
        {chosen === "time" ? null : <p className="lbl mute f-hint">Pick a time to continue</p>}
        <button type="button" className="btn fill" disabled={chosen !== "time"} onClick={() => setStep("form")}>
          Continue
        </button>
      </>
    ),
  });
}
