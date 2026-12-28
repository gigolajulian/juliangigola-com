export { cn } from "cn";

/** The default sort order for strings (UTF-16 code units), spelled out. Not `localeCompare`: that reorders case and accents. */
export const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A `useSyncExternalStore` subscribe for a value that never changes after hydration: the server snapshot first, the client one after. */
export const noSubscribe = () => () => {};

/** Two digits, zero-padded: 7 is "07". */
export const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The one email rule every form and route uses. Deliberately loose: the only
 * thing worth rejecting is what cannot be an address.
 * Nobody gets turned away, so a one-letter ending like a@b.c passes too.
 */
export const looksLikeEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
/** What a form says about its email field: empty and mistyped are two different fixes. "" when it is fine. */
export const emailProblem = (value: string): string =>
  !value.trim() ? "Add your email" : looksLikeEmail(value.trim()) ? "" : "That email does not look right";

/** An address a server keeps: at most 200 characters, and `looksLikeEmail` once trimmed. Check `typeof` first on unknown input. */
export const isEmail = (v: string): boolean => v.length <= 200 && looksLikeEmail(v.trim());

/** An error's message, or the thrown value as text when it is not an Error. */
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A `.catch` handler that logs the labels and the error as text, then gives undefined. */
export const logged =
  (...label: string[]) =>
  (e: unknown) => (console.error(...label, String(e)), undefined);

/** Bytes as base64url without padding (tokens, JWT parts, push keys). In chunks: spreading a large array into
    one call overflows the stack. */
export const toB64url = (b: ArrayBuffer | Uint8Array) => {
  const u = new Uint8Array(b);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
/** base64url, padded or not, as bytes. Throws on a string that is not base64, as atob does. */
export const fromB64url = (s: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
