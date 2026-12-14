"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { depositFor } from "@/lib/leads/deposit-terms";
import type { Status } from "@/lib/booking/deposit";
import type { Booking } from "@/lib/booking/rules";
import { getJson, postJson } from "@/lib/http";
import { GiftCode, type Applied } from "@/components/booking/gift-code";
import { giftsUi } from "@/lib/flags/gifts";

/* ── the deposit ─────────────────────────────────────────────────────
 * Behind `?deposit`: a paid session's deposit
 * taken in the card, after its form.
 * Stripe's card fields, dressed as the site.
 * The server side is JG - BACKEND's: POST /api/deposit makes the
 * PaymentIntent (and says 409 when the time has gone), its webhook books
 * the time through the lock, GET /api/deposit/<id> says how that went.
 * ─────────────────────────────────────────────────────────────────── */

export type StripeError = { type: string; message?: string; payment_intent?: { status?: string } };
export type Stripe = {
  elements: (o: object) => Elements;
  confirmCardPayment: (secret: string, o: object) => Promise<{ error?: StripeError }>;
  confirmPayment: (o: object) => Promise<{ error?: StripeError }>;
};
export type Element = {
  mount: (el: HTMLElement) => void;
  on: (e: string, f: (ev: { availablePaymentMethods?: object; complete?: boolean }) => void) => void;
  update: (o: object) => void;
  destroy: () => void;
};
export type Elements = { create: (t: "cardNumber" | "cardExpiry" | "cardCvc" | "expressCheckout", o?: object) => Element };
declare global {
  interface Window {
    Stripe?: (key: string) => Stripe;
  }
}

let stripe: Promise<Stripe> | null = null;
/** Stripe.js from Stripe, once, as it asks to be loaded. */
export function loadStripe() {
  stripe ??= new Promise<Stripe>((ok, no) => {
    const go = () => {
      try {
        ok(window.Stripe!(process.env.NEXT_PUBLIC_STRIPE_PK!));
      } catch (e) {
        stripe = null;
        no(e);
      }
    };
    if (window.Stripe) return go();
    const s = document.createElement("script");
    s.src = "https://js.stripe.com/v3/";
    s.onload = go;
    s.onerror = () => {
      stripe = null;
      no(new Error("stripe"));
    };
    document.head.append(s);
  });
  return stripe;
}

/** A CSS color as Stripe reads it (the site's tokens are oklch). */
function rgb(css: string) {
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = css;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
  // Stripe's variables take rgb() only; the hairline's alpha goes in a rule.
  return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(3)})`;
}

/** The page's ink, read off it so the fields follow light and dark. */
function ink(el: HTMLElement) {
  const s = getComputedStyle(el);
  const v = (n: string) => rgb(s.getPropertyValue(n).trim());
  return { fg: v("--foreground"), muted: v("--muted-foreground"), accent: v("--accent") };
}

/** The card fields' type and color; their hairlines are the page's own
    (the boxes they mount in). One-color brand icon. */
export function fieldStyle(el: HTMLElement) {
  const { fg, muted, accent } = ink(el);
  return {
    base: {
      color: fg,
      iconColor: fg,
      fontFamily: '"Helvetica Neue", Arial, sans-serif',
      fontWeight: "600",
      fontSize: "16px",
      fontSmoothing: "antialiased",
      ...(document.documentElement.hasAttribute("data-layout") && { letterSpacing: "1.54px" }),
      "::placeholder": { color: muted },
    },
    invalid: { color: accent, iconColor: accent },
  };
}

/** The wallet button in the page's ink: black in dark, white in light.
    Light ink means a dark page. */
function walletTheme(el: HTMLElement) {
  const dark = Number(/\d+/.exec(ink(el).fg)?.[0] ?? 0) > 128;
  return dark ? { applePay: "black", googlePay: "black" } : { applePay: "white-outline", googlePay: "white" };
}

export const PAY_FAILED = "That did not go through. Try again, or write to hello@juliangigola.com.";

/* The slot hold's id, one per tab and sent with every deposit: the server holds the time under it while the card is
   paid (`holdOwn`), so my own hold never blocks my retry, an edit, or a reload. */
let tabHold: string | undefined;
function holdId() {
  try {
    const id = sessionStorage.getItem("jg-hold") ?? crypto.randomUUID();
    sessionStorage.setItem("jg-hold", id);
    return id;
  } catch {
    return (tabHold ??= crypto.randomUUID());
  }
}

/** The booking the card posts, with the phone it always asks for. */
export type DepositBody = Booking & {
  /** E.164; the server adds it to the notes itself. */
  phone: string;
  session?: string;
};

type Stage = "loading" | "ready" | "paying" | "confirming" | "taken" | "held" | "refunded" | "failed" | "slow" | "broken" | "declined";

export function DepositStep({
  body,
  rows,
  onBooked,
  onTaken,
  onBack,
  shell,
  head,
  refs,
  price,
}: {
  /** JG V3's stepper's shell: `head` is the deposit figure, `rows` the bill, the "Deposit today" row the live one. */
  shell: (p: { head: string; sub?: string; body: React.ReactNode; bar: React.ReactNode }) => React.ReactNode;
  /** The card's References (`refs` files, `picks`), sent once the intent exists. */
  refs?: FormData | null;
  head?: React.ReactNode;
  body: DepositBody;
  rows: [string, string][];
  onBooked: () => void;
  /** The time went before the payment: back to the times. */
  onTaken: () => void;
  /** Back to the form, what was typed still in it. */
  onBack: () => void;
  /** A mini session (`/api/minis`): paid in full, these dollars, not a deposit. */
  price?: number;
}) {
  const box = React.useRef<HTMLDivElement>(null);
  const number = React.useRef<HTMLDivElement>(null);
  const expiry = React.useRef<HTMLDivElement>(null);
  const cvc = React.useRef<HTMLDivElement>(null);
  const wallet = React.useRef<HTMLDivElement>(null);
  const els = React.useRef<{ stripe: Stripe; card: Element } | null>(null);
  const [stage, setStage] = React.useState<Stage>("loading");
  const [error, setError] = React.useState("");
  const [tries, setTries] = React.useState(0);
  const [wallets, setWallets] = React.useState(false);
  /* Which of the card's three fields Stripe says are complete. Pay waits for all three: a tap on an empty card made the
     intent and held the time for 10 minutes before Stripe checked it (review F3). */
  const [filled, setFilled] = React.useState({ number: false, expiry: false, cvc: false });
  const complete = filled.number && filled.expiry && filled.cvc;
  /* A gift code that checked out (review A3): it books with no card, no poll and no references. */
  const [gift, setGift] = React.useState<Applied | null>(null);
  /* Development only, to see the ends without a charge: `?sim=no` (a
     decline), `ok`, `taken`, `refunded`, `failed`, `slow`, `broken`. */
  const sim =
    process.env.NODE_ENV === "production" ? null : typeof location === "undefined" ? null : new URLSearchParams(location.search).get("sim");
  /** One source for every pay button: when it takes a tap, and what it says while busy (null: its own idle words). */
  const canPay = gift
    ? stage === "ready" || stage === "loading"
    : (stage === "ready" && (complete || !!sim)) || (!!sim && stage === "loading");
  // The session's deposit in dollars, for the words and the wallet sheet; the server sets the charge itself.
  const usd = price ?? depositFor(body.slug);
  const payLabel = gift
    ? stage === "paying"
      ? "Booking"
      : "Book with gift code"
    : stage === "paying"
      ? "Paying"
      : stage === "confirming"
        ? "Confirming"
        : stage === "ready" && !complete && !sim
          ? "Enter your card to pay"
          : error
            ? `Try again · $${usd}`
            : null;

  /* The intent, made on Pay (409 `taken`: the time has gone). A retry with the same details confirms the one already
     made: a second intent for a payment whose answer was lost would be refused as "taken" and refunded (audit 8853ae1). */
  const kept = React.useRef<{ key: string; made: { clientSecret: string; intentId: string } } | null>(null);
  const make = async (): Promise<{ clientSecret: string; intentId: string } | null> => {
    const key = JSON.stringify(body);
    if (kept.current?.key === key) return kept.current.made;
    const r = await postJson<{ clientSecret: string; intentId: string }>("/api/deposit", { ...body, hold: holdId() });
    if (!r.ok && (r.code === "taken" || r.code === "held")) {
      setStage(r.code);
      return null;
    }
    if (!r.ok) throw new Error(r.error ?? String(r.status));
    const made = r.data;
    // References ride beside the intent before the charge, so the "Deposit paid" mail finds them. Never in the way of paying.
    if (refs) await fetch(`/api/deposit/${encodeURIComponent(made.intentId)}`, { method: "PUT", body: refs }).catch(() => {});
    kept.current = { key, made };
    return made;
  };
  const back = (msg: string) => {
    setError(msg);
    setStage("ready");
  };
  // Stripe's own words for a declined card; mine for anything else.
  const words = (no: StripeError) =>
    no.type === "card_error" || no.type === "validation_error" ? no.message || "Your card was declined." : PAY_FAILED;
  /* Paid: the booking is the webhook's. Asked once a second for 20. */
  const paid = async (intentId: string) => {
    setStage("confirming");
    for (let n = 0; n < 20; n++) {
      await new Promise((go) => setTimeout(go, 1000));
      const r = await getJson<{ status: Status }>(`/api/deposit/${encodeURIComponent(intentId)}`);
      const status = r.ok ? r.data?.status : undefined;
      if (status === "booked") return onBooked();
      if (status === "refunded" || status === "failed") return setStage(status);
    }
    setStage("slow");
  };
  // The wallet's handler is set once; it calls these as they are now.
  // Confirmed again after a lost answer, Stripe refuses an intent that already went through: that one is paid.
  const no = (e: StripeError, intentId: string) =>
    e.payment_intent?.status === "succeeded" || e.payment_intent?.status === "processing" ? void paid(intentId) : back(words(e));
  const now = React.useRef({ make, back, words, paid, no });
  React.useEffect(() => {
    now.current = { make, back, words, paid, no };
  });

  /* Stripe's separate card fields (they carry a one-color brand icon,
     which the Payment Element does not), and Apple Pay or Google Pay
     over them where the browser has one (Express Checkout). */
  React.useEffect(() => {
    let gone = false;
    const made: Element[] = [];
    loadStripe()
      .then((s) => {
        if (gone || !box.current || !number.current || !expiry.current || !cvc.current || !wallet.current) return;
        const style = fieldStyle(box.current);
        // No web fonts: the card fields set Helvetica Neue (fieldStyle), the stand-in for the card's Neue Haas, which Adobe Fonts
        // will not serve into Stripe's frame. The old Plex Mono load was unused since 2026-10-20 and the CSP refused it.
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
        card.on("ready", () => !gone && setStage("ready"));
        // fresh fields start empty, so Pay waits again after a Try again too
        setFilled({ number: false, expiry: false, cvc: false });
        const fill = (k: keyof typeof filled) => (ev: { complete?: boolean }) =>
          !gone && setFilled((f) => (f[k] === !!ev.complete ? f : { ...f, [k]: !!ev.complete }));
        card.on("change", fill("number"));
        exp.on("change", fill("expiry"));
        code.on("change", fill("cvc"));
        card.mount(number.current);
        exp.mount(expiry.current);
        code.mount(cvc.current);
        const express = s.elements({
          mode: "payment",
          amount: usd * 100,
          currency: "usd",
          allowedPaymentMethodTypes: ["card"],
          appearance: { variables: { borderRadius: "2px" } },
        });
        const wall = express.create("expressCheckout", {
          paymentMethods: { applePay: "always", googlePay: "always", link: "never", paypal: "never", amazonPay: "never", klarna: "never" },
          buttonHeight: 48,
          buttonTheme: walletTheme(box.current),
        });
        wall.on("ready", (e) => !gone && setWallets(!!e.availablePaymentMethods));
        wall.on("loaderror", () => !gone && setWallets(false));
        wall.on("confirm", async () => {
          setError("");
          try {
            const m = await now.current.make();
            if (!m) return;
            const { error: no } = await s.confirmPayment({
              elements: express,
              clientSecret: m.clientSecret,
              redirect: "if_required",
              confirmParams: {
                return_url: location.href,
                payment_method_data: { billing_details: { name: body.name, email: body.email } },
              },
            });
            if (no) return now.current.no(no, m.intentId);
            void now.current.paid(m.intentId);
          } catch {
            now.current.back(PAY_FAILED);
          }
        });
        wall.mount(wallet.current);
        made.push(card, exp, code, wall);
        els.current = { stripe: s, card };
      })
      .catch(() => !gone && setStage("broken"));
    // Light and dark, as the rest of the card.
    const retheme = () => {
      if (!box.current) return;
      made.slice(0, 3).forEach((f) => f.update({ style: fieldStyle(box.current!) }));
      made[3]?.update({ buttonTheme: walletTheme(box.current) });
    };
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", retheme);
    const mo = new MutationObserver(() => requestAnimationFrame(() => !gone && retheme()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    return () => {
      gone = true;
      mq.removeEventListener("change", retheme);
      mo.disconnect();
      /* Stripe destroys an element itself when it fails to load (the
         wallet with no Apple or Google Pay, a key the account rejects);
         destroying it again throws and would take the page down. */
      made.forEach((f) => {
        try {
          f.destroy();
        } catch {}
      });
      els.current = null;
    };
  }, [tries, body.name, body.email, usd]);

  /* The gift path: POST /api/deposit with the code books at once ({ gift: true, status: "booked" }). */
  const redeem = async (code: string) => {
    setStage("paying");
    setError("");
    const r = await postJson<{ gift?: boolean; status?: string }>("/api/deposit", { ...body, hold: holdId(), gift: code });
    if (r.ok && r.data?.gift && r.data.status === "booked") return onBooked();
    if (!r.ok && r.code === "taken") return setStage("taken");
    back(!r.ok && (r.code === "gift" || r.code === "gift_short") && r.error ? r.error : PAY_FAILED);
  };
  const pay = async () => {
    const e = els.current;
    if (stage === "paying") return;
    if (gift) return redeem(gift.code);
    if (sim) {
      setStage("paying");
      setError("");
      await new Promise((go) => setTimeout(go, 900));
      if (sim === "no") {
        setError("Your card was declined.");
        return setStage("declined");
      }
      if (sim === "ok") return onBooked();
      return setStage(sim as Stage);
    }
    if (!e) return;
    setStage("paying");
    setError("");
    let m: Awaited<ReturnType<typeof make>>;
    try {
      m = await make();
    } catch {
      return back(PAY_FAILED);
    }
    if (!m) return;
    // 3D Secure, where the bank asks for it, opens over the page.
    const { error: no } = await e.stripe
      .confirmCardPayment(m.clientSecret, { payment_method: { card: e.card, billing_details: { name: body.name, email: body.email } } })
      .catch(() => ({ error: { type: "api_connection_error" } as StripeError }));
    if (no) return now.current.no(no, m.intentId);
    void paid(m.intentId);
  };
  const retry = () => {
    setError("");
    setStage("loading");
    setTries((t) => t + 1);
  };

  /* The ends, both looks: a headline, what happened, and the way on (`edit`: Edit details beside it). */
  const ends: Partial<Record<Stage, { line: string; why: string; on?: [string, () => void]; edit?: true }>> = {
    declined: {
      line: "Card declined.",
      why: `${error} Nothing was charged.`,
      on: [`Try again · $${usd}`, retry],
      edit: true,
    },
    taken: { line: "Time taken.", why: "That time was just taken. Nothing was charged. Pick another.", on: ["Pick another time", onTaken] },
    held: {
      line: "Time held.",
      why: "Someone is booking this time. Nothing was charged. Pick another.",
      on: ["Pick another time", onTaken],
    },
    refunded: {
      line: "Time taken.",
      why: `That time was just taken. Your ${price ? "payment" : "deposit"} is on its way back.`,
      on: ["Pick another time", onTaken],
    },
    failed: { line: "Paid.", why: "Payment received. I’ll email you to set the time." },
    slow: { line: "Confirming.", why: "Still confirming. You’ll get an email." },
    broken: { line: "Not loaded.", why: "The payment form did not load.", on: ["Try again", retry], edit: true },
  };
  const end = ends[stage];

  const bill = (
    <div className="bill lbl">
      {rows.map(([k, v]) => (
        <div key={k} className={k === "Deposit today" || k === "Paid in full" ? "now" : undefined}>
          <span>{k}</span>
          <span>{v}</span>
        </div>
      ))}
    </div>
  );
  const btns = (acts: [string, () => void][]) =>
    acts.map(([label, go], i) => (
      <button key={label} type="button" className={i === acts.length - 1 ? "btn fill" : "btn"} onClick={go}>
        {label}
      </button>
    ));
  /* The ends in the master's error box, with the way on. */
  if (end) {
    const acts: [string, () => void][] = [
      ...(end.edit ? [["Edit details", onBack] as [string, () => void]] : []),
      ...(end.on ? [end.on] : []),
    ];
    return shell({
      head: end.line,
      body: (
        <div ref={box} className="f-stack" role="region" aria-label="Deposit">
          <p className="err" role="alert">
            {end.why}
          </p>
          {bill}
        </div>
      ),
      bar: btns(acts),
    });
  }
  return shell({
    head: "Hold the date",
    sub: price ? `$${usd}, paid in full.` : `$${usd} holds your date. The balance is due after the shoot.`,
    body: (
      <div ref={box} className="f-stack" role="region" aria-label="Deposit" aria-busy={stage === "loading"}>
        {head}
        {bill}
        {giftsUi() ? <GiftCode gift={gift} onGift={setGift} /> : null}
        {/* kept mounted under a gift, so taking the code off brings the card back as it was */}
        <div className={gift ? "hidden" : "contents"}>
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
          <div ref={wallet} className={cn(!wallets && "hidden")} />
        </div>
        <p className="lbl mute">
          90% refund up to 48 hours before the shoot, 70% up to 24 hours. Reschedule up to 24 hours before. Card payment through Stripe. By
          paying you agree to the{" "}
          <a
            href="/legal#terms"
            target="_blank"
            rel="noreferrer"
            style={{
              color: "color-mix(in srgb, var(--accent) 65%, var(--foreground))",
              textDecoration: "underline",
              textUnderlineOffset: "0.2em",
            }}
          >
            booking terms
          </a>
          .
        </p>
        {error ? (
          <p className="err" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    ),
    bar: (
      <>
        <button type="button" className="btn" onClick={onBack}>
          Back
        </button>
        <button type="button" className="btn fill" onClick={pay} disabled={!canPay}>
          {payLabel ?? (price ? `Pay $${usd}` : `Pay $${usd} deposit`)}
        </button>
      </>
    ),
  });
}
