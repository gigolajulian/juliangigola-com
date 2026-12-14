"use client";

import * as React from "react";
import { getJson } from "@/lib/http";

/* ── a gift code at the deposit step (review A3) ─────────────────────
 * GET /api/gift/<code> (JG - BACKEND, #2167) answers { valid, cents, expires }
 * or { valid: false, reason }. Every figure shown is the API's: the balance
 * rule is Julian's to set, so nothing here does sums with it.
 * ─────────────────────────────────────────────────────────────────── */

export type Applied = { code: string; cents: number; expires: string };

/** The route's refusals, in BACKEND's words (`GIFT_SAYS`, lib/booking/gift-flow.ts on #2167). */
const SAYS: Record<string, string> = {
  none: "That code is not right. Check it and try again.",
  used: "That gift has already been used.",
  expired: "That gift has expired.",
};

/** Cents as dollars: "$250", "$250.50". */
export const usd = (cents: number) => `$${cents % 100 ? (cents / 100).toFixed(2) : cents / 100}`;
const until = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export function GiftCode({ gift, onGift }: { gift: Applied | null; onGift: (g: Applied | null) => void }) {
  const [code, setCode] = React.useState("");
  const [why, setWhy] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const check = async () => {
    const c = code.trim().toUpperCase();
    if (!c || busy) return;
    setBusy(true);
    setWhy("");
    const r = await getJson<{ valid?: boolean; cents?: number; expires?: string; reason?: string }>(`/api/gift/${encodeURIComponent(c)}`);
    setBusy(false);
    if (r.ok && r.data?.valid && typeof r.data.cents === "number")
      return onGift({ code: c, cents: r.data.cents, expires: r.data.expires ?? "" });
    if (r.ok) return setWhy(SAYS[r.data?.reason ?? ""] ?? SAYS.none);
    setWhy(r.status === 429 ? "Too many tries. Wait a minute." : (r.error ?? "Could not check the code. Try again."));
  };
  if (gift)
    return (
      <div className="gc gc-on lbl">
        <span role="status">
          Gift code {gift.code}: {usd(gift.cents)}
          {gift.expires ? `, good until ${until(gift.expires)}` : ""}
        </span>
        <button type="button" onClick={() => onGift(null)}>
          Remove
        </button>
      </div>
    );
  return (
    <div className={why ? "fld gc bad" : "fld gc"}>
      <label className="lbl mute" htmlFor="f-gift">
        Gift code
      </label>
      <div className="gc-row">
        <input
          id="f-gift"
          value={code}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="JG-XXXX-XXXX"
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void check();
          }}
          aria-invalid={!!why || undefined}
          aria-describedby={why ? "f-gift-err" : undefined}
        />
        <button type="button" className="btn" onClick={check} disabled={busy || !code.trim()}>
          Apply
        </button>
      </div>
      {why ? (
        <p className="fe" id="f-gift-err" role="alert">
          {why}
        </p>
      ) : null}
    </div>
  );
}
