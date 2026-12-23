"use client";

/* ── a gallery's password, before anything of it loads ────────────
 * A gallery can carry a password. The
 * server renders only this until the gate's cookie is right, so no frame
 * id or file name reaches the page first. The plain gate's card look
 * (proof.css), centered on an empty page. Paste and password managers work.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import Link from "next/link";
import { postJson } from "@/lib/http";
import { useProofSwipe } from "@/lib/flags/proofswipe";
import { useGalleryNine } from "@/lib/flags/gallerynine";
import { TurnstilePanel, useTurnstile } from "@/components/turnstile";

export function PassGate({ id, kind }: { id: string; kind: "proofs" | "photos" }) {
  useProofSwipe(); // stamps the motion flag for the gate's press feedback
  const [value, setValue] = React.useState("");
  const [bad, setBad] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [shown, setShown] = React.useState(false);
  const field = React.useRef<HTMLInputElement>(null);
  const btn = React.useRef<HTMLButtonElement>(null);
  const ts = useTurnstile();
  const submit = async () => {
    if (!value) return setBad("Add the password.");
    setBusy(true);
    setBad(null);
    let r = await postJson(`/api/proof/${id}/unlock`, { password: value });
    // Bot check on for this gallery, third try on (lib/proofs/gallery-api.ts): Turnstile, then the same try again.
    if (!r.ok && r.code === "check" && ts.on) {
      const c = await ts.token(btn.current);
      if (c.cancel) return setBusy(false);
      r = await postJson(`/api/proof/${id}/unlock`, { password: value, turnstile: c.token });
      ts.reset();
    }
    if (r.ok) return location.reload();
    setBad(r.status === 0 ? "No connection. Try again." : (r.error ?? "That did not work. Try again."));
    setBusy(false);
    field.current?.focus();
  };
  return (
    <div className="proof">
      <header className="proof-top">
        <Link className="proof-word" href="/">
          Julian Gigola
        </Link>
      </header>
      <div className="proof-pass">
        {/* No `name` on the field: a tap before the script runs would put the password in the URL. */}
        <form
          className="proof-card"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div>
            <p className="proof-lab">{kind === "proofs" ? "Proofs" : "Your photos"} · Private</p>
            <h1>Enter the password.</h1>
          </div>
          <label>
            <span className="proof-lab">Password</span>
            <input
              ref={field}
              type={shown ? "text" : "password"}
              autoComplete="current-password"
              autoFocus
              required
              value={value}
              aria-invalid={!!bad || undefined}
              aria-describedby={bad ? "pass-err" : undefined}
              onChange={(e) => {
                setValue(e.target.value);
                setBad(null);
              }}
            />
          </label>
          <button type="button" className="proof-show" aria-pressed={shown} onClick={() => setShown((s) => !s)}>
            {shown ? "Hide" : "Show"} password
          </button>
          {bad ? (
            <p id="pass-err" className="proof-err" role="alert">
              {bad}
            </p>
          ) : null}
          <button ref={btn} type="submit" className="proof-btn" disabled={busy} data-off={!value || undefined}>
            {busy ? "Checking" : `Open ${kind}`}
          </button>
          <p className="proof-mu">
            The password is in the email I sent, or ask me at{" "}
            <a href="mailto:hello@juliangigola.com" className="underline underline-offset-4">
              hello@juliangigola.com
            </a>
            .
          </p>
          <TurnstilePanel ts={ts} />
        </form>
      </div>
    </div>
  );
}

/** Closed or offline, in the gallery's own words. */
export function Shut({ offline }: { offline?: boolean }) {
  const nine = useGalleryNine();
  if (nine)
    return (
      <main className="proof" data-nine="">
        <header className="proof-top">
          <Link className="proof-word" href="/">
            Julian Gigola
          </Link>
        </header>
        <div className="g9-shut">
          <h1>{offline ? "This gallery is offline." : "This gallery has closed."}</h1>
          <p>
            {offline ? "The photos are not online right now." : "The photos are no longer online here."} If you still need them, write to me
            from the email you used for the gallery.
          </p>
          <a className="proof-btn" href="mailto:hello@juliangigola.com">
            Email me
          </a>
          <p>hello@juliangigola.com</p>
        </div>
      </main>
    );
  return (
    <main className="grid min-h-svh place-items-center px-6 font-mono text-[13px] text-muted-foreground">
      <p>
        {offline ? "This gallery is offline." : "This gallery closed."}{" "}
        <a href="mailto:hello@juliangigola.com" className="underline underline-offset-4">
          hello@juliangigola.com
        </a>
      </p>
    </main>
  );
}
