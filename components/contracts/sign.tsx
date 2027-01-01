"use client";

/* ── /contract/<id>: the client reads and signs ───────────────────
 * A contract, signed on the site. The text, who it is
 * between, then their full name, their email, a drawn signature (or the
 * typed name, for keyboard only) and "I agree". The page posts
 * back the hash of the text it showed (`lib/contracts/contract.ts`). Same
 * proof.css as the delivery gate. Signed, it shows the record and Print.
 * With a second signer each has their own link: the page lists who signs and
 * where each stands, and says Signed only once everyone has.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import Link from "next/link";
import { isEmail } from "@/lib/utils";
import { isFullName, shootTitle, type PublicContract } from "@/lib/contracts/contract";
import { SignPad } from "@/components/contracts/sign-pad";
import { postJson } from "@/lib/http";
import { TZ } from "@/lib/time-zone";

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, dateStyle: "long", timeStyle: "short" }).format(new Date(iso));
const day = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, dateStyle: "long" }).format(new Date(iso));

/** A drawn signature, the typed name, or the empty line of one still to come. */
function Mark({ s }: { s: PublicContract["signed"] }) {
  return (
    <div className="ctr-mark" data-wait={s ? undefined : ""}>
      {!s ? null : s.mark ? (
        <svg viewBox="0 0 600 200" role="img" aria-label={`Signature of ${s.name}`}>
          <path d={s.mark} />
        </svg>
      ) : (
        <i>{s.name}</i>
      )}
    </div>
  );
}

export function ContractSign({ id, initial }: { id: string; initial: PublicContract }) {
  const [signed, setSigned] = React.useState(initial.signed);
  const [signers, setSigners] = React.useState(initial.signers);
  const waiting = signers.filter((x) => !x.signed);
  const theirs = initial.as === "second";
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState(initial.email ?? "");
  const [agree, setAgree] = React.useState(false);
  const [mark, setMark] = React.useState<string | null>(null);
  const [typed, setTyped] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const full = isFullName(name.trim());
  const form = React.useRef<HTMLFormElement>(null);
  const [atForm, setAtForm] = React.useState(false);
  // The bar goes once the fields are on screen, or above it.
  React.useEffect(() => {
    if (signed || !form.current) return;
    const seen = new IntersectionObserver(
      (all) => {
        const e = all[all.length - 1]; // a fast scroll can report several crossings at once: the last one is now
        setAtForm(e.isIntersecting || e.boundingClientRect.top < 0);
      },
      { rootMargin: "0px 0px -120px" },
    );
    seen.observe(form.current);
    return () => seen.disconnect();
  }, [signed]);
  // Moves there and no more: it never fills a field or ticks "I agree". The form takes focus, not a field, so no keyboard opens over it.
  const toForm = (e: React.MouseEvent) => {
    e.preventDefault();
    form.current?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      block: "start",
    });
    form.current?.focus({ preventScroll: true });
  };
  const ready = full && (typed || !!mark) && isEmail(email) && agree;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy)
      return setErr(
        !full
          ? "Type your first and last name."
          : !typed && !mark
            ? "Sign in the box."
            : !isEmail(email)
              ? "That email does not look right."
              : 'Check "I agree" to sign.',
      );
    setBusy(true);
    setErr(null);
    const r = await postJson<{ signed?: PublicContract["signed"]; signers?: PublicContract["signers"] }>(`/api/contract/${id}`, {
      name: name.trim(),
      email: email.trim(),
      agree,
      hash: initial.hash,
      ...(typed ? { typed: true } : { mark }),
    });
    if (r.ok && r.data?.signed) {
      setSigned(r.data.signed);
      if (r.data.signers) setSigners(r.data.signers);
    } else if (r.status === 0) setErr("You look offline. Try again when you are back online.");
    else setErr((!r.ok && r.error) || "That did not go through. Try again.");
    setBusy(false);
  };

  return (
    <div className="proof">
      <header className="proof-top">
        <Link className="proof-word" href="/">
          Julian Gigola
        </Link>
        <span />
        <p className="proof-meta">{signed ? <b>{waiting.length ? "Signed 1 of 2" : "Signed"}</b> : "Contract"}</p>
      </header>
      <div className="proof-intro">
        <p className="proof-lab">{theirs ? `Contract · ${initial.role}` : "Contract"}</p>
        <h1>{signed ? "Signed." : (shootTitle(initial.text) ?? "Your contract.")}</h1>
      </div>
      <main className="ctr">
        <div className="ctr-who">
          <p>
            <b>From</b>
            {initial.from.map((l, i) => (
              <React.Fragment key={i}>
                {l}
                <br />
              </React.Fragment>
            ))}
          </p>
          <p>
            <b>For</b>
            {[initial.to.name, initial.to.email, initial.to.address].filter(Boolean).map((l, i) => (
              <React.Fragment key={i}>
                {l}
                <br />
              </React.Fragment>
            ))}
          </p>
        </div>
        <div className="ctr-text">{initial.text}</div>
        {signers.length && !signed ? (
          <div className="ctr-sigs">
            <p className="proof-lab">Signatures</p>
            <ol>
              {signers.map((x, i) => (
                <li key={i}>
                  <span>
                    {x.name}
                    <br />
                    <small>
                      {x.role}
                      {(i === 0) !== theirs ? <em> · you</em> : null}
                    </small>
                  </span>
                  <span data-ok={x.signed ? "" : undefined}>
                    {x.signed ? (
                      <>
                        Signed
                        <br />
                        <small>{when(x.signed.at)}</small>
                      </>
                    ) : (
                      "Waiting"
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
        {signed ? null : (
          <div className="ctr-bar" data-off={atForm || undefined}>
            <a className="proof-btn" href="#sign" onClick={toForm}>
              Go to signature
            </a>
          </div>
        )}
        {signed ? (
          <div className="ctr-done" role="status">
            {signers.length ? (
              <div className="ctr-marks">
                {signers.map((x, i) => (
                  <div key={i}>
                    <Mark s={x.signed} />
                    <p>
                      <b>{x.name}</b>, {x.role}
                      <br />
                      {x.signed ? when(x.signed.at) : "Not signed yet"}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <Mark s={signed} />
                <p>
                  Signed by <b>{signed.name}</b> on {when(signed.at)}.
                </p>
              </>
            )}
            {waiting.length ? (
              <p>
                Thanks. Waiting on {waiting.map((x) => x.name).join(" and ")}. I&apos;ll email you the final copy once everyone has signed.
              </p>
            ) : (
              <>
                {initial.sentAt ? (
                  <p>
                    Sent by <b>Julian Gigola</b> on {day(initial.sentAt)}.
                  </p>
                ) : null}
                <p>SHA-256 of this text: {signed.hash}</p>
                <p>A copy is in your email.</p>
              </>
            )}
            <p className="ctr-print" style={{ marginTop: 24 }}>
              <button type="button" className="proof-btn ghost" onClick={() => print()}>
                Print or save as PDF
              </button>
            </p>
          </div>
        ) : (
          // No `name` on the fields: a tap before the script runs would put them in the URL.
          <form className="ctr-sign" id="sign" ref={form} tabIndex={-1} aria-label="Sign the contract" onSubmit={submit} noValidate>
            <label>
              <span className="proof-lab">Full name</span>
              <input
                autoComplete="name"
                placeholder="First and last name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setErr(null);
                }}
              />
            </label>
            <label>
              <span className="proof-lab">Your email</span>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setErr(null);
                }}
              />
            </label>
            <div className="ctr-sigf">
              <span className="proof-lab">Signature</span>
              {typed ? (
                <div className="ctr-pad ctr-typed">
                  <i>{name.trim() || "Your name"}</i>
                </div>
              ) : (
                <SignPad
                  onChange={(m) => {
                    setMark(m);
                    setErr(null);
                  }}
                />
              )}
              <button
                type="button"
                className="ctr-alt"
                onClick={() => {
                  setTyped(!typed);
                  setErr(null);
                }}
              >
                {typed ? "Draw it instead" : "Can't draw? Use your typed name"}
              </button>
            </div>
            <label className="ctr-agree">
              <input
                type="checkbox"
                checked={agree}
                onChange={(e) => {
                  setAgree(e.target.checked);
                  setErr(null);
                }}
              />
              <span>{theirs ? `I agree to this contract as ${initial.role}.` : "I agree to this contract."}</span>
            </label>
            {err ? (
              <p className="proof-err" role="alert">
                {err}
              </p>
            ) : null}
            <button type="submit" className="proof-btn" data-off={!ready || busy || undefined}>
              {busy ? "Signing" : "Sign"}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
