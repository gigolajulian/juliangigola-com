"use client";

import * as React from "react";
import { ink, loadStripe, type Element, type Stripe, type StripeError } from "@/components/booking/deposit-step";
import { useGifts } from "@/lib/flags/gifts";
import { postJson } from "@/lib/http";
import { SESSIONS, type SessionSlug } from "@/lib/booking/catalog";
import { depositFor } from "@/lib/leads/deposit-terms";

/* ── Give a session ─────────────────────────────────────────────────
 * The quiet card at the end of /book (behind `?gifts`, lib/flags/gifts.ts): a button opens the buyer's details, then
 * Stripe's Payment Element. The buyer picks a session and "Deposit only" or "Full session"; POST /api/gift prices it on
 * the server and makes the PaymentIntent; the paid webhook mints the code and emails it, so after paying there is nothing
 * to poll. Spending a code is the deposit step's.
 * ─────────────────────────────────────────────────────────────── */

/** What can be given: the catalog's paid sessions (no weddings, no calls), in the order /book lists them. */
const GIVE: SessionSlug[] = ["portraits", "headshots", "graduation", "studio-digitals", "model-test"];
type Kind = "deposit" | "full";
/** The booking event slug the server takes ("digitals" for studio-digitals) and the prices, all read from the catalog. */
const give = (slug: SessionSlug) => {
  const s = SESSIONS[slug];
  const event = s.cal?.split("/")[1] ?? slug;
  return { slug, event, name: s.name, deposit: depositFor(event), full: s.from };
};
const NOTE_MAX = 300;
const FAILED = "That did not go through. Try again, or write to hello@juliangigola.com.";

type Stage = "idle" | "form" | "pay" | "paid";

export function GiftCard() {
  return useGifts() ? <Gift /> : null;
}

function Gift() {
  const [stage, setStage] = React.useState<Stage>("idle");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [secret, setSecret] = React.useState("");
  const [who, setWho] = React.useState({ name: "", email: "" });
  const [pick, setPick] = React.useState<SessionSlug>("portraits");
  const [kind, setKind] = React.useState<Kind>("deposit");
  // The amount the server priced, in cents: what the Pay button says.
  const [cents, setCents] = React.useState(0);
  const item = give(pick);
  // A session with no set price has no full gift (model test).
  const kindNow: Kind = item.full == null ? "deposit" : kind;
  const price = kindNow === "full" ? item.full! : item.deposit;
  const line = `${item.name}, ${kindNow === "full" ? "full session" : "deposit only"}: $${price}`;
  const box = React.useRef<HTMLElement>(null);
  const mount = React.useRef<HTMLDivElement>(null);
  const live = React.useRef<{ stripe: Stripe; elements: object } | null>(null);
  const [ready, setReady] = React.useState(false);

  const start = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? "").trim();
    const name = v("buyerName");
    const email = v("buyerEmail");
    if (!name || !email) return setError("Add your name and email.");
    setBusy(true);
    setError("");
    const r = await postJson<{ clientSecret: string; amount: number }>("/api/gift", {
      sessionType: item.event,
      kind: kindNow,
      buyerName: name,
      buyerEmail: email,
      toName: v("toName") || undefined,
      toEmail: v("toEmail") || undefined,
      note: v("note").slice(0, NOTE_MAX) || undefined,
    });
    setBusy(false);
    if (!r.ok) return setError(r.error ?? FAILED);
    setWho({ name, email });
    setSecret(r.data.clientSecret);
    setCents(r.data.amount);
    setStage("pay");
  };

  // Stripe's Payment Element, once there is an intent to pay.
  React.useEffect(() => {
    if (stage !== "pay" || !secret) return;
    let gone = false;
    let el: Element | undefined;
    loadStripe()
      .then((s) => {
        if (gone || !mount.current || !box.current) return;
        const dark = Number(/\d+/.exec(ink(box.current).fg)?.[0] ?? 0) > 128;
        const elements = s.elements({
          clientSecret: secret,
          appearance: {
            theme: dark ? "night" : "stripe",
            variables: { borderRadius: "2px", fontFamily: '"Helvetica Neue", Arial, sans-serif' },
          },
        });
        el = elements.create("payment", { layout: "tabs" });
        el.on("ready", () => !gone && setReady(true));
        el.mount(mount.current);
        live.current = { stripe: s, elements };
      })
      .catch(() => !gone && setError("The payment form did not load. Try again."));
    return () => {
      gone = true;
      setReady(false);
      live.current = null;
      try {
        el?.destroy();
      } catch {}
    };
  }, [stage, secret]);

  const pay = async () => {
    const l = live.current;
    if (!l || busy) return;
    setBusy(true);
    setError("");
    const { error: no } = await l.stripe
      .confirmPayment({
        elements: l.elements,
        redirect: "if_required",
        confirmParams: { return_url: location.href, payment_method_data: { billing_details: { name: who.name, email: who.email } } },
      })
      .catch(() => ({ error: { type: "api_connection_error" } as StripeError }));
    setBusy(false);
    if (no) return setError(no.type === "card_error" || no.type === "validation_error" ? no.message || FAILED : FAILED);
    setStage("paid");
  };

  return (
    <section className="gift" id="gift" aria-labelledby="gift-h" ref={box}>
      <h2 id="gift-h">Give a session</h2>
      <p>
        A gift code pays for one session of the kind you pick, either the deposit or the whole session. It works once and is good for a
        year.
      </p>
      {stage === "idle" ? (
        <button type="button" className="btn" onClick={() => setStage("form")}>
          Give a session
        </button>
      ) : null}
      {stage === "form" ? (
        <form className="f-stack" onSubmit={start} noValidate>
          <div className="fld" role="group" aria-label="Session">
            <span className="lbl mute">Session</span>
            <div className="times lbl">
              {GIVE.map((x) => (
                <button key={x} type="button" className="opt" aria-pressed={x === pick} onClick={() => setPick(x)}>
                  {SESSIONS[x].name}
                </button>
              ))}
            </div>
          </div>
          <div className="fld" role="group" aria-label="What it covers">
            <span className="lbl mute">What it covers</span>
            <div className="times lbl" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <button type="button" className="opt" aria-pressed={kindNow === "deposit"} onClick={() => setKind("deposit")}>
                Deposit only
              </button>
              <button
                type="button"
                className="opt"
                aria-pressed={kindNow === "full"}
                disabled={item.full == null}
                onClick={() => setKind("full")}
              >
                Full session
              </button>
            </div>
            <span className="mute">{kindNow === "deposit" ? "They pay the rest on the day." : "Nothing is owed on the day."}</span>
          </div>
          <p role="status" aria-live="polite">
            {line}
          </p>
          <Field id="gift-buyer" name="buyerName" label="Your name" autoComplete="name" required />
          <Field id="gift-email" name="buyerEmail" label="Your email" type="email" autoComplete="email" required />
          <Field id="gift-to" name="toName" label="Their name (optional)" autoComplete="off" />
          <Field id="gift-to-email" name="toEmail" label="Their email (optional)" type="email" autoComplete="off" />
          <div className="fld">
            <label className="lbl mute" htmlFor="gift-note">
              A note (optional)
            </label>
            <textarea id="gift-note" name="note" rows={3} maxLength={NOTE_MAX} />
          </div>
          {error ? (
            <p className="err" role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" className="btn fill" disabled={busy}>
            {busy ? "One moment" : `Continue to pay $${price}`}
          </button>
        </form>
      ) : null}
      {stage === "pay" ? (
        <div className="f-stack">
          <div ref={mount} className="gift-pe" aria-busy={!ready} />
          {error ? (
            <p className="err" role="alert">
              {error}
            </p>
          ) : null}
          <button type="button" className="btn fill" onClick={pay} disabled={!ready || busy}>
            {busy ? "Paying" : `Pay $${cents / 100}`}
          </button>
        </div>
      ) : null}
      {stage === "paid" ? (
        <p role="status" aria-live="polite">
          Paid. The code is on its way.
        </p>
      ) : null}
    </section>
  );
}

function Field({
  id,
  name,
  label,
  type = "text",
  autoComplete,
  required,
}: {
  id: string;
  name: string;
  label: string;
  type?: string;
  autoComplete: string;
  required?: boolean;
}) {
  return (
    <div className="fld">
      <label className="lbl mute" htmlFor={id}>
        {label}
      </label>
      <input id={id} name={name} type={type} autoComplete={autoComplete} aria-required={required || undefined} />
    </div>
  );
}
