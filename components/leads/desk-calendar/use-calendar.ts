"use client";

import * as React from "react";
import type { Month } from "@/components/leads/calendar";
import { blockBody, eventOf, type Draft } from "@/components/leads/desk-calendar/model";
import { adminCall } from "@/lib/admin/admin-call";
import type { Hours } from "@/lib/booking/rules";
import { errorText } from "@/lib/utils";

const send = (body: unknown) => adminCall<{ id?: string }>("/api/calendar", { method: "POST", body: JSON.stringify(body) });
const GONE = "Not a block.";

/** Takes the old block away once its new one is in. Never the other way round: a time blocked twice is safer than one lost. */
async function clearOld(id: string) {
  const ask = () =>
    send({ unblock: id }).catch((e: unknown) => {
      if (errorText(e) !== GONE) throw e;
    });
  try {
    // Asked twice: the first answer may have been lost after the calendar did it, and then the second says it is gone.
    await ask().catch(ask);
  } catch {
    throw new Error("The new time is blocked, but the old one did not clear. Unblock the old one.");
  }
}

/**
 * hello@'s calendar between two days, and his blocks on it. A change shows at once and is sent in order behind the ones
 * before it; if one fails, `say` gets the reason and the calendar is read again, so the page never shows what is not there.
 */
export function useCalendar(from: string, to: string, say: (text: string) => void) {
  const [got, setGot] = React.useState<{ key: string; month: Month } | null>(null);
  const [error, setError] = React.useState(false);
  const [working, setWorking] = React.useState(false);
  const [tick, setTick] = React.useState(0);
  // What the calendar last confirmed: a failed change goes back to it even when it cannot be read again.
  const sure = React.useRef<typeof got>(null);
  const queue = React.useRef<Promise<unknown>>(Promise.resolve());
  const sent = React.useRef(0);
  const made = React.useRef(0);
  // A block keeps the id it was first drawn with; this holds the calendar's own id for it, which a move changes.
  const real = React.useRef(new Map<string, string>());
  const key = `${from}/${to}`;

  React.useEffect(() => {
    let live = true;
    const read = async (): Promise<void> => {
      const before = sent.current;
      await queue.current;
      const month = await adminCall<Month>(`/api/calendar?from=${from}&to=${to}`);
      if (!live) return;
      // Something changed while this was on its way: the answer is already old.
      if (sent.current !== before) return read();
      const drawn = new Map([...real.current].map(([id, now]) => [now, id]));
      sure.current = { key, month: { ...month, events: month.events.map((e) => ({ ...e, id: drawn.get(e.id) ?? e.id })) } };
      setGot(sure.current);
      setError(false);
    };
    read().catch(() => live && setError(true));
    return () => void (live = false);
  }, [from, to, key, tick]);

  const reload = () => (setError(false), setTick((n) => n + 1));
  type Got = typeof got;
  const enqueue = (job: () => Promise<unknown>, applied: (g: Got) => Got = (g) => g) => {
    sent.current++;
    const done = queue.current.then(job).then(
      () => {
        sure.current = applied(sure.current);
        return true;
      },
      (e: unknown) => {
        say(errorText(e));
        setGot(sure.current);
        reload();
        return false;
      },
    );
    queue.current = done;
    return done;
  };
  const idOf = (id: string) => real.current.get(id) ?? id;
  /** The calendar with block `id` as `d`, or without it. */
  const put =
    (id: string, d: Draft | null) =>
    (g: Got): Got => {
      if (!g) return g;
      const rest = g.month.events.filter((e) => e.id !== id);
      return { ...g, month: { ...g.month, events: d ? [...rest, eventOf(id, d)] : rest } };
    };

  return {
    month: got?.month ?? null,
    /** Whether what is held covers these days: until then no count is shown. */
    ready: got?.key === key,
    error,
    working,
    retry: reload,
    create(d: Draft) {
      const id = `new:${++made.current}`;
      setGot(put(id, d));
      enqueue(
        async () => {
          const o = await send(blockBody(d));
          if (o.id) real.current.set(id, o.id);
        },
        put(id, d),
      );
      return id;
    },
    replace(id: string, d: Draft) {
      setGot(put(id, d));
      enqueue(
        async () => {
          const old = idOf(id);
          const o = await send(blockBody(d));
          // Only once the old one is gone is this block the new event: until then both are there, each under its own id.
          await clearOld(old);
          if (o.id) real.current.set(id, o.id);
        },
        put(id, d),
      );
    },
    remove(id: string) {
      setGot(put(id, null));
      enqueue(() => send({ unblock: idOf(id) }), put(id, null));
    },
    /** Any other change to /api/calendar (the calendars it reads), read back when it is in. */
    async post(body: unknown) {
      setWorking(true);
      const ok = await enqueue(() => send(body));
      setWorking(false);
      if (ok) reload();
      return ok;
    },
  };
}

const LOCK = "Could not reach the booking lock.";
async function askHours(init?: RequestInit) {
  const { hours } = await adminCall<{ hours?: Hours }>("/api/booking/hours", init, LOCK);
  if (!hours) throw new Error(LOCK);
  return hours;
}

/** His saved hours. A change shows at once and is saved whole; a failed save goes back to what the lock last confirmed. */
export function useHours(say: (text: string) => void) {
  const [hours, setHours] = React.useState<Hours | null>(null);
  const [error, setError] = React.useState(false);
  const queue = React.useRef<Promise<unknown>>(Promise.resolve());
  const kept = React.useRef<Hours | null>(null);
  const seq = React.useRef(0);
  const take = (h: Hours) => {
    kept.current = h;
    setHours(h);
    setError(false);
  };
  const read = React.useCallback(() => void askHours().then(take, () => setError(true)), []);
  React.useEffect(read, [read]);
  return {
    hours,
    error,
    retry: () => (setError(false), read()),
    save(h: Hours) {
      const n = ++seq.current;
      setHours(h);
      queue.current = queue.current.then(() =>
        askHours({ method: "PUT", body: JSON.stringify(h) }).then(
          (o) => {
            kept.current = o;
            if (n === seq.current) setHours(o);
          },
          (e: unknown) => {
            // A later change is on its way and carries this one: it says how both went.
            if (n !== seq.current) return;
            say(`Not saved. ${errorText(e)}`);
            setHours(kept.current);
          },
        ),
      );
    },
  };
}
