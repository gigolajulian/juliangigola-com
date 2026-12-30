import * as React from "react";
import { takesDeposit } from "@/lib/leads/deposit-terms";
import type { SlotsAnswer } from "@/lib/booking/slots";
import { longerBy } from "@/lib/booking/extras";
import { AHEAD } from "@/components/booking/picker/parts";
import { localDayKey } from "@/components/booking/picker/dates";
import { getJson, reply } from "@/lib/http";
import { takeEarlySlots } from "@/components/booking/picker/early-slots";
import { DAY_MS } from "@/lib/time-zone";

/* An event's details and times, kept a minute, so a picker built again
   (the homepage menu builds one per row pointed at) does not ask the
   server again. A reload after a failed booking asks fresh. */
const KEEP = 60_000;
const recent = new Map<string, { at: number; got: Promise<SlotsAnswer> }>();
/** The key an event's times are kept under. */
const recentKey = (username: string, slug: string, tz: string) => `${username}/${slug}/${tz}`;
/** Forget an event's kept times, so the next picker asks fresh (a time just taken). */
export const forgetTimes = (username: string, slug: string, tz: string) => void recent.delete(recentKey(username, slug, tz));
/** Forget every kept answer (tests start each case fresh). */
export const forgetAllTimes = () => recent.clear();
/** An event's kept answer while it is under a minute old, else undefined. */
const peek = (key: string) => {
  const hit = recent.get(key);
  return hit && Date.now() - hit.at < KEEP ? hit.got : undefined;
};

/* The picker's open times and its event, fetched from `/api/slots`
   (`use-picker.tsx` loads them once it mounts). */
/** `long`: a booking with its longer extra (`longerBy`) being moved, so only the starts with room for it.
    `full`: a mini session (`/api/minis`), paid in full here though the client's deposit list does not name it. */
export function useSlots(username: string, slug: string, tz: string, full = false, long = false) {
  const [length, setLength] = React.useState(30);
  /** The event takes its place from the visitor (a studio session or their own address). */
  const [needsWhere, setNeedsWhere] = React.useState(false);
  const [session, setSession] = React.useState("");
  const [days, setDays] = React.useState<Record<string, string[]> | null>(null);
  /** The starts with no room for the longer extra; undefined while that is not known. */
  const [tight, setTight] = React.useState<string[] | undefined>();
  const [state, setState] = React.useState<"loading" | "ready" | "fallback">("loading");
  /* A paid session, its deposit taken here (`?deposit`, deposit-step.tsx). */
  const [paid, setPaid] = React.useState(false);

  const load = React.useCallback(
    async (fresh = false) => {
      const key = recentKey(username, slug, tz);
      try {
        const from = new Date();
        const to = new Date(Date.now() + AHEAD * DAY_MS);
        // No answer at all left "Loading times" up for good: past
        // 8 seconds the fallback takes over, as for any other failure.
        const signal = AbortSignal.timeout?.(8000);
        const kept = fresh ? undefined : peek(key);
        // The event and its times in one (`app/api/slots`); a failed answer is a failure like no answer.
        const ask = () =>
          getJson<SlotsAnswer>(
            `/api/slots?slug=${slug}&start=${localDayKey(from)}&end=${localDayKey(to)}&timeZone=${encodeURIComponent(tz)}${fresh ? "&fresh" : ""}`,
            { signal },
          );
        // the page's own early request (early-slots.ts) first; no answer from it at all (its 8 s ran out) is asked again
        const early = kept || fresh ? undefined : takeEarlySlots(key);
        const got =
          kept ??
          (early ? reply<SlotsAnswer>(early).then((r) => (r.ok || r.status ? r : ask())) : ask()).then((r) => {
            if (!r.ok) throw new Error(r.error ?? "no times");
            return r.data;
          });
        if (got !== kept) recent.set(key, { at: Date.now(), got });
        const slots = await got;
        // An answer with no times (or no body) is a failure too.
        if (!slots?.slots) throw new Error("no times");
        // A paid event's deposit is taken here (deposit-step.tsx) where the
        // build has Stripe's key; without it, the fallback.
        // Paid by the site's list (lib/leads/deposit-terms.ts).
        const owes = full || takesDeposit(slug);
        if (owes && !process.env.NEXT_PUBLIC_STRIPE_PK) {
          setState("fallback");
          return;
        }
        setPaid(owes);
        setLength(slots.length + (long ? longerBy(slug) : 0));
        setSession(slots.title);
        setNeedsWhere(slots.where);
        const no = new Set(long ? slots.tight : []);
        setDays(no.size ? Object.fromEntries(Object.entries(slots.slots).map(([d, l]) => [d, l.filter((x) => !no.has(x))])) : slots.slots);
        setTight(slots.tight);
        setState("ready");
      } catch {
        recent.delete(key);
        // Only before the times have come. A reload after a booking failed
        // keeps the times it had, and the form with what was typed in it.
        setState((s) => (s === "ready" ? s : "fallback"));
      }
    },
    [username, slug, tz, full, long],
  );

  return { length, setLength, needsWhere, setNeedsWhere, session, setSession, days, setDays, tight, state, setState, paid, setPaid, load };
}
