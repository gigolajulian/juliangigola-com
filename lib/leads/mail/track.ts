import type { Store } from "@/lib/booking/engine";

/* ── email tracking: who opened, who clicked, what bounced ───────
 * Ported from MAIL PROTO's worker (pixel, click redirect, signed ids) and
 * mail.py (bounce by In-Reply-To). A tracked draft carries its bare id in
 * the X-JG-Track header and a signed id ("<track>.<hmac>") in its HTML: a
 * 1x1 pixel at juliangigola.com/m/o/<id>.gif and his juliangigola.com links
 * through /m/c/<id>?u=. The booking Worker serves both (`worker/index.ts`)
 * and keeps the hits in the lock's storage under "mail:". Ids are signed
 * with BOOKING_SECRET (both Workers hold it) under a "mail:" prefix, so a
 * stranger can't write hits and the key signs nothing else's ids.
 * Hits are stored raw (kind, time, proxy flag, the click's target, a short
 * user agent; no IP) and read by `mailState`: a hit before the send is his
 * own draft preview, opens in the first minute are ignored, and an open is
 * only ever "likely". Visible to nobody yet: the desk line is phase 3.
 * ─────────────────────────────────────────────────────────────── */

export const TRACK_BASE = "https://juliangigola.com/m";
/** Hits kept per email: a reader reloading the pixel can't grow storage without end. */
export const HIT_CAP = 100;
const OPEN_GRACE_MS = 60_000;
const DELIVERED_MS = 10 * 60_000;
const TRACK_RE = /^[0-9a-f]{24}$/;
const SIGNED_RE = /^([0-9a-f]{24})\.([0-9a-f]{16})$/;

async function hmac(secret: string, track: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`mail:${track}`)));
  return [...sig.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A new bare track id: 24 hex. */
export const newTrack = () => crypto.randomUUID().replace(/-/g, "").slice(0, 24);

/** The id that goes into the email: "<track>.<16 hex hmac>". */
export async function signTrack(secret: string | undefined, track: string) {
  if (!secret || !TRACK_RE.test(track)) return null;
  return `${track}.${await hmac(secret, track)}`;
}

/** The bare track id when `signed` is one of ours, else null. Only lets a hit be stored; a forged one needs the key. */
export async function verifyTrack(secret: string | undefined, signed: string) {
  const m = SIGNED_RE.exec(signed);
  if (!m || !secret) return null;
  return (await hmac(secret, m[1])) === m[2] ? m[1] : null;
}

/** The click's target when it is an https link on juliangigola.com or a subdomain, else null. */
export function safeTarget(raw: string | null) {
  let u: URL;
  try {
    u = new URL(raw ?? "");
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const h = u.hostname.toLowerCase();
  return h === "juliangigola.com" || h.endsWith(".juliangigola.com") ? u.href : null;
}

/** Paths that carry a client's token or are private: never wrapped, so a token never lands in the tracker's request or its hits. */
const PRIVATE = /^\/(proof|delivery|booking|contract|visit|admin|api|m)(\/|$)/;

/** Whether a link he typed goes through the click tracker: his own site, a public page, no query or fragment. */
export function wraps(href: string) {
  const t = safeTarget(href);
  if (!t) return false;
  const u = new URL(t);
  return !u.search && !u.hash && !PRIVATE.test(u.pathname);
}

/** The tracked href for one of his links. */
export const clickUrl = (signed: string, href: string) => `${TRACK_BASE}/c/${signed}?u=${encodeURIComponent(href)}`;
/** The open pixel, last in the HTML. */
export const pixel = (signed: string) =>
  `<img src="${TRACK_BASE}/o/${signed}.gif" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px;">`;

/** Fetches from a mail provider's proxy rather than the reader's device. shortcut: the UAs and ASNs seen in the prototype's real test; extend when new proxies show up. */
export function proxyOf(ua: string, asn?: number) {
  if (/GoogleImageProxy|ggpht\.com/i.test(ua)) return "google-proxy";
  if (asn === 714 || asn === 6185) return "apple-mpp"; // Apple's own networks
  if (/^Mozilla\/5\.0$/.test(ua.trim())) return "apple-mpp";
  return null;
}

/* ── stored in the booking lock, under "mail:" ── */

export type TrackHit = { kind: "open" | "click"; at: string; proxy: string | null; ua?: string; url?: string };
export type TrackRecord = {
  track: string;
  to: string;
  draftId: string;
  threadId?: string;
  drafted: string;
  subject?: string;
  hits: number;
  /** The latest open and click, kept past the cap too: enough for the lead list without reading every hit. */
  lastOpen?: string;
  lastClick?: string;
  sent?: { at: string; id: string; messageId?: string };
  bounced?: { at: string; reason: string };
};

const recKey = (t: string) => `mail:t:${t}`;
const hitPrefix = (t: string) => `mail:h:${t}:`;
const midKey = (mid: string) => `mail:m:${mid.trim().toLowerCase()}`;
const threadKey = (id: string) => `mail:th:${id}`;

/** Notes a tracked draft (made or edited). Keeps what an earlier save or the sync already found. */
export async function noteDraft(
  store: Store,
  d: { track: string; to: string; draftId: string; threadId?: string; subject?: string },
  now = new Date(),
) {
  const was = await store.get<TrackRecord>(recKey(d.track));
  await store.put(recKey(d.track), { hits: 0, drafted: now.toISOString(), ...was, ...d });
  if (d.threadId) await store.put(threadKey(d.threadId), d.track);
}

/** Keeps one open or click for a track we issued; drops it past the cap or when no draft was noted. */
export async function noteHit(store: Store, track: string, hit: TrackHit) {
  const r = await store.get<TrackRecord>(recKey(track));
  if (!r) return false;
  const last = hit.kind === "open" ? { lastOpen: hit.at } : { lastClick: hit.at };
  if (r.hits >= HIT_CAP) return await store.put(recKey(track), { ...r, ...last }), false;
  await store.put(recKey(track), { ...r, ...last, hits: r.hits + 1 });
  await store.put(`${hitPrefix(track)}${hit.at}:${crypto.randomUUID().slice(0, 8)}`, hit);
  return true;
}

export type SentMail = { track?: string; threadId?: string; to: string[]; at: string; id: string; messageId?: string };

/**
 * Marks a tracked email sent, from hello@'s Sent. Found by its X-JG-Track
 * header, else by its thread: shortcut: whether Gmail web keeps the header
 * on Send is untested, so the thread fallback takes the draft noted in that
 * thread when the recipient matches, it isn't marked sent yet, and the draft
 * is gone from Gmail (`draftGone`); a reply he types by hand in that thread
 * while the draft still waits, or after it went, is ignored. Returns the track.
 */
export async function noteSent(store: Store, m: SentMail, draftGone: (draftId: string) => Promise<boolean>) {
  const track = m.track && TRACK_RE.test(m.track) ? m.track : m.threadId ? await store.get<string>(threadKey(m.threadId)) : undefined;
  if (!track) return null;
  const r = await store.get<TrackRecord>(recKey(track));
  if (!r || (!m.track && (r.sent || !m.to.includes(r.to.toLowerCase()) || !(await draftGone(r.draftId))))) return null;
  // Seen before (the send route, then the sync): only a Message-Id learned since is new.
  if (r.sent?.id === m.id && (r.sent.messageId || !m.messageId)) return track;
  await store.put(recKey(track), { ...r, sent: { at: m.at, id: m.id, ...(m.messageId ? { messageId: m.messageId } : {}) } });
  if (m.messageId) await store.put(midKey(m.messageId), track);
  return track;
}

/** Marks bounced the tracked email a mailer-daemon reply points back to (its In-Reply-To or References). Returns the track. */
export async function noteBounce(store: Store, b: { refs: string[]; at: string; reason: string }) {
  for (const ref of b.refs) {
    const track = await store.get<string>(midKey(ref));
    const r = track ? await store.get<TrackRecord>(recKey(track)) : undefined;
    if (!track || !r) continue;
    if (!r.bounced) await store.put(recKey(track), { ...r, bounced: { at: b.at, reason: b.reason.slice(0, 300) } });
    return track;
  }
  return null;
}

/** Every tracked email's record: each lead's latest is picked by `latestByLead`. */
export async function allTracks(store: Store) {
  return [...(await store.list<TrackRecord>({ prefix: "mail:t:" })).values()];
}

/** When an email last moved: its send, else its draft. */
const when = (r: TrackRecord) => r.sent?.at ?? r.drafted;

/** Each lead's latest tracked email, by address: what the lead list's dot and the status line read. */
export function latestByLead(records: TrackRecord[]) {
  const out = new Map<string, TrackRecord>();
  for (const r of records) {
    const was = out.get(r.to);
    if (!was || when(r) > when(was)) out.set(r.to, r);
  }
  return out;
}

/** The latest open and click as hits, for `mailState` without reading every hit. */
export const lastHits = (r: TrackRecord): TrackHit[] => [
  ...(r.lastOpen ? [{ kind: "open" as const, at: r.lastOpen, proxy: null }] : []),
  ...(r.lastClick ? [{ kind: "click" as const, at: r.lastClick, proxy: null }] : []),
];

/** One email's record and hits, oldest first. */
export async function readTrack(store: Store, track: string) {
  const record = (await store.get<TrackRecord>(recKey(track))) ?? null;
  const hits = record ? [...(await store.list<TrackHit>({ prefix: hitPrefix(track) })).values()] : [];
  return { record, hits: hits.sort((a, b) => a.at.localeCompare(b.at)) };
}

export type MailState = {
  state: "drafted" | "sent" | "delivered" | "bounced";
  at: string;
  /** Latest open past the grace minute: always "likely", never proof. */
  opened?: string;
  clicked?: string;
};

/** What the desk will show: the plan's status rules, worked out on read. */
export function mailState(record: TrackRecord, hits: TrackHit[], now = Date.now()): MailState {
  const sent = record.sent ? Date.parse(record.sent.at) : null;
  // Before the send it was his own preview of the draft.
  const after = (h: TrackHit, grace: number) => sent !== null && Date.parse(h.at) >= sent + grace;
  const opened = hits.findLast((h) => h.kind === "open" && after(h, OPEN_GRACE_MS))?.at;
  const clicked = hits.findLast((h) => h.kind === "click" && after(h, 0))?.at;
  const base = record.bounced
    ? { state: "bounced" as const, at: record.bounced.at }
    : record.sent
      ? { state: now - (sent ?? 0) >= DELIVERED_MS ? ("delivered" as const) : ("sent" as const), at: record.sent.at }
      : { state: "drafted" as const, at: record.drafted };
  return { ...base, ...(opened ? { opened } : {}), ...(clicked ? { clicked } : {}) };
}
