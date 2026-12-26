import { errorText } from "@/lib/utils";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { refuseAdmin } from "@/lib/admin/vouch";
import { SITE_HOST, ZONE, cloudflare, engineSql, rumVisits, searchConsole as gsc, sitePath } from "@/lib/analytics";
import { BEACON_DATASET, BOT_UA, COUNTED, EVENTS } from "@/lib/analytics/beacon";
import { readTaps } from "@/lib/analytics/ig-taps";
import { foldSources, type SourceRow } from "@/lib/analytics/source";
import { foldWhere, type WhereRow } from "@/lib/analytics/where";
import { HttpError, json, upstreamError } from "@/lib/http";
import { DAY_MS } from "@/lib/time-zone";
import { outbound } from "@/lib/net";

/* ── traffic ──────────────────────────────────────────────────────
 * The numbers behind /admin's Traffic tab, from Cloudflare's own analytics:
 * real visits (Web Analytics, which only counts pages that ran in a
 * browser) and, for the last day, how many page requests were bots.
 *
 * Behind the same gate as the rest of /admin (`isAdmin`): a Cloudflare Access sign-in.
 * The Cloudflare token stays on the Worker (`CF_ANALYTICS_TOKEN`) and only
 * ever reads analytics.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

type Row = { n: number; key: string };

/* The zone query's answer. */
type Viewer = {
  zones: { httpRequestsAdaptiveGroups: { count: number; dimensions: { userAgent: string } }[] }[];
};

export async function GET(request: Request) {
  const { env } = await getCloudflareContext({ async: true });
  const denied = await refuseAdmin(request, env);
  if (denied) return denied;
  // Held in a const: the check above does not narrow `env` inside `gql`,
  // which failed the production type check.
  const key = env.CF_ANALYTICS_TOKEN;
  if (!key) return json({ error: "No CF_ANALYTICS_TOKEN on this Worker yet." }, 503);

  const gql = (query: string) => cloudflare(key)<Viewer>(query);
  const now = new Date();
  const ago = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();

  const rum = async (dim: string, limit = 12): Promise<Row[]> => {
    const groups = await rumVisits(key, dim, ago(7), now.toISOString(), limit);
    return groups.map((g) => ({
      n: g.sum.visits,
      key: Object.values(g.dimensions).join(" "),
    }));
  };

  try {
    const [days, sources, pages, devices, zone, google, bing, funnel, bySource, where, app] = await Promise.all([
      rum("date", 8),
      rum("refererHost"),
      rum("requestPath", 10),
      rum("deviceType", 4),
      gql(
        `{viewer{zones(filter:{zoneTag:"${ZONE}"}){httpRequestsAdaptiveGroups(limit:500,filter:{datetime_geq:"${ago(1)}",datetime_lt:"${now.toISOString()}",requestSource:"eyeball",edgeResponseContentTypeName:"html"},orderBy:[count_DESC]){count dimensions{userAgent}}}}}`,
      ),
      searchConsole(env.GSC_OAUTH),
      bingWebmaster(env.BING_API_KEY),
      bookingFunnel(key),
      funnelBySource(key),
      visitorsWhere(key),
      instagramApp(key),
    ]);

    const botLike = BOT_UA;
    let bots = 0;
    const topBots: Row[] = [];
    for (const a of zone.zones[0].httpRequestsAdaptiveGroups) {
      const ua = a.dimensions.userAgent;
      if (!botLike.test(ua)) continue;
      bots += a.count;
      topBots.push({
        n: a.count,
        key: ua.match(/([A-Za-z-]*(?:bot|Agent|Extended|curl|HeadlessChrome)[\w./-]*)/i)?.[1] ?? (ua || "(no user agent)"),
      });
    }

    return json({
      at: now.toISOString(),
      visits: days.reduce((s, d) => s + d.n, 0),
      days: days.sort((a, b) => a.key.localeCompare(b.key)),
      sources: splitApp(sources.filter((s) => s.key !== SITE_HOST), app),
      pages: pages.filter((p) => p.n > 0),
      devices,
      bots,
      topBots: topBots.slice(0, 6),
      google,
      bing,
      funnel,
      bySource,
      where,
      // From KV only: the booking Worker's daily run asks Instagram (`lib/analytics/ig-taps.ts`).
      igTaps: await readTaps(env.INBOX, now),
    });
  } catch (e) {
    return upstreamError("traffic", e, errorText(e));
  }
}

/* The booking and contact funnel over the tab's seven days: each step's count
   from the beacon's events (`lib/analytics/beacon.ts`), zero for a step not
   seen yet, and for a dataset with no data at all. Its own failure shows in its
   own block, so Cloudflare's numbers still show. */
async function bookingFunnel(key: string) {
  const counts = Object.fromEntries(EVENTS.map((e) => [e, 0])) as Record<(typeof EVENTS)[number], number>;
  try {
    const rows = await engineSql<{ step: string; n: number | string }>(
      key,
      `SELECT blob3 AS step, SUM(_sample_interval) AS n FROM ${BEACON_DATASET} WHERE ${COUNTED} AND blob2 = 'event' AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY step`,
    );
    for (const r of rows) if (r.step in counts) counts[r.step as keyof typeof counts] = Math.round(Number(r.n)) || 0;
    return counts;
  } catch (e) {
    const message = errorText(e);
    return /unknown|not found|does not exist/i.test(message) ? counts : { error: message };
  }
}

/* The same funnel by where the visit began (`lib/analytics/source.ts`): visits and the booking steps per source,
   for 7 and 28 days, from the beacon rows that carry a first touch. Rows from before it shipped carry none, so
   `since` says when the first one was written. */
async function funnelBySource(key: string) {
  const none = { since: null, d7: foldSources([]), d28: foldSources([]) };
  try {
    const [rows, first] = await Promise.all([
      engineSql<SourceRow & { d7: number | string; d28: number | string }>(
        key,
        `SELECT blob6 AS src, blob2 AS kind, blob3 AS step, SUM(IF(timestamp > NOW() - INTERVAL '7' DAY, _sample_interval, 0)) AS d7, SUM(_sample_interval) AS d28 FROM ${BEACON_DATASET} WHERE ${COUNTED} AND blob6 != '' AND timestamp > NOW() - INTERVAL '28' DAY AND (blob2 = 'event' OR (blob2 = 'view' AND blob5 = 'new')) GROUP BY src, kind, step`,
      ),
      engineSql<{ since: string | null }>(key, `SELECT MIN(timestamp) AS since FROM ${BEACON_DATASET} WHERE ${COUNTED} AND blob6 != ''`),
    ]);
    const at = (field: "d7" | "d28") => foldSources(rows.map((r) => ({ ...r, n: r[field] })));
    return { since: first[0]?.since ? String(first[0].since) : null, d7: at("d7"), d28: at("d28") };
  } catch (e) {
    const message = errorText(e);
    return /unknown|not found|does not exist/i.test(message) ? none : { error: message };
  }
}

/* "Where from" is Cloudflare's referrer hosts, and an empty one is direct or the Instagram app, which it cannot tell
   apart. The beacon can (`inInstagramApp`): its count of Instagram-app sessions in the same seven days is taken out of
   the empty row and shown as its own. Only visitors who allow the beacon are counted, so it never takes out more than
   were there, and may leave some Instagram visits in "direct". */
function splitApp(sources: Row[], app: number): Row[] {
  const out = sources.flatMap((s) => {
    if (s.key) return [s];
    const ig = Math.min(app, s.n);
    return [...(ig ? [{ n: ig, key: "Instagram app" }] : []), { n: s.n - ig, key: ig ? "direct" : "direct / Instagram app" }];
  });
  return out.filter((s) => s.n > 0).sort((a, b) => b.n - a.n);
}

/* Sessions that began in Instagram's in-app browser, last 7 days. A failed query leaves "Where from" as Cloudflare gave it. */
async function instagramApp(key: string) {
  try {
    const rows = await engineSql<{ n: number | string }>(
      key,
      `SELECT SUM(_sample_interval) AS n FROM ${BEACON_DATASET} WHERE blob2 = 'view' AND blob5 = 'new' AND blob12 = 'app' AND timestamp > NOW() - INTERVAL '7' DAY`,
    );
    return Math.round(Number(rows[0]?.n)) || 0;
  } catch {
    return 0;
  }
}

/* Where the last 7 days' visits were, by country and city (`lib/analytics/where.ts`), one row per session start from the
   beacon (blob9 to 11, Cloudflare's placing of the request, never the address). Rows from before it shipped carry no
   place, so `since` says when the first one was written. */
async function visitorsWhere(key: string) {
  const none = { since: null, ...foldWhere([]) };
  try {
    const [rows, first] = await Promise.all([
      engineSql<WhereRow>(
        key,
        `SELECT blob9 AS country, blob10 AS city, blob11 AS region, SUM(_sample_interval) AS n FROM ${BEACON_DATASET} WHERE ${COUNTED} AND blob2 = 'view' AND blob5 = 'new' AND blob9 != '' AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY country, city, region ORDER BY n DESC LIMIT 500`,
      ),
      engineSql<{ since: string | null }>(key, `SELECT MIN(timestamp) AS since FROM ${BEACON_DATASET} WHERE ${COUNTED} AND blob9 != ''`),
    ]);
    return { since: first[0]?.since ? String(first[0].since) : null, ...foldWhere(rows) };
  } catch (e) {
    const message = errorText(e);
    return /unknown|not found|does not exist/i.test(message) ? none : { error: message };
  }
}

/* Google Search, last 28 days, from Search Console. `GSC_OAUTH` is
   `{client_id, client_secret, refresh_token}` for hello@, read-only
   (webmasters.readonly), made once by `scripts/gsc-auth.mjs`. Its own
   failure is reported in its own block, so Cloudflare's numbers still show. */
async function searchConsole(secret?: string) {
  if (!secret) return { error: "Search Console not connected yet." };
  try {
    const ask = await gsc(secret);
    // Search Console is about three days behind, so the window ends there.
    const day = (n: number) => new Date(Date.now() - n * DAY_MS).toISOString().slice(0, 10);
    const query = (dimensions: string[], rowLimit = 10) => ask({ startDate: day(30), endDate: day(2), dimensions, rowLimit });
    const [total, queries, pages] = await Promise.all([query([]), query(["query"]), query(["page"])]);
    const t = total[0];
    const rows = (list: typeof queries) =>
      list.map((r) => ({
        key: sitePath(r.keys![0]),
        clicks: r.clicks,
        impressions: r.impressions,
        position: Math.round(r.position * 10) / 10,
      }));
    return {
      clicks: t?.clicks ?? 0,
      impressions: t?.impressions ?? 0,
      position: t ? Math.round(t.position * 10) / 10 : null,
      queries: rows(queries),
      pages: rows(pages),
    };
  } catch (e) {
    return { error: errorText(e) };
  }
}

/* Bing, last 28 days, from Bing Webmaster Tools' API with `BING_API_KEY`
   (Settings > API access there). Bing has no overall rank, so the headline
   rank is left out; per search and per page it is Bing's average position. */
async function bingWebmaster(key?: string) {
  if (!key) return { error: "Bing Webmaster Tools not connected yet." };
  try {
    const call = async (method: string) => {
      const res = await outbound(
        `https://ssl.bing.com/webmaster/api.svc/json/${method}?siteUrl=${encodeURIComponent("https://juliangigola.com/")}&apikey=${encodeURIComponent(key.trim())}`,
      );
      const text = await res.text();
      let r: { d?: Record<string, unknown>[]; Message?: string };
      try {
        r = JSON.parse(text);
      } catch {
        throw new HttpError(`Bing answered ${res.status}: ${text.slice(0, 160) || "(empty)"}`, res.status);
      }
      if (!r.d) throw new Error(r.Message ?? `Bing answered ${res.status}`);
      return r.d;
    };
    // Bing's dates arrive as "/Date(1759017600000-0700)/".
    const since = Date.now() - 28 * DAY_MS;
    const recent = (rows: Record<string, unknown>[]) => rows.filter((r) => Number(String(r.Date).match(/\d+/)?.[0] ?? 0) >= since);
    const [traffic, queries, pages] = await Promise.all([call("GetRankAndTrafficStats"), call("GetQueryStats"), call("GetPageStats")]);
    const sum = (rows: Record<string, unknown>[], field: string) => rows.reduce((s, r) => s + Number(r[field] ?? 0), 0);
    const group = (rows: Record<string, unknown>[], field: string) => {
      const by = new Map<string, { clicks: number; impressions: number; pos: number; n: number }>();
      for (const r of recent(rows)) {
        const k =
          String(r[field])
            .replace(/^https?:\/\//, "")
            .replace(/^juliangigola\.com(?=\/)/, "") || "/";
        const g = by.get(k) ?? { clicks: 0, impressions: 0, pos: 0, n: 0 };
        g.clicks += Number(r.Clicks ?? 0);
        g.impressions += Number(r.Impressions ?? 0);
        g.pos += Number(r.AvgImpressionPosition ?? 0);
        g.n += 1;
        by.set(k, g);
      }
      return [...by]
        .map(([key, g]) => ({ key, clicks: g.clicks, impressions: g.impressions, position: Math.round((g.pos / g.n) * 10) / 10 }))
        .sort((a, b) => b.impressions - a.impressions)
        .slice(0, 10);
    };
    const t = recent(traffic);
    return {
      clicks: sum(t, "Clicks"),
      impressions: sum(t, "Impressions"),
      position: null,
      queries: group(queries, "Query"),
      pages: group(pages, "Query"),
    };
  } catch (e) {
    // Bing refuses Cloudflare's shared servers outright, so the Agentic OS
    // dashboard on Julian's PC asks it instead.
    const message = errorText(e);
    return {
      error: /ThrottleIP/.test(message)
        ? "Bing blocks requests from Cloudflare's servers. Bing's numbers are on the Agentic OS dashboard on the PC."
        : message,
    };
  }
}
