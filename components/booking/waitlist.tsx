"use client";

import * as React from "react";
import Link from "next/link";
import { DEPOSIT_SESSIONS } from "@/lib/leads/deposit-terms";
import { postJson } from "@/lib/http";
import { looksLikeEmail } from "@/lib/utils";

/* ── "Tell me when a date opens" (review A2) ─────────────────────────
 * An address left for one paid session, where the picker has no times to
 * show: POST /api/waitlist { email, slug, month? } (JG - BACKEND, #2166).
 * 200 confirms; 400 shows the route's own line; 429 a short "too many
 * tries". Anything else (502 while the lock Worker is not deployed, 404, a
 * network error) promises nothing and lets the visitor try again.
 * ─────────────────────────────────────────────────────────────────── */

/** The sessions the route takes: the five paid ones, never a call or a mini. */
export const waitsFor = (slug: string) => (DEPOSIT_SESSIONS as readonly string[]).includes(slug);

/** `month`: "YYYY-MM", only a time in that month counts; none, any time. `call`: the free call beside Notify me (the mock's phone). */
export function Waitlist({ slug, month, call = false }: { slug: string; month?: string; call?: boolean }) {
  const [state, setState] = React.useState<"" | "busy" | "ok">("");
  const [error, setError] = React.useState("");
  const id = React.useId();
  if (state === "ok")
    return (
      <div className="wl">
        <p className="wl-ok" role="status">
          Thanks. I’ll email you once when a time opens.
        </p>
      </div>
    );
  return (
    <form
      className="wl"
      noValidate
      aria-labelledby={`${id}-h`}
      onSubmit={async (e) => {
        e.preventDefault();
        if (state === "busy") return;
        const email = String(new FormData(e.currentTarget).get("email") || "").trim();
        if (!looksLikeEmail(email)) return setError("That email does not look right");
        setError("");
        setState("busy");
        const r = await postJson("/api/waitlist", { email, slug, ...(month ? { month } : {}) });
        if (r.ok) return setState("ok");
        setState("");
        if (r.status === 400 && r.error) setError(r.error);
        else if (r.status === 429) setError("Too many tries. Wait a minute.");
      }}
    >
      <h3 id={`${id}-h`}>Tell me when a date opens</h3>
      <p className="wl-sub">One email when a time frees up. Nothing else.</p>
      <div className={error ? "fld bad" : "fld"}>
        <label className="lbl mute" htmlFor={`${id}-e`}>
          Email
        </label>
        <input
          id={`${id}-e`}
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@email.com"
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${id}-x` : undefined}
        />
        {error ? (
          <p className="fe" id={`${id}-x`} role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="wl-go">
        <button type="submit" className="btn fill" disabled={state === "busy"}>
          Notify me
        </button>
        {call ? (
          <Link className="btn" href="/book/consultation" prefetch={false}>
            Free 15 min call
          </Link>
        ) : null}
      </div>
    </form>
  );
}
