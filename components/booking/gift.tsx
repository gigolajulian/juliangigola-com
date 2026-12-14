"use client";

import * as React from "react";
import Link from "next/link";
import { fieldStyle, loadStripe, PAY_FAILED, type Element, type Stripe, type StripeError } from "@/components/booking/deposit-step";
import { usd } from "@/components/booking/gift-code";
import { Field, FlowShell } from "@/components/enquiry/flow";
import { postJson } from "@/lib/http";
import { looksLikeEmail } from "@/lib/utils";

/* ── give a session (review A3), /book/gift ─────────────────────────
 * The buyer's details go to POST /api/gift (JG - BACKEND, #2167), which
 * answers a PaymentIntent and its `amount` in cents; the card pays it with
 * the deposit step's Stripe fields. The code is minted by Stripe's webhook
 * and sent by email, so there is nothing to poll. Stripe test mode only,
 * and only while `giftsUi()` (lib/flags/gifts.ts) is on.
 * ─────────────────────────────────────────────────────────────────── */

/** The review mock's frame for the gift (`/book`'s card and this page). */
export const GIFT_PHOTO = "/work/crave/01.jpg";
const NAME = "Give a session";
const LEAD = { name: "Session", href: "/book" };

type Made = { clientSecret: string; intentId: string; amount: number };
type Who = { buyerName: string; buyerEmail: string; toName: string; toEmail: string; note: string };

export function GiftBuy() {
  const [v, setV] = React.useState<Who>({ buyerName: "", buyerEmail: "", toName: "", toEmail: "", note: "" });
  const [bad, setBad] = React.useState<Partial<Record<keyof Who, string>>>({});
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [made, setMade] = React.useState<Made | null>(null);
  const [paid, setPaid] = React.useState(false);
  const f = (k: keyof Who) => ({ k, value: v[k], err: bad[k], onChange: (x: string) => setV({ ...v, [k]: x }) });

  const shell = (p: { head: string; sub?: string; body: React.ReactNode; bar?: React.ReactNode; ok?: string }) => (
    <FlowShell steps={[]} at={1} h1 lead={LEAD} {...p} sum={[]} photo={{ d: GIFT_PHOTO, l: GIFT_PHOTO }} name={NAME} over />
  );

  if (paid)
    return shell({
      ok: "Paid",
      head: "Paid.",
      sub: "The code is on its way.",
      body: null,
      bar: (
        <Link className="btn fill" href="/portfolio">
          See the work
        </Link>
      ),
    });
  if (made) return <GiftPay made={made} who={v} shell={shell} onBack={() => setMade(null)} onPaid={() => setPaid(true)} />;

  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const no: typeof bad = {};
        if (!v.buyerName.trim()) no.buyerName = "Add your name";
        if (!looksLikeEmail(v.buyerEmail.trim())) no.buyerEmail = "That email does not look right";
        if (v.toEmail.trim() && !looksLikeEmail(v.toEmail.trim())) no.toEmail = "That email does not look right";
        setBad(no);
        const first = Object.keys(no)[0];
        if (first) return e.currentTarget.querySelector<HTMLElement>(`#f-${first}`)?.focus();
        setBusy(true);
        setError("");
        const body = Object.fromEntries(
          Object.entries(v)
            .map(([k, x]) => [k, x.trim()])
            .filter(([, x]) => x),
        );
        const r = await postJson<Made>("/api/gift", body);
        setBusy(false);
        if (r.ok && r.data?.clientSecret && typeof r.data.amount === "number") return setMade(r.data);
        setError(
          !r.ok && r.status === 400 && r.error ? r.error : !r.ok && r.status === 429 ? "Too many tries. Wait a minute." : PAY_FAILED,
        );
      }}
    >
      {shell({
        head: NAME,
        sub: "A gift card for any session, sent by email.",
        body: (
          <>
            <fieldset className="grp">
              <legend className="lbl">You</legend>
              <Field label="Name" ac="name" req {...f("buyerName")} />
              <Field label="Email" type="email" ac="email" req {...f("buyerEmail")} />
            </fieldset>
            <fieldset className="grp">
              <legend className="lbl">For</legend>
              <Field label="Their name" {...f("toName")} />
              <Field label="Their email" type="email" {...f("toEmail")} />
              <Field label="Note" area {...f("note")} />
            </fieldset>
            {error ? (
              <p className="err" role="alert">
                {error}
              </p>
            ) : null}
          </>
        ),
        bar: (
          <button type="submit" className="btn fill" disabled={busy}>
            Continue to payment
          </button>
        ),
      })}
    </form>
  );
}

/** The card for a gift's intent: the deposit step's Stripe fields, Pay once all three are complete. */
function GiftPay({
  made,
  who,
  shell,
  onBack,
  onPaid,
}: {
  made: Made;
  who: Who;
  shell: (p: { head: string; sub?: string; body: React.ReactNode; bar?: React.ReactNode }) => React.ReactNode;
  onBack: () => void;
  onPaid: () => void;
}) {
  const box = React.useRef<HTMLDivElement>(null);
  const number = React.useRef<HTMLDivElement>(null);
  const expiry = React.useRef<HTMLDivElement>(null);
  const cvc = React.useRef<HTMLDivElement>(null);
  const els = React.useRef<{ stripe: Stripe; card: Element } | null>(null);
  const [ready, setReady] = React.useState(false);
  const [broken, setBroken] = React.useState(false);
  const [paying, setPaying] = React.useState(false);
  const [error, setError] = React.useState("");
  const [filled, setFilled] = React.useState({ number: false, expiry: false, cvc: false });
  const complete = filled.number && filled.expiry && filled.cvc;
  const price = usd(made.amount);

  React.useEffect(() => {
    let gone = false;
    const mounted: Element[] = [];
    loadStripe()
      .then((s) => {
        if (gone || !box.current || !number.current || !expiry.current || !cvc.current) return;
        const style = fieldStyle(box.current);
        const fields = s.elements({});
        const card = fields.create("cardNumber", {
          style,
          showIcon: true,
          iconStyle: "solid",
          disableLink: true,
          placeholder: "1234 1234 1234 1234",
        });
        const exp = fields.create("cardExpiry", { style });
        const code = fields.create("cardCvc", { style });
        card.on("ready", () => !gone && setReady(true));
        const fill = (k: keyof typeof filled) => (ev: { complete?: boolean }) =>
          !gone && setFilled((f) => (f[k] === !!ev.complete ? f : { ...f, [k]: !!ev.complete }));
        card.on("change", fill("number"));
        exp.on("change", fill("expiry"));
        code.on("change", fill("cvc"));
        card.mount(number.current);
        exp.mount(expiry.current);
        code.mount(cvc.current);
        mounted.push(card, exp, code);
        els.current = { stripe: s, card };
      })
      .catch(() => !gone && setBroken(true));
    return () => {
      gone = true;
      mounted.forEach((x) => {
        try {
          x.destroy();
        } catch {}
      });
      els.current = null;
    };
  }, []);

  const pay = async () => {
    const e = els.current;
    if (!e || paying) return;
    setPaying(true);
    setError("");
    const { error: no } = await e.stripe
      .confirmCardPayment(made.clientSecret, {
        payment_method: { card: e.card, billing_details: { name: who.buyerName.trim(), email: who.buyerEmail.trim() } },
      })
      .catch(() => ({ error: { type: "api_connection_error" } as StripeError }));
    setPaying(false);
    if (!no || no.payment_intent?.status === "succeeded" || no.payment_intent?.status === "processing") return onPaid();
    setError(no.type === "card_error" || no.type === "validation_error" ? no.message || "Your card was declined." : PAY_FAILED);
  };

  return shell({
    head: price,
    body: (
      <div ref={box} className="f-stack" role="region" aria-label="Payment" aria-busy={!ready}>
        <label className="fld">
          <span className="lbl mute">Card</span>
          <div ref={number} className="f-card" />
        </label>
        <div className="f-two">
          <label className="fld">
            <span className="lbl mute">Expiry</span>
            <div ref={expiry} className="f-card" />
          </label>
          <label className="fld">
            <span className="lbl mute">CVC</span>
            <div ref={cvc} className="f-card" />
          </label>
        </div>
        <p className="lbl mute">Card payment through Stripe.</p>
        {broken || error ? (
          <p className="err" role="alert">
            {broken ? "The payment form did not load." : error}
          </p>
        ) : null}
      </div>
    ),
    bar: (
      <>
        <button type="button" className="btn" onClick={onBack}>
          Back
        </button>
        <button type="button" className="btn fill" onClick={pay} disabled={!ready || !complete || paying}>
          {paying ? "Paying" : ready && !complete ? "Enter your card to pay" : `Pay ${price}`}
        </button>
      </>
    ),
  });
}
