/* ── what a contract is filled with ───────────────────────────────
 * A template is plain text with fields. A contract keeps the template it was written from and each value (`Filled`), so the desk
 * can change one value and write the text again, until he edits the words by hand on the lead's page: then the words win and the
 * values only say what it started from (`sameWords`). Price, deposit, photos, length and delivery come from a rate; the rest from
 * the lead or typed. A rate that changes later never changes a contract: the desk says so and he picks (`moved`).
 * Client-safe: no server imports.
 * ─────────────────────────────────────────────────────────────── */
import type { DeskRate } from "@/lib/leads/rates";

/** Its own: the client's signing page loads this file, and must not load every rate with it. */
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

export type ContractFields = {
  /** The rate it was written from: a session's slug, or a private rate's id. */
  rate?: string;
  /** What that rate is called. */
  name?: string;
  /** Dollars. */
  fee?: number;
  deposit?: number;
  photos?: string;
  length?: string;
  /** Delivered in: "1 week". */
  back?: string;
  date?: string;
  location?: string;
  due?: string;
  usage?: string;
  /** Where the numbers stand on the client's own terms, not the rate's: booked on the site, or a price he quoted them. */
  terms?: "booked" | "quoted";
  /** The rate change he chose to leave out (`moved`), so it is not named again. */
  kept?: string;
};
export type Filled = ContractFields & { body: string; client: string; today: string };

/** Lines the desk must fill before a contract can go out. */
export const UNSET = /\bto be set\b/i;

type Token = { from: "rate" | "lead"; label: string; value: (f: Filled) => string | undefined };
const TOKENS: Record<string, Token> = {
  client: { from: "lead", label: "client", value: (f) => f.client },
  today: { from: "lead", label: "today", value: (f) => f.today },
  date: { from: "lead", label: "date", value: (f) => f.date },
  location: { from: "lead", label: "location", value: (f) => f.location },
  due: { from: "lead", label: "final payment", value: (f) => f.due },
  usage: { from: "lead", label: "usage", value: (f) => f.usage },
  rate: { from: "rate", label: "session", value: (f) => f.name },
  fee: { from: "rate", label: "price", value: (f) => (f.fee === undefined ? undefined : usd(f.fee)) },
  deposit: { from: "rate", label: "deposit", value: (f) => (f.deposit === undefined ? undefined : usd(f.deposit)) },
  photos: { from: "rate", label: "photos", value: (f) => f.photos },
  length: { from: "rate", label: "length", value: (f) => f.length },
  delivery: { from: "rate", label: "delivery", value: (f) => f.back && `Within ${f.back} of the session` },
};
const FIELD = new RegExp(`\\{(${Object.keys(TOKENS).join("|")})\\}`, "g");

/** One run of the text: his words, or a field with where its value comes from. */
export type Part = { text: string; from?: "rate" | "lead" | "unset" };
/** The text in runs. With no values, each field reads as its name: the template itself. */
export function partsOf(body: string, f?: Filled): Part[] {
  const out: Part[] = [];
  let at = 0;
  for (const m of body.matchAll(FIELD)) {
    if (m.index > at) out.push({ text: body.slice(at, m.index) });
    const t = TOKENS[m[1]];
    const v = f ? t.value(f)?.trim() : t.label;
    out.push(v ? { text: v, from: t.from } : { text: "to be set", from: "unset" });
    at = m.index + m[0].length;
  }
  return at < body.length ? [...out, { text: body.slice(at) }] : out;
}
export const fillText = (f: Filled) =>
  partsOf(f.body, f)
    .map((p) => p.text)
    .join("");
/** The words are still the ones its values make: nobody edited them by hand. */
export const sameWords = (c: { text: string; filled?: Filled }): c is { text: string; filled: Filled } =>
  !!c.filled && fillText(c.filled) === c.text;
/** Whether the template has this field at all. */
export const has = (body: string, field: string) => body.includes(`{${field}}`);
/** The fields still to fill, by name, in the order they are read. */
export const missing = (f: Filled) => [
  ...new Set(
    [...f.body.matchAll(FIELD)]
      .map((m) => TOKENS[m[1]])
      .filter((t) => !t.value(f)?.trim())
      .map((t) => t.label),
  ),
];

/** A deposit over the price is a mistake somewhere, and holds the send. */
export const depositOver = (f: ContractFields) => f.fee !== undefined && f.deposit !== undefined && f.deposit > f.fee;

const RATE_KEYS = ["rate", "name", "fee", "deposit", "photos", "length", "back", "terms", "kept"] as const;
/** What a contract takes from a rate. */
export const fromRate = (r: DeskRate): ContractFields => ({
  rate: r.id,
  name: r.name,
  fee: r.price ?? undefined,
  deposit: r.deposit,
  photos: r.photos ?? (r.group === "Sessions" && r.price !== null ? "Unretouched, no set count" : undefined),
  length: r.length,
  back: r.back,
  terms: undefined,
  kept: undefined,
});
/** Another rate for the same client. A price he quoted them stands. */
export const takeRate = (f: ContractFields, r: DeskRate, saved: ContractFields = f): ContractFields =>
  r.id === saved.rate
    ? // Back to the one it was written from: its own numbers and terms, not today's.
      { ...f, ...Object.fromEntries(RATE_KEYS.map((k) => [k, saved[k]])) }
    : { ...f, ...fromRate(r), ...(saved.terms === "quoted" ? { fee: saved.fee, terms: saved.terms } : {}) };
/**
 * What changed since it was written, in words ("" for nothing), and its values with the change taken. The price follows the lead's
 * quote where it stands on one, else the rate. A client who booked keeps everything else; one he quoted keeps their deposit.
 */
export function moved(f: ContractFields, r: DeskRate | undefined, quote?: number): { say: string; next: ContractFields } {
  const now: ContractFields = r && r.id === f.rate && f.terms !== "booked" ? fromRate(r) : {};
  const next: ContractFields = {
    ...f,
    fee: quote ?? (f.terms ? undefined : now.fee) ?? f.fee,
    terms: f.terms ?? (quote === undefined ? undefined : "quoted"),
    deposit: (f.terms ? undefined : now.deposit) ?? f.deposit,
    photos: now.photos ?? f.photos,
    length: now.length ?? f.length,
    back: now.back ?? f.back,
    kept: undefined,
  };
  const was = (v?: string | number) => (v === undefined ? "not set" : typeof v === "number" ? usd(v) : v);
  const say = (
    [
      ["fee", "price"],
      ["deposit", "deposit"],
      ["photos", "photos"],
      ["length", "length"],
      ["back", "delivered in"],
    ] as const
  )
    .filter(([k]) => next[k] !== f[k])
    .map(([k, label]) => `${label} ${was(f[k])} to ${was(next[k])}`)
    .join(", ");
  return { say, next };
}

const TEXTS = ["rate", "name", "photos", "length", "back", "date", "location", "due", "usage", "kept"] as const;
/** The values the desk sent, checked: only known ones, on one line each; null clears one. */
export function cleanFields(v: Record<string, unknown>): ContractFields | { error: string } {
  const out: ContractFields = {};
  for (const k of TEXTS)
    if (k in v) {
      if (v[k] !== null && typeof v[k] !== "string") return { error: "Not a contract's lines." };
      out[k] =
        (v[k] as string | null)
          ?.replace(/\s+/g, " ")
          .trim()
          .slice(0, k === "kept" ? 1200 : 200) || undefined;
    }
  for (const k of ["fee", "deposit"] as const)
    if (k in v) {
      const n = v[k];
      if (n !== null && !(typeof n === "number" && Number.isInteger(n) && n >= (k === "fee" ? 1 : 0) && n <= 1_000_000))
        return { error: `The ${k === "fee" ? "price" : k} is not whole dollars.` };
      out[k] = n ?? undefined;
    }
  if ("terms" in v) out.terms = v.terms === "booked" || v.terms === "quoted" ? v.terms : undefined;
  return out;
}

const LINES: [string, string][] = [
  ["Type of services: to be set", "Type of services: {rate}"],
  ["location to be set", "{location}"],
  ["Session length: to be set", "Session length: {length}"],
  ["Deliverables: to be set", "Deliverables: {photos}"],
  ["Final payment due: to be set", "Final payment due: {due}"],
  ["Delivery date: to be set", "Delivery date: {delivery}"],
];
/** A template of his from before these fields, with its "to be set" lines turned into them. The same text when there are none. */
export const withFields = (body: string) => LINES.reduce((t, [a, b]) => t.replace(a, () => b), body);
