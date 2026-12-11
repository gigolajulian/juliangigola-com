import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStore, fakeLock } from "../fakes";
import { bodyHtml, mime } from "@/lib/leads/mail/build";
import {
  HIT_CAP,
  lastHits,
  latestByLead,
  mailState,
  noteBounce,
  noteDraft,
  noteHit,
  noteSent,
  proxyOf,
  readTrack,
  safeTarget,
  signTrack,
  verifyTrack,
  wraps,
  type TrackHit,
  type TrackRecord,
} from "@/lib/leads/mail/track";
import { trackChange, type Msg } from "@/lib/leads/sync/gmail-sync";
import { BookingLock } from "@/worker/booking-lock";
import { lookForBounce, worthLooking } from "@/lib/leads/mail/bounce";
import { forgetToken } from "@/lib/google";
import { mailTrack } from "@/worker/index";

/* Phase 2 of the Leads email plan: the open pixel, the click redirect, the
   signed ids, and the sync's sent and bounce marks. MAIL PROTO's
   worker/test.mjs cases are ported here. */

const KEY = "test-booking-secret";
const T = "0123456789abcdef01234567";

describe("signed ids", () => {
  it("signs with the key under a mail: prefix and verifies only our own", async () => {
    const id = (await signTrack(KEY, T))!;
    expect(id).toBe(`${T}.${createHmac("sha256", KEY).update(`mail:${T}`).digest("hex").slice(0, 16)}`);
    expect(await verifyTrack(KEY, id)).toBe(T);
    expect(await verifyTrack("other", id)).toBeNull();
    expect(await verifyTrack(KEY, `${T}.0000000000000000`)).toBeNull();
    expect(await verifyTrack(KEY, "../etc")).toBeNull();
    expect(await verifyTrack(undefined, id)).toBeNull();
    expect(await signTrack(KEY, "not-hex")).toBeNull();
    expect(await signTrack(undefined, T)).toBeNull();
  });
});

describe("where a click may go", () => {
  it("only https on juliangigola.com or a subdomain", () => {
    expect(safeTarget("https://juliangigola.com/book")).toBe("https://juliangigola.com/book");
    expect(safeTarget("https://www.juliangigola.com/a?b=1")).toBe("https://www.juliangigola.com/a?b=1");
    for (const bad of [
      "https://juliangigola.com.evil.com/",
      "https://juliangigola.com@evil.com/",
      "//evil.com",
      "http://juliangigola.com/",
      "javascript:alert(1)",
      "https://evil.com/?juliangigola.com",
      "https://xjuliangigola.com/",
      "https://juliangigola.com:8443/",
      null,
      "",
    ])
      expect(safeTarget(bad), String(bad)).toBeNull();
  });

  it("wraps only his public pages: no query, no client token paths, nobody else's site", () => {
    expect(wraps("https://juliangigola.com/portfolio")).toBe(true);
    expect(wraps("https://juliangigola.com/")).toBe(true);
    for (const no of [
      "https://juliangigola.com/portfolio?x=1",
      "https://juliangigola.com/portfolio#top",
      "https://juliangigola.com/proof/abc",
      "https://juliangigola.com/delivery/abc",
      "https://juliangigola.com/booking/abc",
      "https://juliangigola.com/contract/abc",
      "https://juliangigola.com/m/c/x",
      "https://instagram.com/juliangigola",
    ])
      expect(wraps(no), no).toBe(false);
  });

  it("flags mail provider proxies", () => {
    expect(proxyOf("Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0 (via ggpht.com GoogleImageProxy)", 15169)).toBe(
      "google-proxy",
    );
    expect(proxyOf("Mozilla/5.0", 714)).toBe("apple-mpp");
    expect(proxyOf("Mozilla/5.0", 7018)).toBe("apple-mpp");
    expect(proxyOf("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15", 7018)).toBeNull();
  });
});

describe("a tracked email", () => {
  const text = "Hi Ana,\n\nThe work: https://juliangigola.com/portfolio and your gallery https://juliangigola.com/proof/tok\n\nThanks,";

  it("sends public links through the tracker and ends with the pixel; the text shown stays as typed", async () => {
    const mark = (await signTrack(KEY, T))!;
    const html = bodyHtml(text, "<div>SIG</div>", mark);
    expect(html).toContain(
      `href="https://juliangigola.com/m/c/${mark}?u=https%3A%2F%2Fjuliangigola.com%2Fportfolio">https://juliangigola.com/portfolio</a>`,
    );
    expect(html).toContain(`href="https://juliangigola.com/proof/tok">`);
    expect(
      html.endsWith(
        `<img src="https://juliangigola.com/m/o/${mark}.gif" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px;">`,
      ),
    ).toBe(true);
    expect(html.indexOf("SIG")).toBeLessThan(html.indexOf("/m/o/"));
  });

  it("leaves the plain-text part and an untracked email alone", async () => {
    const mark = (await signTrack(KEY, T))!;
    const out = mime({ to: "a@example.com", subject: "s", text, track: T, mark }, "");
    const parts = [...out.matchAll(/base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g)].map((m) =>
      new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/\r\n/g, "")), (c) => c.charCodeAt(0))),
    );
    expect(parts[0]).not.toContain("/m/");
    expect(parts[0]).toContain("https://juliangigola.com/portfolio ");
    expect(bodyHtml(text, "")).not.toContain("/m/");
  });
});

describe("the tracker in the booking Worker", () => {
  let store: FakeStore;
  let waits: Promise<unknown>[];
  const env = () => ({ BOOKING_SECRET: KEY, BOOKING_LOCK: fakeLock(new BookingLock({ storage: store }, {})) }) as never;
  const ctx = () => ({ waitUntil: (p: Promise<unknown>) => void waits.push(p) });
  const hit = async (path: string, ua = "Mozilla/5.0 (Macintosh) Safari") => {
    const res = await mailTrack(new Request(`https://juliangigola.com${path}`, { headers: { "user-agent": ua } }), env(), ctx());
    await Promise.all(waits);
    return res;
  };

  beforeEach(async () => {
    store = new FakeStore();
    waits = [];
    await noteDraft(store, { track: T, to: "ana@example.com", draftId: "d1", threadId: "t1" });
  });

  it("answers the pixel and keeps an open for our id only", async () => {
    const id = (await signTrack(KEY, T))!;
    const res = await hit(`/m/o/${id}.gif`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/gif");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect((await readTrack(store, T)).hits).toMatchObject([{ kind: "open", proxy: null }]);

    const forged = await hit(`/m/o/${T}.0000000000000000.gif`);
    expect(forged.status).toBe(200);
    expect((await readTrack(store, T)).hits).toHaveLength(1);
  });

  it("redirects a click on juliangigola.com and keeps it; refuses anywhere else", async () => {
    const id = (await signTrack(KEY, T))!;
    const ok = await hit(`/m/c/${id}?u=${encodeURIComponent("https://juliangigola.com/portfolio")}`);
    expect(ok.status).toBe(302);
    expect(ok.headers.get("location")).toBe("https://juliangigola.com/portfolio");
    expect((await readTrack(store, T)).hits).toMatchObject([{ kind: "click", url: "https://juliangigola.com/portfolio" }]);

    expect((await hit(`/m/c/${id}?u=${encodeURIComponent("https://evil.com/")}`)).status).toBe(400);
    expect((await hit(`/m/c/${id}`)).status).toBe(400);
    expect((await readTrack(store, T)).hits).toHaveLength(1);
    expect((await hit("/m/x")).status).toBe(404);
  });

  it("answers its build stamp at /m/build, no-store; the rest of /m stays 404", async () => {
    const res = await mailTrack(new Request("https://juliangigola.com/m/build"), { ...(env() as object), BUILD_SHA: "abc1234", BUILD_VERSION: "3.0.549" } as never, ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(await res.json()).toEqual({ sha: "abc1234", version: "3.0.549" });
    expect(await (await hit("/m/build")).json()).toEqual({ sha: null, version: null });
    expect((await hit("/m/build/x")).status).toBe(404);
    expect((await hit("/m/builds")).status).toBe(404);
  });

  it("drops hits for an email never noted, and past the cap", async () => {
    const other = "fedcba9876543210fedcba98";
    await hit(`/m/o/${await signTrack(KEY, other)}.gif`);
    expect((await readTrack(store, other)).record).toBeNull();
    expect(store.data.size).toBe(2); // the noted draft and its thread, nothing else

    const one: TrackHit = { kind: "open", at: new Date().toISOString(), proxy: null };
    for (let i = 0; i < HIT_CAP + 5; i++) await noteHit(store, T, one);
    expect((await readTrack(store, T)).hits).toHaveLength(HIT_CAP);
  });
});

describe("sent and bounced, from hello@'s Gmail", () => {
  let store: FakeStore;
  beforeEach(async () => {
    store = new FakeStore();
    await noteDraft(store, { track: T, to: "ana@example.com", draftId: "d1", threadId: "t1" });
  });
  const gone = async () => true;
  const msg = (labelIds: string[], headers: Record<string, string>, extra: Partial<Msg> = {}): Msg => ({
    id: "s1",
    threadId: "t1",
    labelIds,
    internalDate: String(Date.parse("2026-12-04T10:00:00Z")),
    payload: { headers: Object.entries(headers).map(([name, value]) => ({ name, value })) },
    ...extra,
  });

  it("marks it sent by its header, then bounced when mailer-daemon points back at its Message-Id", async () => {
    const sent = trackChange(msg(["SENT"], { To: "Ana <ana@example.com>", "X-JG-Track": T, "Message-ID": "<abc@mail.gmail.com>" }));
    expect(await noteSent(store, sent!.sent!, gone)).toBe(T);

    const bounce = trackChange(
      msg(
        ["INBOX"],
        { From: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", "In-Reply-To": "<ABC@mail.gmail.com>" },
        { snippet: "Address not found" },
      ),
    );
    expect(await noteBounce(store, bounce!.bounce!)).toBe(T);
    const { record } = await readTrack(store, T);
    expect(record?.sent).toMatchObject({ id: "s1", messageId: "<abc@mail.gmail.com>" });
    expect(record?.bounced?.reason).toBe("Address not found");
  });

  it("falls back to the draft's thread when the header is gone: same recipient, and only once the draft is gone", async () => {
    const plainSent = (to: string, id = "s1") => trackChange(msg(["SENT"], { To: to }, { id }))!.sent!;
    expect(await noteSent(store, plainSent("someone@else.com"), gone)).toBeNull();
    // He answers by hand in the thread while the tracked draft still waits: not the draft.
    expect(await noteSent(store, plainSent("ana@example.com", "s0"), async () => false)).toBeNull();
    expect((await readTrack(store, T)).record?.sent).toBeUndefined();
    expect(await noteSent(store, plainSent("ana@example.com"), gone)).toBe(T);
    // A later untracked reply in the same thread doesn't move it.
    expect(await noteSent(store, plainSent("ana@example.com", "s2"), gone)).toBeNull();
    expect((await readTrack(store, T)).record?.sent?.id).toBe("s1");
  });

  it("ignores mail that is neither", () => {
    expect(trackChange(msg(["INBOX"], { From: "ana@example.com", "In-Reply-To": "<abc@x>" }))).toBeNull();
    expect(trackChange(msg(["INBOX"], { From: "mailer-daemon@googlemail.com" }))).toBeNull();
  });
});

describe("what the desk will show", () => {
  const sentAt = Date.parse("2026-12-04T10:00:00Z");
  const iso = (ms: number) => new Date(sentAt + ms).toISOString();
  const rec = { track: T, to: "a@x.com", draftId: "d", drafted: iso(-600_000), hits: 0, sent: { at: iso(0), id: "s" } };
  const open = (ms: number): TrackHit => ({ kind: "open", at: iso(ms), proxy: null });

  it("ignores his own preview and the first minute, and calls an open only likely", () => {
    const s = mailState(rec, [open(-1000), open(6000), open(120_000)], sentAt + 5 * 60_000);
    expect(s).toEqual({ state: "sent", at: iso(0), opened: iso(120_000) });
  });

  it("is delivered after 10 minutes with no bounce, and bounced when one arrives", () => {
    expect(mailState(rec, [], sentAt + 10 * 60_000).state).toBe("delivered");
    expect(mailState({ ...rec, bounced: { at: iso(60_000), reason: "x" } }, [], sentAt + 60 * 60_000).state).toBe("bounced");
    expect(mailState({ ...rec, sent: undefined }, [open(0)]).state).toBe("drafted");
  });

  it("counts a click as certain", () => {
    expect(mailState(rec, [{ kind: "click", at: iso(1000), proxy: null, url: "https://juliangigola.com/" }], sentAt + 2000).clicked).toBe(
      iso(1000),
    );
  });
});

describe("phase 3: the lead list and the quick bounce look", () => {
  const rec = (to: string, track: string, drafted: string, sent?: string): TrackRecord => ({
    track,
    to,
    draftId: "d",
    drafted,
    hits: 0,
    ...(sent ? { sent: { at: sent, id: "s" } } : {}),
  });

  it("picks each lead's latest email, by its send, else its draft", () => {
    const a1 = rec("a@x.com", "a".repeat(24), "2026-12-01T00:00:00Z", "2026-12-01T01:00:00Z");
    const a2 = rec("a@x.com", "b".repeat(24), "2026-12-02T00:00:00Z");
    const b1 = rec("b@x.com", "c".repeat(24), "2026-12-01T00:00:00Z");
    const m = latestByLead([a1, a2, b1]);
    expect(m.get("a@x.com")?.track).toBe(a2.track);
    expect(m.get("b@x.com")?.track).toBe(b1.track);
  });

  it("keeps the latest open and click past the cap, enough for the dot", async () => {
    const store = new FakeStore();
    await noteDraft(store, { track: T, to: "a@x.com", draftId: "d", threadId: "t" });
    for (let i = 0; i < HIT_CAP; i++) await noteHit(store, T, { kind: "open", at: "2026-12-04T10:00:00.000Z", proxy: null });
    expect(await noteHit(store, T, { kind: "click", at: "2026-12-04T11:00:00.000Z", proxy: null })).toBe(false);
    const { record } = await readTrack(store, T);
    expect(lastHits(record!)).toMatchObject([
      { kind: "open", at: "2026-12-04T10:00:00.000Z" },
      { kind: "click", at: "2026-12-04T11:00:00.000Z" },
    ]);
  });

  it("learns the Message-Id from a later sighting of the same sent copy", async () => {
    const store = new FakeStore();
    await noteDraft(store, { track: T, to: "a@x.com", draftId: "d", threadId: "t" });
    const base = { track: T, to: ["a@x.com"], at: "2026-12-04T10:00:00Z", id: "s1" };
    await noteSent(store, base, async () => true);
    await noteSent(store, { ...base, messageId: "<m@x>" }, async () => true);
    expect(await noteBounce(store, { refs: ["<m@x>"], at: "2026-12-04T10:01:00Z", reason: "no such user" })).toBe(T);
  });

  it("looks in Gmail for a bounce naming the sent copy, only in the first 15 minutes", async () => {
    const now = Date.parse("2026-12-04T10:05:00Z");
    const r = rec("a@x.com", T, "2026-12-04T09:00:00Z", "2026-12-04T10:00:00Z");
    expect(worthLooking(r, now)).toBe(true);
    expect(worthLooking(r, now + 15 * 60_000)).toBe(false);
    expect(worthLooking({ ...r, bounced: { at: "x", reason: "y" } }, now)).toBe(false);

    forgetToken();
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
      if (url.includes("/messages/s?")) return Response.json({ id: "s", payload: { headers: [{ name: "Message-ID", value: "<sent@x>" }] } });
      if (url.includes("/messages?q=")) return Response.json({ messages: [{ id: "other" }, { id: "b1" }] });
      if (url.includes("/messages/other?")) return Response.json({ id: "other", payload: { headers: [{ name: "In-Reply-To", value: "<else@x>" }] } });
      return Response.json({
        id: "b1",
        internalDate: String(now),
        snippet: "Address not found",
        payload: { headers: [{ name: "In-Reply-To", value: "<SENT@x>" }] },
      });
    });
    const found = await lookForBounce(JSON.stringify({ client_id: "a", client_secret: "b", refresh_token: "c" }), r.sent!);
    vi.unstubAllGlobals();
    expect(found.messageId).toBe("<sent@x>");
    expect(found.bounce).toMatchObject({ refs: ["<SENT@x>"], reason: "Address not found" });
    expect(decodeURIComponent(asked.find((u) => u.includes("q="))!)).toContain(`after:${Date.parse("2026-12-04T10:00:00Z") / 1000 - 60}`);
  });
});
