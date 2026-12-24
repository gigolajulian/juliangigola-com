"use client";

import * as React from "react";
import { AdminError, adminCall } from "@/lib/admin/admin-call";
import type { Source, SourceCounts } from "@/lib/analytics/source";
import type { Where } from "@/lib/analytics/where";

/* ── traffic ──────────────────────────────────────────────────────
 * Who came to the site this week and from where, read from Cloudflare by
 * `/api/traffic` behind the /admin sign-in. Pulled when
 * the tab opens and on Refresh, nothing in between.
 *
 * Google's own numbers (searches, impressions, position) live in Search
 * Console; the link is here rather than a copy of them.
 * ─────────────────────────────────────────────────────────────── */

type Row = { n: number; key: string };
type Data = {
  at: string;
  visits: number;
  days: Row[];
  sources: Row[];
  pages: Row[];
  devices: Row[];
  bots: number;
  topBots: Row[];
  google?: Google;
  bing?: Google;
  funnel?: Funnel;
  bySource?: BySource;
  where?: WhereData;
  igTaps?: TapsData;
};
type TapsData = { status: "ok" | "missing" | "invalid" | "error"; days: { date: string; taps: number | null }[]; total7: number; total28: number };
type Steps = { book: number; time: number; pay: number; paid: number; contact: number; sent: number; plan: number; plansent: number };
type Funnel = Steps | { error: string };
type BySource = { error: string } | { since: string | null; d7: Record<Source, SourceCounts>; d28: Record<Source, SourceCounts> };
type WhereData = { error: string } | (Where & { since: string | null });
type SearchRow = { key: string; clicks: number; impressions: number; position: number };
type Google =
  { error: string } | { clicks: number; impressions: number; position: number | null; queries: SearchRow[]; pages: SearchRow[] };

const SEARCH_CONSOLE = "https://search.google.com/u/1/search-console/performance/search-analytics?resource_id=sc-domain%3Ajuliangigola.com";

export function AdminTraffic() {
  const [data, setData] = React.useState<Data | null>(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const pull = React.useCallback(async () => {
    setBusy(true);
    try {
      const body = await adminCall<Partial<Data>>("/api/traffic", {}, "Cloudflare did not answer.");
      // A partial body (a Cloudflare query that failed) shows as empty, not a crash.
      setData({ visits: 0, bots: 0, days: [], sources: [], pages: [], devices: [], topBots: [], ...body } as Data);
      setError("");
    } catch (e) {
      // The route's own words when it answered, even with an HTML error page; offline otherwise.
      setError(e instanceof AdminError ? e.message : "Could not reach the site.");
    }
    setBusy(false);
  }, []);
  // After the render, not inside it: `pull` sets state before it awaits.
  React.useEffect(() => queueMicrotask(() => void pull()), [pull]);

  const sum = (rows: Row[], re: RegExp) => rows.filter((r) => re.test(r.key)).reduce((s, r) => s + r.n, 0);
  const peak = data ? Math.max(1, ...data.days.map((d) => d.n)) : 1;

  const list = (title: string, rows: Row[]) => (
    <div className="border border-border p-4">
      <h3 className="label mb-3 text-muted-foreground">{title}</h3>
      {rows.length ? (
        <ul className="flex flex-col gap-1">
          {rows.map((r) => (
            <li key={r.key} className="flex gap-3 text-sm" title={r.key}>
              <span className="min-w-0 flex-1 truncate">{r.key}</span>
              <span className="tabular-nums text-muted-foreground">{r.n}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">None</p>
      )}
    </div>
  );

  return (
    <div className="mt-10 flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 className="font-display text-xl uppercase tracking-[0]">
          Traffic
          <span className="label ml-3 text-muted-foreground">
            {data?.at
              ? `last 7 days · pulled ${new Date(data.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
              : "last 7 days"}
          </span>
        </h2>
        <div className="flex gap-2">
          <a
            href={SEARCH_CONSOLE}
            target="_blank"
            rel="noreferrer"
            className="label border border-border px-4 py-2 press hoverable:hover:bg-card"
          >
            Search Console
          </a>
          <button
            type="button"
            onClick={() => void pull()}
            disabled={busy}
            className="label border border-border px-4 py-2 press hoverable:hover:bg-card disabled:opacity-50"
          >
            {busy ? "Pulling…" : "Refresh"}
          </button>
        </div>
      </div>

      {error ? <p className="label border border-border bg-card px-4 py-3 text-foreground">{error}</p> : null}

      {data ? (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Real visits", data.visits],
              ["From Google", sum(data.sources, /google/)],
              ["On phones", `${data.visits ? Math.round((sum(data.devices, /mobile/) / data.visits) * 100) : 0}%`],
              ["Bot hits · 24h", data.bots],
            ].map(([label, value]) => (
              <div key={label} className="border border-border p-4">
                <dt className="label text-muted-foreground">{label}</dt>
                <dd className="mt-2 font-display text-3xl tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="border border-border p-4">
              <h3 className="label mb-3 text-muted-foreground">Visits by day</h3>
              <div className="flex h-16 items-end gap-1.5">
                {data.days.map((d) => (
                  <i
                    key={d.key}
                    title={`${d.key}: ${d.n}`}
                    className="min-h-0.5 flex-1 bg-foreground"
                    style={{ height: `${(d.n / peak) * 100}%` }}
                  />
                ))}
              </div>
              <p className="label mt-2 flex justify-between text-muted-foreground">
                <span>{data.days[0]?.key.slice(5)}</span>
                <span>{data.days.at(-1)?.key.slice(5)}</span>
              </p>
            </div>
            {list("Where from", data.sources)}
            {list("Pages", data.pages)}
            {list("Bots · 24h", data.topBots)}
          </div>

          <FunnelBlock data={data.funnel} />
          <SourceBlock data={data.bySource} />
          <TapsBlock data={data.igTaps} visits={data.bySource && !("error" in data.bySource) ? data.bySource.d7.ig.visits : null} />
          <WhereBlock data={data.where} />
          <SearchBlock name="Google" source="Search Console" data={data.google} />
          <SearchBlock name="Bing" source="Bing Webmaster Tools" data={data.bing} />
        </>
      ) : null}
    </div>
  );
}

/* A search engine over the last 28 days, through the same route: how often
   the site showed, how often it was clicked, where it ranked, and for what.
   Google from Search Console, Bing from Bing Webmaster Tools. */
function SearchBlock({ name, source, data: google }: { name: string; source: string; data?: Google }) {
  const table = (title: string, rows: SearchRow[] = []) => (
    <div className="border border-border p-4">
      <h3 className="label mb-3 flex gap-3 text-muted-foreground">
        <span className="flex-1">{title}</span>
        <span>Clicks · shown · rank</span>
      </h3>
      {rows.length ? (
        <ul className="flex flex-col gap-1">
          {rows.map((r) => (
            <li key={r.key} className="flex gap-3 text-sm" title={r.key}>
              <span className="min-w-0 flex-1 truncate">{r.key}</span>
              <span className="tabular-nums text-muted-foreground">
                {r.clicks} · {r.impressions} · {r.position}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">None yet. {name} hides searches it has seen only a few times.</p>
      )}
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-display text-xl uppercase tracking-[0]">
        {name} search
        <span className="label ml-3 text-muted-foreground">last 28 days · {source}</span>
      </h2>
      {!google || "error" in google ? (
        <p className="label border border-border bg-card px-4 py-3 text-foreground">{google?.error ?? `${source} not connected yet.`}</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Clicks", google.clicks],
              ["Shown in results", google.impressions],
              ["Click rate", `${google.impressions ? Math.round((google.clicks / google.impressions) * 100) : 0}%`],
              ["Average rank", google.position ?? "–"],
            ].map(([label, value]) => (
              <div key={label} className="border border-border p-4">
                <dt className="label text-muted-foreground">{label}</dt>
                <dd className="mt-2 font-display text-3xl tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-3 sm:grid-cols-2">
            {table("Searches", google.queries)}
            {table("Pages", google.pages)}
          </div>
        </>
      )}
    </div>
  );
}

/* The booking and contact funnel over the same seven days: how many page views
   reached each step, and what share of the step before. From the site's own
   beacon, so it counts only visitors who allow it, and only paid sessions. */
const FUNNELS: { title: string; steps: [keyof Steps, string][] }[] = [
  {
    title: "Booking",
    steps: [
      ["book", "Saw open times"],
      ["time", "Time picked"],
      ["pay", "Deposit step"],
      ["paid", "Paid"],
    ],
  },
  {
    title: "Contact",
    steps: [
      ["contact", "Contact started"],
      ["sent", "Contact sent"],
    ],
  },
  {
    title: "Plan your shoot",
    steps: [
      ["plan", "Planner used"],
      ["plansent", "Brief sent"],
    ],
  },
];

function FunnelBlock({ data }: { data?: Funnel }) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-display text-xl uppercase tracking-[0]">
        Booking funnel
        <span className="label ml-3 text-muted-foreground">last 7 days · share of the step before</span>
      </h2>
      {/* The tiles at the top are Cloudflare's own count, which cannot tell my browsers from a visitor's. */}
      <p className="text-sm text-muted-foreground">
        Your own visits are left out from here to Where they are, and on the SEO click map, in any browser that has opened the desk. On
        another phone or computer, open juliangigola.com/?count=off. Safari forgets after a week away, so open it again then. Real visits at
        the top still includes you.
      </p>
      {data && "error" in data ? (
        <p className="label border border-border bg-card px-4 py-3 text-foreground">{data.error}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {FUNNELS.map(({ title, steps }) => (
            <div key={title} className="border border-border p-4">
              <h3 className="label mb-3 text-muted-foreground">{title}</h3>
              <ul className="flex flex-col gap-1">
                {steps.map(([k, label], i) => {
                  const n = data?.[k] ?? 0;
                  const before = i ? (data?.[steps[i - 1][0]] ?? 0) : 0;
                  return (
                    <li key={k} className="flex gap-3 text-sm">
                      <span className="min-w-0 flex-1 truncate">{label}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {n}
                        {i ? ` · ${before ? `${Math.round((n / before) * 100)}%` : "–"}` : ""}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* The funnel by where the visit began (`lib/analytics/source.ts`): visits, then each booking step, per source,
   for the last 7 and 28 days. Counted from the beacon, so only from the day it began carrying a source. */
const SOURCE_ROWS: [Source, string][] = [
  ["ig", "Instagram"],
  ["site", "My site"],
  ["google", "Google"],
  ["direct", "Direct"],
  ["other", "Other"],
];
const SOURCE_COLS: [keyof SourceCounts, string][] = [
  ["visits", "Visits"],
  ["book", "Saw times"],
  ["time", "Time"],
  ["pay", "Pay"],
  ["paid", "Paid"],
];

/* Where visitors were in the last 7 days, by country then its top cities, from the beacon's session starts
   (Cloudflare's placing of the request, never the address). Counted only from the day the beacon began carrying a place. */
function placeName(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function WhereBlock({ data }: { data?: WhereData }) {
  const ok = data && !("error" in data) ? data : null;
  const since = ok?.since ? new Date(ok.since.replace(" ", "T") + "Z") : null;
  const line = (key: string, label: string, n: number, indent = false) => (
    <li key={key} className={`flex gap-3 text-sm ${indent ? "pl-4 text-muted-foreground" : ""}`} title={label}>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="tabular-nums text-muted-foreground">{n}</span>
    </li>
  );
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-display text-xl uppercase tracking-[0]">
        Where they are
        <span className="label ml-3 text-muted-foreground">
          {since && !isNaN(+since)
            ? `last 7 days · since ${since.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" })}`
            : "last 7 days"}
        </span>
      </h2>
      {data && "error" in data ? (
        <p className="label border border-border bg-card px-4 py-3 text-foreground">{data.error}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0 border border-border p-4">
            <h3 className="label mb-3 text-muted-foreground">Country · city</h3>
            {ok?.countries.length ? (
              <ul className="flex flex-col gap-1">
                {ok.countries.flatMap((c) => [
                  line(c.country, placeName(c.country), c.n),
                  ...c.cities.map((x) => line(`${c.country}/${x.city}`, x.city, x.n, true)),
                  ...(c.rest ? [line(`${c.country}/rest`, "Other", c.rest, true)] : []),
                ])}
                {ok.rest.places ? line("rest", `+${ok.rest.places} more ${ok.rest.places === 1 ? "country" : "countries"}`, ok.rest.n) : null}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">None yet. Visits from before this was added carry no place.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* Taps on the website link of the Instagram profile, from Instagram itself (`lib/analytics/ig-taps.ts`, kept daily by the
   booking Worker), beside the visits that came from Instagram in the same 7 days, to compare the two. A day not asked yet
   is an empty bar, not a zero. */
function TapsBlock({ data, visits }: { data?: TapsData; visits: number | null }) {
  if (!data) return null;
  const peak = Math.max(1, ...data.days.map((d) => d.taps ?? 0));
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-display text-xl uppercase tracking-[0]">
        Instagram link taps
        <span className="label ml-3 text-muted-foreground">profile link · last 28 days</span>
      </h2>
      {data.status !== "ok" ? (
        <p className="label border border-border bg-card px-4 py-3 text-foreground">
          {data.status === "error" ? "Instagram taps unavailable" : "Instagram not connected, reconnect"}
        </p>
      ) : (
        <div className="min-w-0 border border-border p-4">
          <dl className="grid grid-cols-2 gap-3">
            {(
              [
                ["Last 7 days", data.total7],
                ["Last 28 days", data.total28],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="label text-muted-foreground">{label}</dt>
                <dd className="mt-2 font-display text-3xl tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <div
            role="img"
            aria-label={`Link taps per day, last 28 days: ${data.days.map((d) => `${d.date.slice(5)} ${d.taps ?? "none yet"}`).join(", ")}`}
            className="mt-4 flex h-16 items-end gap-0.5"
          >
            {data.days.map((d) => (
              <i
                key={d.date}
                title={`${d.date}: ${d.taps ?? "not asked yet"}`}
                className={`min-h-0.5 min-w-0 flex-1 ${d.taps === null ? "bg-border" : "bg-foreground"}`}
                style={{ height: `${((d.taps ?? 0) / peak) * 100}%` }}
              />
            ))}
          </div>
          <p className="label mt-2 flex justify-between text-muted-foreground" aria-hidden>
            <span>{data.days[0]?.date.slice(5)}</span>
            <span>{data.days.at(-1)?.date.slice(5)}</span>
          </p>
          {visits === null ? null : (
            <p className="mt-3 text-sm text-muted-foreground">
              Same 7 days: {data.total7} taps on the link, {visits} visits from Instagram.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function SourceBlock({ data }: { data?: BySource }) {
  const since = data && !("error" in data) && data.since ? new Date(data.since.replace(" ", "T") + "Z") : null;
  const table = (title: string, rows?: Record<Source, SourceCounts>) => (
    <div className="min-w-0 border border-border p-4">
      <h3 className="label mb-3 text-muted-foreground">{title}</h3>
      {/* Its own sideways scroll on a narrow phone, so the heads never squeeze or spill past the gutter. */}
      <div className="overflow-x-auto">
        <div className="min-w-[19rem]">
          <div className="label mb-2 flex gap-2 text-muted-foreground">
            <span className="min-w-0 flex-1" />
            {SOURCE_COLS.map(([k, label]) => (
              <span key={k} className="w-12 shrink-0 text-right">
                {label}
              </span>
            ))}
          </div>
          <ul className="flex flex-col gap-1">
            {SOURCE_ROWS.map(([s, label]) => (
              <li key={s} className="flex gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {SOURCE_COLS.map(([k]) => (
                  <span key={k} className="w-12 shrink-0 text-right tabular-nums text-muted-foreground">
                    {rows?.[s][k] ?? 0}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-display text-xl uppercase tracking-[0]">
        By source
        <span className="label ml-3 text-muted-foreground">
          {since && !isNaN(+since)
            ? `since ${since.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" })} · bio, story and site links`
            : "bio, story and site links"}
        </span>
      </h2>
      {data && "error" in data ? (
        <p className="label border border-border bg-card px-4 py-3 text-foreground">{data.error}</p>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {table("Last 7 days", data?.d7)}
          {table("Last 28 days", data?.d28)}
        </div>
      )}
    </div>
  );
}
