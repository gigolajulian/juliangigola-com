import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanHours, EVENTS } from "@/lib/booking/rules";
import { forgetToken } from "@/lib/google";
import { localIso, startsFor, instantIn } from "@/lib/booking/slots";

/* The site's own open times (`lib/booking/slots.ts`, `app/api/slots`): the rules,
   minus what hello@'s calendar says is busy, in the visitor's
   zone, grouped by day. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));
const { GET } = await import("@/app/api/slots/route");

// Wednesday 2026-11-18, 10 AM Pacific (PST, UTC-8).
const WED10 = Date.parse("2026-11-18T18:00:00Z");
const NOW = WED10 - 7 * 864e5;
let busy: { start: string; end: string }[];
let asked: { timeMin: string; timeMax: string }[];
let shifts: { summary: string; status?: string; start: { date?: string; dateTime?: string }; end: { date?: string; dateTime?: string } }[];

beforeEach(() => {
  forgetToken();
  busy = [];
  shifts = [];
  asked = [];
  ctx.env = {
    DOWNLOAD_LIMIT: { limit: async () => ({ success: true }) },
    GCAL_OAUTH: JSON.stringify({ client_id: "a", client_secret: "b", refresh_token: "c" }),
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
    if (url.includes("/events?")) return Response.json({ items: shifts });
    asked.push(JSON.parse(String(init?.body)));
    return Response.json({ calendars: { primary: { busy } } });
  });
});

describe("startsFor", () => {
  it.each(["portraits", "headshots", "graduation", "digitals", "model-test"])(
    "offers %s Wed to Sun, every hour 10 AM to 7 PM Pacific",
    (slug) => {
      const day = startsFor(EVENTS[slug], [], WED10 - 36e5 * 10, WED10 + 864e5 - 36e5 * 10, NOW);
      expect(day.map((s) => localIso(s, "America/Los_Angeles").slice(11, 16))).toEqual([
        "10:00",
        "11:00",
        "12:00",
        "13:00",
        "14:00",
        "15:00",
        "16:00",
        "17:00",
        "18:00",
        "19:00",
      ]);
      // Monday and Tuesday are closed.
      expect(startsFor(EVENTS[slug], [], WED10 - 2 * 864e5 - 10 * 36e5, WED10 - 10 * 36e5, NOW - 7 * 864e5)).toEqual([]);
    },
  );

  it("keeps an hour before and after a shoot clear of anything busy, to travel", () => {
    const b = [{ start: WED10 + 3 * 36e5, end: WED10 + 4 * 36e5 }]; // 1 to 2 PM busy
    const day = startsFor(EVENTS.portraits, b, WED10, WED10 + 8 * 36e5, NOW).map((s) => (s - WED10) / 36e5);
    // 10:00 ends at 11:30, an hour and a half before; 11:00 ends at 12:30, too close; 3 PM starts an hour after 2.
    expect(day).toEqual([0, 5, 6, 7]);
    // A call has no travel.
    expect(startsFor(EVENTS["music-call"], b, WED10 + 2 * 36e5, WED10 + 5 * 36e5, NOW).map((s) => (s - WED10) / 36e5)).toEqual([
      2, 2.5, 4, 4.5,
    ]);
  });

  it("holds the notice and how far ahead", () => {
    expect(startsFor(EVENTS.portraits, [], WED10, WED10 + 864e5, WED10 - 47 * 36e5)[0]).toBe(WED10 + 36e5);
    expect(startsFor(EVENTS.editorial, [], WED10, WED10 + 36e5, WED10 - 25 * 36e5)).toEqual([WED10, WED10 + 18e5]);
    expect(startsFor(EVENTS.portraits, [], WED10, WED10 + 36e5, WED10 - 181 * 864e5)).toEqual([]);
  });

  it.each(["consultation", "music-call", "wedding-call"])("offers a %s 6 hours away, never 5h59m", (slug) => {
    const at = (ahead: number) => startsFor(EVENTS[slug], [], WED10, WED10 + 1, WED10 - ahead * 6e4);
    expect(at(359)).toEqual([]);
    expect(at(360)).toEqual([WED10]);
  });

  it("follows Julian's hours: the week he set, and single dates", () => {
    const hm = (xs: number[]) => xs.map((s) => localIso(s, "America/Los_Angeles").slice(5, 16));
    const hours = {
      week: [null, null, null, [720, 900], null, null, null] as const,
      days: { "2026-11-16": [480, 600] as const, "2026-11-25": null },
    };
    const two = (from: number) =>
      hm(startsFor(EVENTS.portraits, [], from, from + 864e5, NOW - 7 * 864e5, { week: [...hours.week], days: hours.days }));
    // A Monday opened 8 to 10.
    expect(two(WED10 - 2 * 864e5 - 10 * 36e5)).toEqual(["11-16T08:00", "11-16T09:00", "11-16T10:00"]);
    // Wednesday now 12 to 3; the next Wednesday closed.
    expect(two(WED10 - 10 * 36e5)).toEqual(["11-18T12:00", "11-18T13:00", "11-18T14:00", "11-18T15:00"]);
    expect(two(WED10 + 7 * 864e5 - 10 * 36e5)).toEqual([]);
  });

  it("takes only well-formed hours, and drops past dates", () => {
    const week = [null, null, null, [600, 1140], null, null, null];
    expect(cleanHours({ week, days: { "2026-11-01": null, "2026-11-20": [600, 720] } }, "2026-11-04")).toEqual({
      week,
      days: { "2026-11-20": [600, 720] },
    });
    expect(cleanHours({ week: week.slice(1) }, "2026-11-04")).toBeNull();
    expect(cleanHours({ week: [[700, 600], ...week.slice(1)] }, "2026-11-04")).toBeNull();
    expect(cleanHours({ week: [[600, 610], ...week.slice(1)] }, "2026-11-04")).toBeNull();
    // One start only: the first is the last.
    expect(cleanHours({ week: [[1140, 1140], ...week.slice(1)] }, "2026-11-04")?.week[0]).toEqual([1140, 1140]);
    expect(cleanHours({ week, days: { tomorrow: null } }, "2026-11-04")).toBeNull();
  });

  it("follows the clocks across daylight time", () => {
    // Sunday 2026-03-08, the day PDT starts: 10 AM is UTC-7.
    expect(instantIn(2026, 3, 8, 600)).toBe(Date.parse("2026-03-08T17:00:00Z"));
    expect(instantIn(2026, 3, 7, 600)).toBe(Date.parse("2026-03-07T18:00:00Z"));
    expect(localIso(Date.parse("2026-03-08T17:00:00Z"), "Europe/Paris")).toBe("2026-03-08T18:00:00+01:00");
  });

  it("follows the clocks back when daylight time ends", () => {
    // Sunday 2026-11-01, the day PST starts: 10 AM is UTC-8, the day before UTC-7.
    expect(instantIn(2026, 11, 1, 600)).toBe(Date.parse("2026-11-01T18:00:00Z"));
    expect(instantIn(2026, 10, 31, 600)).toBe(Date.parse("2026-10-31T17:00:00Z"));
    // Paris fell back a week earlier, so for that week the gap is eight hours, not nine.
    expect(localIso(Date.parse("2026-10-27T17:00:00Z"), "Europe/Paris")).toBe("2026-10-27T18:00:00+01:00");
    expect(localIso(Date.parse("2026-11-02T18:00:00Z"), "America/Los_Angeles")).toBe("2026-11-02T10:00:00-08:00");
  });
});

describe("GET /api/slots", () => {
  const get = (q: string) => GET(new Request(`https://juliangigola.com/api/slots?${q}`));

  it("answers slots by day, in the visitor's zone, minus busy time", async () => {
    vi.setSystemTime(NOW);
    busy = [{ start: "2026-11-18T18:00:00Z", end: "2026-11-18T19:00:00Z" }];
    const r = await (await get("slug=portraits&start=2026-11-18&end=2026-11-18&timeZone=America/New_York")).json();
    expect(r).toMatchObject({ title: "Portraits", length: 90, where: true });
    expect(r.slots["2026-11-18"][0]).toBe("2026-11-18T15:00:00-05:00");
    expect(Object.keys(r.slots)).toEqual(["2026-11-18"]);
    vi.useRealTimers();
  });

  it("keeps the same Pacific hours on both sides of the clocks going back", async () => {
    vi.setSystemTime(Date.parse("2026-10-20T18:00:00Z"));
    busy = [];
    const first = async (day: string) =>
      (await (await get(`slug=portraits&start=${day}&end=${day}&timeZone=UTC`)).json()).slots[day]?.[0] as string;
    const [before, after] = [await first("2026-10-28"), await first("2026-11-04")];
    expect(localIso(Date.parse(before), "America/Los_Angeles").slice(11, 16)).toBe(
      localIso(Date.parse(after), "America/Los_Angeles").slice(11, 16),
    );
    // The same wall time is an hour later in UTC once PST starts.
    expect(Date.parse(after) - Date.parse("2026-11-04T00:00:00Z") - (Date.parse(before) - Date.parse("2026-10-28T00:00:00Z"))).toBe(3600e3);
    vi.useRealTimers();
  });

  it("closes the whole day of an SGH shift, timed or all day", async () => {
    vi.setSystemTime(NOW);
    shifts = [
      // An afternoon shift still closes the morning.
      { summary: "Work - SGH", start: { dateTime: "2026-11-18T14:30:00-08:00" }, end: { dateTime: "2026-11-18T22:15:00-08:00" } },
      { summary: "Work - SGH", start: { date: "2026-11-20" }, end: { date: "2026-11-21" } },
      { summary: "Work - SGH", status: "cancelled", start: { date: "2026-11-21" }, end: { date: "2026-11-22" } },
      { summary: "Dinner, not a shift", start: { date: "2026-11-22" }, end: { date: "2026-11-23" } },
    ];
    const r = await (await get("slug=portraits&start=2026-11-18&end=2026-11-22&timeZone=America/Los_Angeles")).json();
    expect(Object.keys(r.slots)).toEqual(["2026-11-19", "2026-11-21", "2026-11-22"]);
    vi.useRealTimers();
  });

  it("refuses a bad request, and says when it is off or Google is down", async () => {
    expect((await get("slug=nope&start=2026-11-18&end=2026-11-18")).status).toBe(400);
    expect((await get("slug=portraits&start=x&end=2026-11-18")).status).toBe(400);
    expect((await get("slug=portraits&start=2026-11-18&end=2026-11-18&timeZone=Mars/Base")).status).toBe(400);
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    expect((await get("slug=portraits&start=2026-11-18&end=2026-11-18")).status).toBe(502);
    ctx.env = {};
    expect((await get("slug=portraits&start=2026-11-18&end=2026-11-18")).status).toBe(503);
  });

  it("asks freeBusy in pieces Google accepts", async () => {
    await get("slug=music-call&start=2026-11-04&end=2027-03-04");
    expect(asked.length).toBeGreaterThan(1);
    for (const a of asked) expect(Date.parse(a.timeMax) - Date.parse(a.timeMin)).toBeLessThanOrEqual(60 * 864e5);
  });
});
