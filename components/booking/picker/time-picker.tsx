"use client";

import * as React from "react";
import Link from "next/link";
import { cn, noSubscribe } from "@/lib/utils";
import { clock, DAYS, fromIso, MONTHS } from "@/components/booking/picker/parts";
import { usePicker, type CardCtx, type Props } from "@/components/booking/picker/use-picker";
import { BookSteps, stepsCopy, useStepsLayout } from "@/components/booking/picker/steps";
import { SessionHead, SessionLine } from "@/components/booking/picker/day-picker";
import { farOn, RollIn, rollOn } from "@/components/booking/picker/roll-in";
import { daypickOn } from "@/lib/flags/daypick";
import { EditorialCard } from "@/components/booking/picker/editorial";
import { EVENTS } from "@/lib/booking/rules";
import { JgLoad } from "@/components/splash/jg-load";
import { Waitlist, waitsFor } from "@/components/booking/waitlist";

export function TimePicker(props: Props) {
  const c = usePicker(props);
  const steps = useStepsLayout(c);
  const { fallback } = props;
  const [mounted, setMounted] = React.useState(false);
  const { title, className, skin, length, days, state, held, unhold, pick } = c;
  const { v3paid, v3steps, v3sub } = stepsCopy(c.paid, c.slug, c.full);
  // the server draws the Month picker's heading and wait, on for everyone: nothing is swapped at hydration (CLS 0.342 at 390x664, audit)
  const month = React.useSyncExternalStore(noSubscribe, daypickOn, () => true);
  const rolls = React.useSyncExternalStore(noSubscribe, rollOn, () => true);
  const far = React.useSyncExternalStore(noSubscribe, farOn, () => false);
  const loaded = state === "ready" && !!days;
  /* The dates roll in while the times load (roll-in.tsx), else J and G fill (jg-load.tsx); each lets go of the picker itself. */
  const wait =
    skin && rolls ? (
      // the picker's own rows, at their own heights (steps.tsx)
      <div className="f-in f-set">
        <SessionLine skin={skin} length={EVENTS[c.slug]?.length ?? length} slug={c.slug} full={c.full} />
        <RollIn done={loaded} onDone={unhold} />
        <p role="status" className="sr-only">
          Loading availability
        </p>
        {far ? (
          <p className="dp-sum invisible" aria-hidden="true">
            10 AM to 10:45 AM PST, 10 AM your time.
          </p>
        ) : null}
        <button type="button" className="dp-go" disabled>
          <span>Continue</span>
        </button>
      </div>
    ) : (
      <JgLoad done={loaded} onDone={unhold} className="f-wait min-h-[16rem] w-full" />
    );
  /* While the times load the bar is already there, held off, so it does not
     pop in late on a short screen, where it is the thing at the foot of
     the view (iPhone Duo folded). */
  const heldBar = skin?.wall ? undefined : (
    <button type="button" className="btn fill" disabled>
      Continue
    </button>
  );
  // in the div `BookSteps` puts the shell in, so the shell stays one element as the times come
  const v3plain = (body: React.ReactNode, bar?: React.ReactNode) => (
    <div className="contents">
      {skin!.shell({
        steps: v3steps,
        at: 1,
        head: month ? (
          <SessionHead skin={skin!} slug={c.slug} full={c.full} />
        ) : v3paid || skin!.name === "Consultation" ? (
          "Pick a time"
        ) : (
          "Book a call"
        ),
        sub: v3sub,
        body,
        sum: [],
        bar,
      })}
    </div>
  );
  /* It reads the visitor's zone and clock: until it has mounted, the empty box
     under a held Continue (from the first paint), drawn here and not by
     `BookTimes`, so the shell is never swapped for another and remounted. */
  // eslint-disable-next-line react-hooks/set-state-in-effect
  React.useEffect(() => setMounted(true), []);
  // the same shell the held picker draws (steps, sub, the wait), so nothing moves when it mounts (CLS 0.107 at 1440, audit)
  if (!mounted) return skin ? v3plain(wait, heldBar) : <div aria-label={title} className={className} />;
  if (state === "fallback") return skin ? v3plain(fallback) : <>{fallback}</>;
  const waiting = (
    <p role="status" className="lbl mute">
      Loading availability
    </p>
  );
  if (skin && (state === "loading" || !days || held)) return v3plain(wait, heldBar);
  if (skin && !pick)
    return Object.values(days ?? {}).some((l) => l.length)
      ? v3plain(waiting, heldBar)
      : v3plain(
          <>
            <p className="lbl mute">
              No open times in the next few months. <a href="mailto:hello@juliangigola.com">hello@juliangigola.com</a>
            </p>
            {/* any time, no month (review A2); the bar below has the call and Inquire */}
            {waitsFor(c.slug) && !c.full ? <Waitlist slug={c.slug} /> : null}
          </>,
          // the ways on as buttons, as /book's ways out word them; the call's own page does not offer itself (review I5)
          <>
            {skin.name === "Consultation" ? null : (
              <Link className="btn" href="/book/consultation" prefetch={false}>
                Free 15 min call
              </Link>
            )}
            <Link className="btn fill" href="/contact/form" prefetch={false}>
              Inquire
            </Link>
          </>,
        );
  if (state === "loading" || !days || (held && !skin)) {
    return (
      // Held to the card's inset and a phone card's height while it waits
      // (the embed's `block` had it on the card's edge, in a sliver).
      <div
        aria-label={title}
        className={cn(className, "!flex items-center justify-center px-[var(--card-x,1.25rem)] max-sm:min-h-[24rem]")}
      >
        <div className="pointer-events-none absolute inset-0 flex -translate-y-[var(--card-lift,0px)] items-center justify-center">
          {wait}
        </div>
      </div>
    );
  }
  if (!pick) {
    return (
      <div aria-label={title} className={cn("flex flex-col items-center justify-center gap-4 p-6 text-center", className)}>
        <p className="label text-muted-foreground">No open times in the next few months.</p>
        <a href="mailto:hello@juliangigola.com" className="label border-b border-border">
          hello@juliangigola.com
        </a>
      </div>
    );
  }

  const [t, ap] = clock(pick.min);
  const [until] = clock(pick.min + length);
  const date = fromIso(pick.date);
  const sum = `${DAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()].slice(0, 3)} · ${t} ${ap}`;

  const ctx: CardCtx = { ...c, pick, days, t, ap, until, date, sum };
  /* ── The V3 stepper: Time, You, (Deposit), Booked. The same
     times, booking and deposit as the cards below; only the look is new. */
  /* Called, not mounted: as an element it was a new component in the shell's
     place, and the shell remounted when the first time came. It has no hooks. */
  if (skin) return BookSteps({ c: { ...ctx, skin }, l: steps });
  return <EditorialCard c={ctx} />;
}
