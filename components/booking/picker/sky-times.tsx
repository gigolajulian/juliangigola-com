import * as React from "react";
import { clockLabel } from "@/lib/booking/clock";
import { clock, clockIn, minutesOf } from "@/components/booking/picker/parts";
import { rove } from "@/components/booking/flow";
import { PARTS, pacific, partOf, sunHint, skyColors, weatherAt, type Hourly } from "@/lib/booking/sky";
import { useSkyTimesIn } from "@/components/booking/sky-motion";

/* The day's open times in the hour's light (?sky, lib/booking/sky.ts), in place of the swipe strip.
   Week view: one time per row, where it sits against the sun on the right. Month view: a ruler, the
   times on one lit track with Morning, Afternoon, Evening under it. Each time keeps `data-slot`,
   aria-pressed and its spoken label, as the strip had them. */
export function SkyTimes({
  times,
  picked,
  tapped = true,
  length,
  ruler: month,
  choose,
  zone,
  here = Intl.DateTimeFormat().resolvedOptions().timeZone,
}: {
  times: string[];
  picked: number;
  /** The visitor picked `picked` (not just the default): only then is it pressed and filled. */
  tapped?: boolean;
  length: number;
  ruler: boolean;
  choose: (min: number) => void;
  /** The zone the times are listed in, named over the first group ("Pacific time" for a shoot in person). */
  zone?: string;
  /** The visitor's own zone: a row whose clock there reads otherwise shows it beside the time (review F1). */
  here?: string;
}) {
  /* Grouped by the light in San Jose, where the shoot is, as the colors are; a visitor on another clock is told so. */
  const pt = (x: string) => partOf(Math.round(pacific(Date.parse(x)).hour * 60));
  const away = times.some((x) => Math.round(pacific(Date.parse(x)).hour * 60) !== minutesOf(x));
  // past a dozen times (the 30 minute calls) a ruler's columns get too narrow to read or tap: rows instead
  const ruler = month && times.length <= 12;
  const groups = PARTS.map((p, k) => ({ name: away ? `${p.name} in San Jose` : p.name, list: times.filter((x) => pt(x) === k) })).filter(
    (g) => g.list.length,
  );
  // one Tab stop for the times: the picked one, else the first (review F15)
  const stop = times.some((x) => minutesOf(x) === picked) ? picked : minutesOf(times[0] ?? "");
  const box = React.useRef<HTMLDivElement>(null);
  useSkyTimesIn(box, times[0]?.slice(0, 10) ?? "");
  const slot = (x: string, i: number) => {
    const m = minutesOf(x),
      ms = Date.parse(x),
      t = skyColors(ms);
    const [h, a] = clock(m);
    const mine = ruler ? null : clockIn(x, here);
    return (
      <button
        key={x}
        type="button"
        data-slot=""
        data-at={m === picked ? "" : undefined}
        aria-pressed={tapped && m === picked}
        aria-label={mine ? `${clockLabel(m)}, ${mine} your time` : clockLabel(m)}
        tabIndex={m === stop ? 0 : -1}
        className={m > picked && m < picked + length ? "in" : undefined}
        style={{ "--tc": t.dark, "--tcl": t.light, "--i": i } as React.CSSProperties}
        onClick={() => choose(m)}
      >
        <i aria-hidden="true" />
        <b>{ruler ? h.replace(":00", "") : h}</b>
        <small>{a}</small>
        {mine ? <span className="own">{mine} your time</span> : null}
        {ruler ? null : <span className="hint">{sunHint(ms)}</span>}
      </button>
    );
  };
  if (ruler) {
    return (
      <div
        ref={box}
        className="sky-ruler lbl"
        onKeyDown={(e) => rove(e, "[data-slot]")}
        style={{ "--n": times.length } as React.CSSProperties}
      >
        {times.map(slot)}
        {groups.map((g) => (
          <span key={g.name} className="rl" style={{ gridColumn: `span ${g.list.length}` }}>
            {g.name}
          </span>
        ))}
      </div>
    );
  }
  let i = 0;
  return (
    <div ref={box} className="sky-rows lbl" onKeyDown={(e) => rove(e, "[data-slot]")}>
      {groups.map((g, k) => (
        <div key={g.name} role="group" aria-label={zone && !k ? `${g.name}, ${zone}` : g.name}>
          {/* the zone at the right of the first group's head; the ruler's readout names it there (review F1 mock) */}
          <p className="grp mute">
            {g.name}
            {zone && !k ? <span className="zn">{zone}</span> : null}
          </p>
          {g.list.map((x) => slot(x, i++))}
        </div>
      ))}
    </div>
  );
}

/* San Jose's forecast (app/api/weather), fetched once per tab and shared by every mount. */
let forecast: Promise<Hourly | null> | undefined;

/** The details list's weather row for a start: "Clear, 62°". Absent past the forecast's reach or when the fetch fails. */
export function SkyWeather({ ms }: { ms: number }) {
  const [hourly, setHourly] = React.useState<Hourly | null>(null);
  React.useEffect(() => {
    let live = true;
    (forecast ??= fetch("/api/weather")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)).then((h) => {
      if (!h) forecast = undefined;
      if (live) setHourly(h);
    }); // a failure is tried again on the next mount
    return () => {
      live = false;
    };
  }, []);
  const w = weatherAt(hourly, ms);
  return w ? (
    <div>
      <dt className="mute">Weather, San Jose</dt>
      <dd>{w}</dd>
    </div>
  ) : null;
}
