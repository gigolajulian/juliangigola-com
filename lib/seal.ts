/* ── leads, sealed ────────────────────────────────────────────────
 * The lead desk is hidden from search and encrypted. Proofs, contracts
 * and the activity log seal their KV rows with the same box.
 * A lead carries a name, an email, what they want and when; KV already
 * encrypts at rest, but anyone holding a Cloudflare token could read it.
 * So every `lead:` row is sealed with AES-GCM under the Worker secret
 * LEADS_KEY (32 random bytes, base64), and its KV key is an HMAC of the
 * address, so no email shows in a key listing either.
 *
 * Two keys derived from the one secret, one per job, so the same bytes
 * never serve both AES and HMAC. Web Crypto only: runs in the Worker and
 * in Node for the tests.
 * ─────────────────────────────────────────────────────────────── */

/** One person's address, however they spell it, so the sealed id and the desk match the same person.
    A lead typed gigola.julian@gmail.com whose mail came from gigolajulian@gmail.com never met.
    Gmail ignores dots and anything after "+", so the id does too. Pure, so client code imports it too. */
export function canonicalEmail(email: string): string {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf("@");
  const [user, domain] = [e.slice(0, at), e.slice(at + 1)];
  if (at < 1 || (domain !== "gmail.com" && domain !== "googlemail.com")) return e;
  return `${user.split("+")[0].replaceAll(".", "")}@gmail.com`;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/** In chunks: spreading a whole invoice photo (100KB+) into one call overflows the stack. */
const b64 = (u: Uint8Array) => {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export type Sealer = {
  /** The person's id: an HMAC of their address, 32 hex characters. */
  id(email: string): Promise<string>;
  /** The id, then the one from before Gmail dots were ignored when it differs:
      `gone:` tombstones carry no address, so they keep the old id. */
  ids(email: string): Promise<string[]>;
  /** "<iv>.<ciphertext>", base64. A fresh IV every time, always under the current key. */
  seal(value: unknown): Promise<string>;
  /** Opens under the current key, then under the previous one while a rotation is under way (LEADS_KEY_OLD). */
  open<T>(sealed: string): Promise<T>;
  /** For the re-seal walk: the same value sealed again under the current key when only the previous key opens it,
      null when the current key already does. Throws when neither opens it. */
  reseal(sealed: string): Promise<string | null>;
};

/** Just the box: what a store of sealed records needs from a Sealer. */
export type Seal = Pick<Sealer, "seal" | "open">;

/**
 * The Worker secrets the box is made from. Rotating LEADS_KEY, in order:
 *   1. LEADS_ID_KEY unset: set it to the current LEADS_KEY, and keep it for good. KV keys are HMACs of addresses (`lead:<id>`, `log:<id>`,
 *      `gone:<id>`, ...), and a `gone:` tombstone has no address to work its id out again, so the ids stay put.
 *   2. LEADS_KEY_OLD = the old LEADS_KEY, LEADS_KEY = 32 new random bytes. Everything opens under either; new writes
 *      seal under the new one.
 *   3. POST /api/leads/reseal until it answers done: every row that opens only under the old key is sealed again.
 *   4. Delete LEADS_KEY_OLD. The old key then opens nothing stored.
 * What the old key still does after that: tell whether a guessed address is a lead, given a KV key listing.
 * Gallery cookies are HMACs under LEADS_KEY (proof-store.ts passValue), so viewers type the password again.
 */
export type SealKeys = { LEADS_KEY?: string; LEADS_KEY_OLD?: string; LEADS_ID_KEY?: string };

const cache = new Map<string, Promise<Sealer>>();

/** 32 bytes from a base64 secret, or null when it is not that. */
function bytesOf(secret: string): Uint8Array | null {
  try {
    const raw = unb64(secret.trim());
    return raw.length === 32 ? raw : null;
  } catch {
    return null;
  }
}

/** The sealer for a secret, or null when LEADS_KEY is unset or not 32 bytes, or when a given id key is malformed
    (the wrong ids would file every lead as a new person). A malformed previous key is left out, and said so. */
export function sealer(secret: string | undefined, more: { previous?: string; idKey?: string } = {}): Promise<Sealer> | null {
  if (!secret) return null;
  const raw = bytesOf(secret);
  if (!raw) return null;
  const idRaw = more.idKey ? bytesOf(more.idKey) : raw;
  if (!idRaw) return null;
  let old = more.previous ? bytesOf(more.previous) : null;
  if (more.previous && !old) console.error("seal", "LEADS_KEY_OLD malformed, left out");
  if (old && old.every((b, i) => b === raw[i])) old = null;
  const name = [secret, more.idKey ?? "", old ? more.previous : ""].join("|");
  if (!cache.has(name)) cache.set(name, make(raw, idRaw, old));
  return cache.get(name)!;
}

/** The sealer for the Worker's own secrets, or null without a valid LEADS_KEY. */
export const sealerFor = async (env: SealKeys): Promise<Sealer | null> =>
  (await sealer(env.LEADS_KEY, { previous: env.LEADS_KEY_OLD, idKey: env.LEADS_ID_KEY })) ?? null;

const derive = async (label: string, raw: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array([...enc.encode(label), ...raw])));
const aesOf = async (raw: Uint8Array) =>
  crypto.subtle.importKey("raw", await derive("jg-leads:seal", raw), "AES-GCM", false, ["encrypt", "decrypt"]);

async function make(raw: Uint8Array, idRaw: Uint8Array, oldRaw: Uint8Array | null): Promise<Sealer> {
  const aes = await aesOf(raw);
  const oldAes = oldRaw ? await aesOf(oldRaw) : null;
  const mac = await crypto.subtle.importKey("raw", await derive("jg-leads:id", idRaw), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const hmac = async (text: string) => {
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", mac, enc.encode(text)));
    return [...sig.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  const decrypt = async (key: CryptoKey, sealed: string) => {
    const [iv, ct] = sealed.split(".");
    return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(ct)));
  };
  const seal = async (text: string) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, enc.encode(text)));
    return `${b64(iv)}.${b64(ct)}`;
  };
  return {
    id: (email) => hmac(canonicalEmail(email)),
    async ids(email) {
      const [now, before] = await Promise.all([hmac(canonicalEmail(email)), hmac(email.trim().toLowerCase())]);
      return now === before ? [now] : [now, before];
    },
    seal: (value) => seal(JSON.stringify(value)),
    async open<T>(sealed: string) {
      try {
        return JSON.parse(await decrypt(aes, sealed)) as T;
      } catch (e) {
        if (!oldAes) throw e;
        return JSON.parse(await decrypt(oldAes, sealed)) as T;
      }
    },
    async reseal(sealed) {
      try {
        await decrypt(aes, sealed);
        return null;
      } catch (e) {
        if (!oldAes) throw e;
        return seal(await decrypt(oldAes, sealed));
      }
    },
  };
}
