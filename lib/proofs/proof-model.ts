/* ── client proofs ────────────────────────────────────────────────
 * A Lightroom collection becomes a private gallery at
 * /proof/<token>. The client selects frames, a set number are included (terms.ts), each extra is
 * $25 ($15 for an earlier client) and paid through Stripe Checkout, and the selects go back to Lightroom
 * as a color label and Comments on the next Publish.
 *
 * One `proof:<token>` record per gallery in the INBOX namespace (beside the
 * `lead:` records), sealed with LEADS_KEY because it carries the client's
 * address. Frames live in the private R2 bucket `jg-proofs` under
 * `<token>/<frame id>.jpg`, served only through `/proof/<token>/f/<id>` while
 * the gallery is open. The token is the only secret. Older galleries: 16
 * random base62 characters, about 95 bits. New ones read
 * by the day they were made, Pacific: `MMDDYYYY-NN-xxxx`, a counter for that
 * day and 4 random base36 characters, about 20 bits per date and counter.
 * A renamed gallery keeps its storage token (R2 keys, Stripe metadata, the
 * Lightroom remote id) and gets a date id in `link`, found through a
 * `proofalias:<id>` key; its old public link stops.
 * ─────────────────────────────────────────────────────────────── */

import { EXTRA_PHOTO } from "@/lib/proofs/extra-photo";
import { isEmail } from "@/lib/utils";
import { DAY_MS, TZ } from "@/lib/time-zone";

export type ProofFrame = {
  /** Short id, stable across publishes: the Lightroom photo's remote id. */
  id: string;
  /** The file name as Lightroom exported it, for the selects list. */
  file: string;
  w: number;
  h: number;
  /** Capture time, Unix seconds, from Lightroom. Older galleries have none: they keep upload order and no looks. */
  t?: number;
  /** Place in the Lightroom collection's Custom Order, from 1, sent after each publish. Unset: capture time decides. */
  pos?: number;
};

/** One finished photo for the delivery: the full-size JPEG Lightroom's Delivery service published. */
export type Final = ProofFrame & {
  /** Size in bytes and CRC-32 of the stored file, worked out once at upload so the zip only pipes bytes. */
  bytes: number;
  crc: number;
  /** The model this final belongs to: its published collection's name inside a delivery set ("04", "Marcus"). Unset: a delivery with no models. */
  model?: string;
  /** Five stars in Lightroom: shown on the delivery's gate wall. */
  top?: boolean;
};

/** A model label from Lightroom: a collection name, one line, up to 40 characters. */
export const isModel = (v: unknown): v is string =>
  typeof v === "string" && v.trim() === v && v.length > 0 && v.length <= 40 && !/[\x00-\x1f\x7f]/.test(v);
/** How a label shows on a card: "M04" or "04" as "04", any other name as it is. */
export const modelLabel = (m: string) => (/^M?\d+$/i.test(m) ? m.replace(/^M/i, "") : m);

/** A comp card's words from the desk: the name, a role line, up to ten stats (label, value), an Instagram handle. */
export type CompWords = { name: string; role?: string; stats: [string, string][]; ig?: string };

export type Proof = {
  /** The storage id: KV key, R2 prefix, Stripe metadata, Lightroom's remote id. Never changes. */
  token: string;
  /** The public id after a rename (`relink`): the client's link uses this, and the old token's page closes. */
  link?: string;
  /** The collection name in Lightroom: "Nov 1 portraits". Never shown to the client. */
  name: string;
  email?: string;
  /** More client addresses: every client mail copies them, and their opens count as the client's. */
  cc?: string[];
  /** Paid outside Stripe (cash, Zelle...), in cents: counts toward the balance and extras. The lead keeps the same payment. */
  handPaid?: { amount: number; at: string; how: string; ref: string }[];
  /** The optional line in the email. */
  note?: string;
  included: number;
  /** Dollars per frame past `included`. */
  price: number;
  /** `price` is the default, not one Julian typed: it follows the client's address until the proofs go out. */
  stockPrice?: true;
  /** The same for `included`. */
  stockIncluded?: true;
  /** Dollars left on the shoot, paid with the extras at Send: the balance is paid to send selects. */
  balance?: number;
  /** Days open, counted from when the email goes out (or the link is first copied). */
  days: number;
  /** The "Julian Gigola" wordmark baked into every served frame. On for new galleries; unset reads as off. */
  watermark?: boolean;
  /** Julian's pick for the link preview: a frame and the crop of it, in source pixels (height follows the card). Unset: the first frame, auto-cropped. */
  card?: CardCrop;
  /** Julian's order from the desk, frame ids. Unset: shot order. Read through `clientOrder`, which drops unknown ids and puts frames not in it after. */
  order?: string[];
  createdAt: string;
  /** Set when the proof mail goes out; the clock starts here. */
  sentAt?: string;
  /** Close time, ISO. Unset until sent. */
  closesAt?: string;
  /** When Julian closed it by hand on the desk: unsent finals shut too, until Extend (Julian, 2026-12-07). */
  closedByHand?: string;
  frames: ProofFrame[];
  /** Selected frame ids, in the order they were picked. */
  selects: string[];
  /** Per-frame notes, by frame id. */
  notes: Record<string, string>;
  /** "Anything else" on the review screen. */
  message?: string;
  /** Open Checkout session for the extras, while one is pending. */
  checkout?: string;
  /** `pending`: a bank (ACH) payment Stripe has accepted but not settled, about 4 business days; `failed`: it bounced, so `amount` no longer counts it. */
  /** `sessions`: every Checkout session counted so far, so none counts twice across reopens. */
  paid?: { session: string; amount: number; at: string; pending?: boolean; failed?: boolean; sessions?: string[] };
  /** When the client hit Send: selects are locked from here. */
  submittedAt?: string;
  /** When the client's receipt mail went out; unset if it failed. */
  receiptAt?: string;
  views: number;
  /** The pipeline in /admin: first client view after sending, first select, and when Lightroom pulled the selects. */
  firstViewAt?: string;
  firstSelectAt?: string;
  pulledAt?: string;
  /** Who sent the selects: the address typed at the gate. */
  submittedBy?: string;
  /** Everyone who opened the gallery, by lowercased email: any email opens it, and every open is logged. */
  viewers?: Record<string, Viewer>;
  /** The finished photos: the proof gallery becomes the delivery. Uploaded before Send finals; the client sees them after. */
  finals?: Final[];
  /** Finals Lightroom added after Send finals, by id, until "Mail new photos" tells the client. */
  added?: string[];
  /** When Send finals went out: the gallery is a delivery from here, at /delivery/<id>, and `closesAt` counts from it. */
  deliveredAt?: string;
  /** The client's first download, one file or the zip: the lead moves to Delivered. Julian's own and test addresses do not count. */
  firstDownloadAt?: string;
  /** Mails to hello@: "each" mails every open, send and download as it happens; "daily" one
      summary a day; "off" nothing, the Selects in alert included. Unset is the old way: only Selects in. */
  notify?: Notify;
  /** Offline: the proof, the delivery, every frame and download answer "offline" at once. Unset is online. */
  offline?: boolean;
  /** Archived from the desk: hidden from every list but its own, the client's link shut. Restore clears it until `purgedAt`. */
  archivedAt?: string;
  /** The daily job took its files off R2, `ARCHIVE_DAYS` after archiving. The record (frames, finals, picks, opens) stays. */
  purgedAt?: string;
  /** An optional password on the gate: PBKDF2 of it, never the password. Only `hasPass` leaves the server (`forDesk`). */
  pass?: { salt: string; hash: string };
  /** A line under the gate's heading, the client's name or the shoot date. Unset: none. */
  subhead?: string;
  /** File names on the thumbnails, proof and delivery. Unset is off: Lightroom names stay Julian's unless he turns this on. */
  labels?: boolean;
  /** Turnstile on the password gate from a visitor's third wrong try (lib/turnstile.ts). Unset is off: galleries already up keep today's gate. */
  botCheck?: boolean;
  /** Per model on the delivery, Julian's cover then the next three (final ids, his pick sheet), shown first on its card and page. */
  covers?: Record<string, string[]>;
  /** Finals Julian starred on the pick sheet: five stars on top of Lightroom's, so they join the wall. */
  stars?: string[];
  /** What kind of final gallery: "digitals" (model digitals) offers the client a comp card builder. Unset: standard. */
  kind?: "digitals";
  /** The comp card's words for a digitals gallery, typed on the desk. The email is the gallery's. */
  comp?: CompWords;
  /** When the one reminder per stage went out: stamped before the mail, so a second is refused. */
  reminded?: { proofs?: string; finals?: string };
};

export const NOTIFY = ["each", "daily", "off"] as const;
export type Notify = (typeof NOTIFY)[number];

export type CardCrop = { id: string; x: number; y: number; w: number };

export type ViewerEvent = {
  at: string;
  kind: "open" | "pick" | "unpick" | "review" | "pay" | "send" | "download";
  id?: string;
  device?: string;
  place?: string;
};

export type Viewer = {
  /** The name they typed at the gate (`?proofwall=1`), latest wins. */
  name?: string;
  first: string;
  last: string;
  visits: number;
  /** Seconds with the gallery in front of them. */
  seconds: number;
  devices: string[];
  places: string[];
  /** This address's own picks, in pick order. */
  picks: string[];
  /** Milliseconds each frame was open in the lightbox or on screen, by frame id. */
  looks: Record<string, number>;
  events: ViewerEvent[];
};

/** Kept per address so a busy gallery stays well under KV's value size. */
const MAX_EVENTS = 400;

/** A reserved test address (RFC 2606/6761: example.com/net/org, .test, .invalid, .example, .localhost): QA at a gallery's gate, never a client. */
export const isTestEmail = (v: string) =>
  /@(?:[^@\s]+\.)?(?:example\.(?:com|net|org)|[^@\s]+\.(?:test|invalid|example|localhost))$/i.test(v.trim());
export const viewerKey = (email: string) => email.trim().toLowerCase();

/** "iPhone · Safari" from a user agent. shortcut: the common devices and browsers only, "Other" for the rest. */
export function device(ua: string): string {
  const d = /iPad/.test(ua)
    ? "iPad"
    : /iPhone/.test(ua)
      ? "iPhone"
      : /Android/.test(ua)
        ? "Android"
        : /Macintosh/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : /Linux/.test(ua)
              ? "Linux"
              : "Other";
  const b = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\/|FxiOS/.test(ua)
      ? "Firefox"
      : /Chrome\/|CriOS/.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Other";
  return `${d} · ${b}`;
}

/** One visitor's record with an event added; picks diffed into pick and unpick events. */
export function withViewerEvent(
  v: Viewer | undefined,
  at: string,
  e: {
    kind?: ViewerEvent["kind"];
    id?: string;
    picks?: string[];
    looks?: Record<string, number>;
    seconds?: number;
    device?: string;
    place?: string;
    name?: string;
  },
): Viewer {
  const base: Viewer = v ?? { first: at, last: at, visits: 0, seconds: 0, devices: [], places: [], picks: [], looks: {}, events: [] };
  const out: Viewer = { ...base, last: at, events: [...base.events], looks: { ...base.looks } };
  if (e.name) out.name = e.name;
  if (e.kind === "open") {
    out.visits += 1;
    if (e.device && !out.devices.includes(e.device)) out.devices = [...out.devices, e.device];
    if (e.place && !out.places.includes(e.place)) out.places = [...out.places, e.place];
  }
  if (e.kind)
    out.events.push({
      at,
      kind: e.kind,
      ...(e.kind === "open" ? { device: e.device, place: e.place } : {}),
      ...(e.id ? { id: e.id } : {}),
    });
  if (e.picks) {
    for (const id of e.picks) if (!base.picks.includes(id)) out.events.push({ at, kind: "pick", id });
    for (const id of base.picks) if (!e.picks.includes(id)) out.events.push({ at, kind: "unpick", id });
    out.picks = e.picks;
  }
  // Beacons are capped so a stuck tab cannot claim hours.
  if (e.seconds) out.seconds += Math.min(120, Math.max(0, Math.round(e.seconds)));
  for (const [id, ms] of Object.entries(e.looks ?? {}))
    if (typeof ms === "number" && ms > 0) out.looks[id] = (out.looks[id] ?? 0) + Math.min(120_000, Math.round(ms));
  out.events = out.events.slice(-MAX_EVENTS);
  return out;
}

export const STAGES = ["Draft", "Sent", "Opened", "Selecting", "Selects in", "Paid", "In Lightroom"] as const;
export type ProofStage = (typeof STAGES)[number];

/** How far a gallery has got. "Paid" only counts when there were extras to pay for. */
export function stage(p: Pick<Proof, "sentAt" | "firstViewAt" | "firstSelectAt" | "submittedAt" | "paid" | "pulledAt">): ProofStage {
  if (p.pulledAt) return "In Lightroom";
  if (p.submittedAt) return p.paid ? "Paid" : "Selects in";
  if (p.firstSelectAt) return "Selecting";
  if (p.firstViewAt) return "Opened";
  return p.sentAt ? "Sent" : "Draft";
}

/** A new gallery's settings. Who gets another count or price: `lib/proofs/terms.ts`. */
export const DEFAULTS = { included: 10, price: EXTRA_PHOTO, days: 14, watermark: true } as const;
/** What Lightroom's form sends as the price on every gallery (`GallerySettings.lua`), touched or not: never read as typed.
    25 since plugin 1.2.21; galleries saved in Lightroom before it keep sending 15. */
export const LIGHTROOM_PRICES: readonly unknown[] = [15, 25];

export const proofKey = (token: string) => `proof:${token}`;
export const aliasKey = (id: string) => `proofalias:${id}`;
/** What visitors write about a gallery, kept apart from it (`readViews`, `lib/proofs/proof-store.ts`). Not under `proof:`,
    so `listProofs` never lists it. */
export const viewsKey = (token: string) => `proofviews:${token}`;
/** The id the client's link carries. */
export const publicId = (p: Pick<Proof, "token" | "link">) => p.link ?? p.token;
export const frameKey = (token: string, id: string) => `${token}/${id}.jpg`;
/** The watermarked copy beside the clean original. The version bumps when the mark changes, so old bakes are never served. */
export const markedKey = (token: string, id: string) => `${token}/${id}.wm1.jpg`;
/** The link-preview card made from a gallery's first frame. Keyed by that frame, so a new first frame gets a new card. */
export const cardKey = (token: string, id: string) => `${token}/card-${id}.v1.jpg`;
/** The smaller copy the gate's wall and the grid show (`?w=` on a frame's URL), clean or marked: a phone decoding fifty
    full-size frames at once lagged. Made once by Cloudflare Images, then read from R2. */
export const THUMB_W = 800;
export const thumbKey = (token: string, id: string, marked: boolean) => `${token}/${id}.t${THUMB_W}${marked ? ".wm1" : ""}.jpg`;
/** A final and its two web copies, under their own prefix so a lifecycle rule could reach them alone. */
export const finalKey = (token: string, id: string, w?: number) => `delivery/${token}/${id}${w ? `.w${w}` : ""}.jpg`;
export const PREVIEW_W = 2000;
export const finalKeys = (token: string, id: string) => [finalKey(token, id), finalKey(token, id, PREVIEW_W), finalKey(token, id, THUMB_W)];
/** Days a delivery stays open from Send finals. Extend still adds days. */
export const DELIVERY_DAYS = 60;
/** Every derived file a frame can have in R2, for deletes. */
export const frameKeys = (token: string, id: string) => [
  frameKey(token, id),
  markedKey(token, id),
  cardKey(token, id),
  thumbKey(token, id, true),
  thumbKey(token, id, false),
];

const B36 = "0123456789abcdefghijklmnopqrstuvwxyz";
/** 4 base36 characters, uniform: the part of a date id nobody can guess. */
export function randomIdTail(): string {
  let out = "";
  while (out.length < 4) {
    for (const b of crypto.getRandomValues(new Uint8Array(8))) {
      if (b < 252 && out.length < 4) out += B36[b % 36];
    }
  }
  return out;
}
/** `MMDDYYYY` for a moment, in Pacific time. */
export const proofDay = (t: Date | number = new Date()) => {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(t).split("-");
  return `${m}${d}${y}`;
};
const DATE_ID = /^(\d{8})-(\d{2})-[0-9a-z]{4}$/;
/** `MMDDYYYY-NN-xxxx`: the next free counter for that day among `taken` ids (storage tokens and aliases). shortcut: caps at 99 a day, widen the counter if that is ever reached. */
export function proofId(day: string, taken: Iterable<string>, rand = randomIdTail()): string {
  let n = 0;
  for (const t of taken) {
    const m = DATE_ID.exec(t);
    if (m && m[1] === day) n = Math.max(n, Number(m[2]));
  }
  if (n >= 99) throw new Error("99 galleries on one day already.");
  return `${day}-${String(n + 1).padStart(2, "0")}-${rand}`;
}
/* The shoot id: the shoot day and 8 characters from 30 that cannot be misread (no 0, 1, i, l, o, u),
   about 39 random bits. One id for the whole shoot: /proof/<id> while picking, /delivery/<id> after. */
const SHOOT = "23456789abcdefghjkmnpqrstvwxyz";
const SHOOT_ID = /^(\d{8})-[2-9a-hjkmnp-tv-z]{8}$/;
export function shootIdTag(): string {
  let out = "";
  while (out.length < 8) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < 240 && out.length < 8) out += SHOOT[b % 30];
    }
  }
  return out;
}
/** `MMDDYYYY` as Lightroom sends the shoot day, or null when it is not a real date. */
export function shootDay(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{8}$/.test(v)) return null;
  const [m, d, y] = [Number(v.slice(0, 2)), Number(v.slice(2, 4)), Number(v.slice(4))];
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? v : null;
}
/** A date id of either age: `MMDDYYYY-NN-xxxx` (Nov 11) or the shoot id. */
export const isDateId = (t: unknown): t is string => typeof t === "string" && (DATE_ID.test(t) || SHOOT_ID.test(t));
/** The id is strong enough to front clean full-size finals: only the shoot id and the old 16-character tokens. */
export const isStrongId = (t: string) => SHOOT_ID.test(t) || /^[0-9A-Za-z]{16}$/.test(t);
/** Every format, nothing looser: the random part is the only secret. */
export const isToken = (t: unknown): t is string => typeof t === "string" && (/^[0-9A-Za-z]{16}$/.test(t) || isDateId(t));
export const isFrameId = (t: unknown): t is string => typeof t === "string" && /^[0-9A-Za-z_-]{1,64}$/.test(t);

/** How many frames are past the included ones, and what they cost in dollars. */
export function extraFrames(selected: number, included: number, price: number) {
  const n = Math.max(0, selected - included);
  return { n, dollars: n * price };
}

/**
 * The card price for what bank pays in full: Stripe's card fee (2.9% + 30c) on top, rounded up to the dollar,
 * so Julian keeps at least the bank amount either way. Shown as the list price; bank is the discount.
 * A discount for another way to pay is allowed in California; a card surcharge is not safe.
 */
export const cardPrice = (cents: number) => (cents > 0 ? Math.ceil((cents + 30) / 0.971 / 100) * 100 : 0);

/** Cents paid by hand on the desk. */
export const handTotal = (p: Pick<Proof, "handPaid">) => (p.handPaid ?? []).reduce((t, x) => t + x.amount, 0);

/** What is still to pay at Send: the shoot balance first, then extra frames. A reopened gallery keeps what was already paid. */
export function amountOwed(
  p: Pick<Proof, "selects" | "included" | "price" | "balance" | "handPaid"> & { paid?: Proof["paid"] | { amount: number } },
) {
  let left = (p.paid?.amount ?? 0) + handTotal(p);
  const bal = Math.max(0, (p.balance ?? 0) * 100 - left);
  left = Math.max(0, left - (p.balance ?? 0) * 100);
  const already = p.price ? Math.floor(left / (p.price * 100)) : 0;
  const n = Math.max(0, extraFrames(p.selects.length, p.included, p.price).n - already);
  return { n, balance: bal, cents: bal + n * p.price * 100 };
}

/** Whether the client can still see the gallery. Unsent galleries are open (Julian previews them). */
export const isOpen = (p: Pick<Proof, "closesAt" | "offline" | "archivedAt">, now = Date.now()) =>
  !p.offline && !p.archivedAt && (!p.closesAt || Date.parse(p.closesAt) > now);

/** Days from Archive to the files coming off R2. The desk shows the same date the daily job uses. */
export const ARCHIVE_DAYS = 60;
export const purgeAt = (p: Pick<Proof, "archivedAt">) => (p.archivedAt ? Date.parse(p.archivedAt) + ARCHIVE_DAYS * DAY_MS : NaN);
/** Every R2 prefix a gallery's files live under: frames and their copies, then finals and delivery cards. */
export const filePrefixes = (token: string) => [`${token}/`, `delivery/${token}/`];

/** The gallery's cover for link previews: its first frame (in upload order, so an unpicked card never moves), the site's rule for every set. Only when watermarked and open, so a preview never carries a clean file. */
export const coverFrame = (p: Pick<Proof, "frames" | "watermark" | "closesAt" | "card" | "offline" | "pass">): ProofFrame | null =>
  // A password gallery shows nothing to a link preview, which never has the cookie.
  (p.watermark && !p.pass && isOpen(p) && (p.frames.find((f) => f.id === p.card?.id) ?? p.frames[0])) || null;

export const closesAt = (days: number, from = Date.now()) => new Date(from + days * DAY_MS).toISOString();

/** When a proof gallery closes once sent. Default: a calendar month after it was made (Julian, 2026-12-12: "increase the
    default closing date to a month from the day it was created"), never under a week from the send. Days Julian set
    himself still count from the send.
    shortcut: the default is told apart by `days === DEFAULTS.days`, because Lightroom's form sends 14 on every gallery;
    give the plugin a "default" choice when that form changes. */
export function proofClosesAt(p: Pick<Proof, "days" | "createdAt">, now = Date.now()): string {
  if (p.days !== DEFAULTS.days || !p.createdAt) return closesAt(p.days, now);
  const m = new Date(p.createdAt);
  m.setUTCMonth(m.getUTCMonth() + 1);
  return new Date(Math.max(m.getTime(), now + 7 * DAY_MS)).toISOString();
}

/* ── the one reminder ─────────────────────────
   Only on his tap in Leads, only in the last REMIND_DAYS before the gallery closes, once per stage, never after
   the client sent selects (proofs) or downloaded (finals). A reminder never moves the close date. */
export const REMIND_DAYS = 5;
export type RemindStage = "proofs" | "finals";
export type Remind =
  | { stage: RemindStage; state: "ready" }
  | { stage: RemindStage; state: "locked"; opensAt: string }
  | { stage: RemindStage; state: "sent"; at: string }
  | { stage: RemindStage | null; state: "never"; why: string };

export function remindState(
  p: Pick<Proof, "email" | "sentAt" | "submittedAt" | "deliveredAt" | "firstDownloadAt" | "closesAt" | "offline" | "reminded">,
  now = Date.now(),
): Remind {
  const stage: RemindStage | null = p.deliveredAt ? "finals" : p.sentAt ? "proofs" : null;
  if (!stage) return { stage, state: "never", why: "Not sent yet." };
  const at = p.reminded?.[stage];
  if (at) return { stage, state: "sent", at };
  if (stage === "proofs" && p.submittedAt) return { stage, state: "never", why: "Selects are in." };
  if (stage === "finals" && p.firstDownloadAt) return { stage, state: "never", why: "Downloaded." };
  if (!p.email) return { stage, state: "never", why: "No client email." };
  if (p.offline) return { stage, state: "never", why: "Offline." };
  if (!p.closesAt || Date.parse(p.closesAt) <= now) return { stage, state: "never", why: "Closed." };
  const opens = Date.parse(p.closesAt) - REMIND_DAYS * DAY_MS;
  return opens > now ? { stage, state: "locked", opensAt: new Date(opens).toISOString() } : { stage, state: "ready" };
}

/** Days left before `closesAt`, rounded up, when inside the reminder window; else null. The client page's "Closes" line. */
export function closingSoon(closes: string | null | undefined, now = Date.now()): number | null {
  if (!closes) return null;
  const left = Date.parse(closes) - now;
  return left > 0 && left <= REMIND_DAYS * DAY_MS ? Math.ceil(left / DAY_MS) : null;
}

/** Frames in the Lightroom collection's Custom Order (`pos`) when it was sent; frames without a place follow by capture time
    when every frame has one, else as uploaded (a frame published later went to the end). */
export function shotOrder<F extends { t?: number; pos?: number }>(frames: F[]): F[] {
  const byTime = frames.every((f) => f.t) ? [...frames].sort((a, b) => a.t! - b.t!) : frames;
  if (!frames.some((f) => f.pos)) return byTime;
  return [...byTime.filter((f) => f.pos).sort((a, b) => a.pos! - b.pos!), ...byTime.filter((f) => !f.pos)];
}

/** The Lightroom order is not capture order: look breaks (which follow capture time) would cut it up, so the gallery drops them. */
export function placedOutOfTime(frames: { id: string; t?: number; pos?: number }[]): boolean {
  if (!frames.some((f) => f.pos)) return false;
  const placed = shotOrder(frames)
    .map((f) => f.id)
    .join();
  return (
    placed !==
    shotOrder(frames.map(({ pos: _, ...f }) => f))
      .map((f) => f.id)
      .join()
  );
}

/** Frames placed in the order Lightroom sent (`ids`, its published photo ids in Custom Order): each listed frame gets its place,
    the rest lose theirs. Undefined when `ids` is not a list of strings. */
export function placeFrames(frames: ProofFrame[], ids: unknown): ProofFrame[] | undefined {
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === "string")) return undefined;
  const place = new Map<string, number>();
  for (const id of ids as string[]) if (!place.has(id)) place.set(id, place.size + 1);
  return frames.map(({ pos: _, ...f }) => (place.has(f.id) ? { ...f, pos: place.get(f.id) } : f));
}

/** The order the client sees and every mail numbers by: Julian's `order` when set, else shot order. Ids in `order` that are not
    frames are skipped; frames missing from it (published after he saved it) follow in shot order, so no frame is ever lost. */
export function clientOrder<F extends { id: string; t?: number }>(frames: F[], order?: string[]): F[] {
  const shot = shotOrder(frames);
  if (!order?.length) return shot;
  const byId = new Map(frames.map((f) => [f.id, f]));
  const head = [...new Set(order)].flatMap((id) => byId.get(id) ?? []);
  const taken = new Set(head.map((f) => f.id));
  return [...head, ...shot.filter((f) => !taken.has(f.id))];
}

/** Why the order cannot change now, or null. Selects in: the receipt's proof numbers must stay true until Reopen. */
export const orderLock = (p: Pick<Proof, "submittedAt" | "deliveredAt" | "archivedAt">) =>
  p.archivedAt
    ? "This gallery is archived. Restore it first."
    : p.deliveredAt
      ? "This gallery was delivered."
      : p.submittedAt
        ? "Selects are in. Reopen to change the order."
        : null;

/** A new order from the desk: null clears it (shot order); an array keeps only real frame ids, once each. Undefined when it is neither. */
export function cleanOrder(given: unknown, frames: ProofFrame[]): string[] | null | undefined {
  if (given === null) return null;
  if (!Array.isArray(given)) return undefined;
  const ids = new Set(frames.map((f) => f.id));
  const out = [...new Set(given.filter((x): x is string => typeof x === "string" && ids.has(x)))];
  return out.length ? out : null;
}

/** Where each look starts, by index into frames in shot order: a gap of `gap` seconds starts a new one. Empty with no times or one look. */
export function lookStarts(frames: { t?: number }[], gap = 600): number[] {
  if (!frames.length || !frames.every((f) => f.t)) return [];
  const out = [0];
  for (let i = 1; i < frames.length; i++) if (frames[i].t! - frames[i - 1].t! > gap) out.push(i);
  return out.length > 1 ? out : [];
}

/** What the client page gets: no address, no Lightroom name. */
export function publicView(p: Proof) {
  return {
    // No file name: Lightroom names are Julian's, the client sees proof numbers.
    // With labels on (his choice per gallery), the name goes too.
    // In the order the client sees, so the gallery and the receipt number frames the same way.
    frames: clientOrder(p.frames, p.order).map(({ id, w, h, t, file }) => ({
      id,
      w,
      h,
      ...(t ? { t } : {}),
      ...(p.labels ? { file } : {}),
    })),
    subhead: p.subhead ?? null,
    labels: !!p.labels,
    /** Julian set the order, on the desk or in Lightroom: no look breaks, they follow capture time. */
    ordered: !!p.order?.length || placedOutOfTime(p.frames),
    // Picks belong to whoever typed their email; only the sent ones are shared.
    selects: p.submittedAt ? p.selects : [],
    included: p.included,
    price: p.price,
    balance: p.balance ?? 0,
    closesAt: p.closesAt ?? null,
    submitted: !!p.submittedAt,
    submittedAt: p.submittedAt ?? null,
    mailed: !!p.receiptAt,
    paid: (p.paid?.amount ?? 0) + handTotal(p),
    paidPending: !!p.paid?.pending,
  };
}
export type PublicProof = ReturnType<typeof publicView>;

/** What the delivery page gets: the finals in shot order, file names included (they are the files they download). */
export function deliveryView(p: Proof) {
  const starred = new Set(p.stars);
  const finals = withCovers(
    shotOrder(p.finals ?? []).map((f) => (starred.has(f.id) ? { ...f, top: true } : f)),
    p.covers,
  );
  // The gate's photo: Julian's preview pick when it is one of the finals, else the first final.
  const cover = finals.find((f) => f.id === p.card?.id)?.id ?? finals[0]?.id ?? null;
  return {
    finals: finals.map(({ id, file, w, h, bytes, crc, model, top }) => ({
      id,
      file,
      w,
      h,
      bytes,
      v: crc,
      model: model ?? null,
      top: !!top,
    })),
    cover,
    closesAt: p.closesAt ?? null,
    subhead: p.subhead ?? null,
    labels: !!p.labels,
  };
}
export type PublicDelivery = ReturnType<typeof deliveryView>;

/** Each model's picks first, in pick order, in that model's own slots: the models keep their places. The first pick is starred, so it
 * is the card's cover (the card takes a model's first star); other stars stay for the wall. */
export function withCovers<F extends { id: string; model?: string | null; top?: boolean }>(
  finals: F[],
  covers?: Record<string, string[]>,
): F[] {
  if (!covers) return finals;
  const out = [...finals];
  for (const [model, ids] of Object.entries(covers)) {
    const slots = finals.flatMap((f, i) => (f.model === model ? [i] : []));
    const mine = slots.map((i) => finals[i]);
    const picked = ids.map((id) => mine.find((f) => f.id === id)).filter((f): f is F => !!f);
    if (!picked.length) continue;
    const order = [...picked, ...mine.filter((f) => !picked.includes(f))];
    slots.forEach((i, k) => (out[i] = { ...order[k], top: k === 0 || !!order[k].top }));
  }
  return out;
}

/** The client's selects, kept to frames that exist, deduped, in pick order. */
export function cleanSelects(given: unknown, frames: ProofFrame[]): string[] {
  if (!Array.isArray(given)) return [];
  const ids = new Set(frames.map((f) => f.id));
  return [...new Set(given.filter((x): x is string => typeof x === "string" && ids.has(x)))];
}

/** Notes kept to selected frames, trimmed, 500 characters each. */
export function cleanNotes(given: unknown, selects: string[]): Record<string, string> {
  if (!given || typeof given !== "object") return {};
  const out: Record<string, string> = {};
  for (const id of selects) {
    const v = (given as Record<string, unknown>)[id];
    if (typeof v === "string" && v.trim()) out[id] = v.trim().slice(0, 500);
  }
  return out;
}

/** Settings Lightroom or /admin may set. Numbers are clamped so a typo cannot price a frame at $15,000. */
type Settings = Partial<
  Pick<
    Proof,
    | "name"
    | "email"
    | "cc"
    | "note"
    | "included"
    | "price"
    | "days"
    | "balance"
    | "watermark"
    | "card"
    | "notify"
    | "offline"
    | "subhead"
    | "labels"
    | "botCheck"
    | "covers"
    | "stars"
    | "kind"
    | "comp"
  >
>;
export function cleanSettings(given: Record<string, unknown>): Settings {
  const out: Settings = {};
  const int = (v: unknown, lo: number, hi: number) =>
    (typeof v === "number" || typeof v === "string") && Number.isFinite(Number(v))
      ? Math.min(hi, Math.max(lo, Math.round(Number(v))))
      : undefined;
  if (typeof given.name === "string" && given.name.trim()) out.name = given.name.trim().slice(0, 120);
  if (typeof given.email === "string") out.email = isEmail(given.email) ? given.email.trim() : undefined;
  if (typeof given.note === "string") out.note = given.note.trim().slice(0, 600) || undefined;
  const inc = int(given.included, 0, 500),
    pr = int(given.price, 0, 500),
    d = int(given.days, 1, 90);
  if (inc !== undefined) out.included = inc;
  if (pr !== undefined) out.price = pr;
  if (d !== undefined) out.days = d;
  const bal = int(given.balance, 0, 20000);
  if (bal !== undefined) out.balance = bal;
  // Lightroom's checkbox and the desk send a boolean; a form field may send "true"/"false".
  // The preview pick: {id, x, y, w} in source pixels, or null to go back to the first frame.
  if (given.card === null) out.card = undefined;
  else if (given.card && typeof given.card === "object") {
    const c = given.card as Record<string, unknown>,
      x = int(c.x, 0, 20000),
      y = int(c.y, 0, 20000),
      w = int(c.w, 50, 20000);
    if (isFrameId(c.id) && x !== undefined && y !== undefined && w !== undefined) out.card = { id: c.id, x, y, w };
  }
  // "selects" (or null) goes back to the old way: Selects in only.
  if (given.notify === "selects" || given.notify === null) out.notify = undefined;
  else if (NOTIFY.includes(given.notify as Notify)) out.notify = given.notify as Notify;
  if (typeof given.subhead === "string") out.subhead = given.subhead.replace(/\s+/g, " ").trim().slice(0, 80) || undefined;
  if (typeof given.labels === "boolean") out.labels = given.labels || undefined;
  if (typeof given.botCheck === "boolean") out.botCheck = given.botCheck || undefined;
  // The pick sheet's copy: {model: [cover, next three]}; null or {} clears it.
  if (given.covers === null) out.covers = undefined;
  else if (given.covers && typeof given.covers === "object" && !Array.isArray(given.covers)) {
    const c: Record<string, string[]> = {};
    for (const [m, ids] of Object.entries(given.covers as Record<string, unknown>).slice(0, 200))
      if (m.length <= 60 && Array.isArray(ids)) {
        const ok = [...new Set(ids.filter(isFrameId))].slice(0, 4);
        if (ok.length) c[m] = ok;
      }
    out.covers = Object.keys(c).length ? c : undefined;
  }
  if (given.stars === null) out.stars = undefined;
  else if (Array.isArray(given.stars)) out.stars = [...new Set(given.stars.filter(isFrameId))].slice(0, 2000);
  if (out.stars && !out.stars.length) out.stars = undefined;
  if (given.kind === "digitals" || given.kind === null || given.kind === "standard")
    out.kind = given.kind === "digitals" ? "digitals" : undefined;
  if (given.comp === null) out.comp = undefined;
  else if (given.comp && typeof given.comp === "object") {
    // One printable line each: these print on the client's card.
    const line = (v: unknown, n: number) =>
      typeof v === "string"
        ? v
            .replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, "")
            .trim()
            .slice(0, n)
        : "";
    const c = given.comp as Record<string, unknown>;
    const stats = (Array.isArray(c.stats) ? c.stats : [])
      .slice(0, 10)
      .map((s): [string, string] => (Array.isArray(s) ? [line(s[0], 14), line(s[1], 18)] : ["", ""]))
      .filter(([k, v]) => k && v);
    const name = line(c.name, 40);
    out.comp = name ? { name, role: line(c.role, 30) || undefined, stats, ig: line(c.ig, 40) || undefined } : undefined;
  }
  if (typeof given.offline === "boolean") out.offline = given.offline || undefined;
  if (Array.isArray(given.cc)) {
    const cc = [...new Set(given.cc.filter((e): e is string => typeof e === "string" && isEmail(e)).map((e) => e.trim()))].slice(0, 5);
    out.cc = cc.length ? cc : undefined;
  }
  if (typeof given.watermark === "boolean" || given.watermark === "true" || given.watermark === "false")
    out.watermark = given.watermark === true || given.watermark === "true";
  return out;
}
