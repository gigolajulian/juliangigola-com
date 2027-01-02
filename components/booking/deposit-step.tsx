"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { depositWith, giftDeposit, pairOf } from "@/lib/booking/extras";
import type { Status } from "@/lib/booking/deposit";
import { DEPOSIT_POLICY, MINI_POLICY, type Booking } from "@/lib/booking/rules";
import { getJson, postJson } from "@/lib/http";
import { useGifts } from "@/lib/flags/gifts";

/* ── the deposit ─────────────────────────────────────────────────────
 * Behind `?deposit`: a paid session's deposit
 * taken in the card, after its form.
 * Stripe's card fields, dressed as the site.
 * The server side is JG - BACKEND's: POST /api/deposit makes the
 * PaymentIntent (and says 409 when the time has gone), its webhook books
 * the time through the lock, GET /api/deposit/<id> says how that went.
 * ─────────────────────────────────────────────────────────────────── */

export type StripeError = { type: string; code?: string; message?: string; payment_intent?: { status?: string } };
export type Stripe = {
  elements: (o: object) => Elements;
  confirmCardPayment: (secret: string, o: object) => Promise<{ error?: StripeError }>;
  confirmPayment: (o: object) => Promise<{ error?: StripeError }>;
};
export type Element = {
  mount: (el: HTMLElement) => void;
  on: (e: string, f: (ev: { availablePaymentMethods?: object; complete?: boolean; resolve?: (o: object) => void }) => void) => void;
  update: (o: object) => void;
  destroy: () => void;
};
type Elements = { create: (t: "cardNumber" | "cardExpiry" | "cardCvc" | "expressCheckout" | "payment", o?: object) => Element };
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
export function ink(el: HTMLElement) {
  const s = getComputedStyle(el);
  const v = (n: string) => rgb(s.getPropertyValue(n).trim());
  return { fg: v("--foreground"), muted: v("--muted-foreground"), accent: v("--accent") };
}

/** The card fields' type and color; their hairlines are the page's own
    (the boxes they mount in). One-color brand icon. */
function fieldStyle(el: HTMLElement) {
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

/** The wallet button in the page's own tone: black in dark, white in light. Stripe has no outline for a black one, so
    `.f-wal` draws the same grey line round both (Julian, 2026-12-27).
    Light ink means a dark page. */
function walletTheme(el: HTMLElement) {
  const dark = Number(/\d+/.exec(ink(el).fg)?.[0] ?? 0) > 128;
  return dark ? { applePay: "black", googlePay: "black" } : { applePay: "white", googlePay: "white" };
}

const GIFT_REASON: Record<string, string> = {
  none: "I can’t find that code.",
  used: "That code has been used.",
  expired: "That code has expired.",
};
const GIFT_SHORT = "That code does not cover this deposit.";
const GIFT_OFFLINE = "I could not check the code. Try again.";
const PAY_FAILED = "That did not go through. Try again, or write to hello@juliangigola.com.";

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

/** The bill's last row beside the photos: what the deposit leaves. */
export const LEFT_ROW = "Left to pay after the shoot";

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
  after,
  wall,
}: {
  /** JG V3's stepper's shell: `head` is the deposit figure, `rows` the bill, the "Deposit today" row the live one. */
  shell: (p: { head: string; sub?: string; body: React.ReactNode; bar: React.ReactNode }) => React.ReactNode;
  /** The card's References (`refs` files, `picks`), sent once the intent exists. */
  refs?: FormData | null;
  head?: React.ReactNode;
  body: DepositBody;
  rows: [string, string][];
  /** `gift`: booked with a gift code, no card and no deposit charged. `id`: the booking. */
  onBooked: (o?: { gift?: "deposit" | "full"; id?: string }) => void;
  /** The time went before the payment: back to the times. */
  onTaken: () => void;
  /** Back to the form, what was typed still in it. */
  onBack: () => void;
  /** A mini session (`/api/minis`): paid in full, these dollars, not a deposit. */
  price?: number;
  /** What follows the payment, said over it. */
  after?: string;
  /** Beside the photos (`WallShell`): the heading, the session under it, what the extras add, which a full gift does not pay, and the whole. */
  wall?: { head: string; sub: string; extras: number; total?: number };
}) {
  const box = React.useRef<HTMLDivElement>(null);
  const number = React.useRef<HTMLDivElement>(null);
  const expiry = React.useRef<HTMLDivElement>(null);
  const cvc = React.useRef<HTMLDivElement>(null);
  const apple = React.useRef<HTMLDivElement>(null);
  const google = React.useRef<HTMLDivElement>(null);
  const els = React.useRef<{ stripe: Stripe; card: Element } | null>(null);
  const [stage, setStage] = React.useState<Stage>("loading");
  const [error, setError] = React.useState("");
  const [tries, setTries] = React.useState(0);
  /* Which wallets the browser has. Until Stripe says (`undefined`) each keeps its place, so the card fields under them
     do not move; `waited` gives the place up when it never does. */
  const [wallets, setWallets] = React.useState<{ applePay?: boolean; googlePay?: boolean }>({});
  const [waited, setWaited] = React.useState(false);
  const noWallet = (k: "applePay" | "googlePay") => wallets[k] === false || (waited && !wallets[k]);
  /* A gift code (behind `?gifts`): `giftOpen` shows the field, `gift` is the code once it checked out and covers the deposit. */
  const giftsShown = useGifts();
  const [giftOpen, setGiftOpen] = React.useState(false);
  const [giftCode, setGiftCode] = React.useState("");
  const [gift, setGift] = React.useState<{ code: string; kind: "deposit" | "full"; label: string } | null>(null);
  const [giftSays, setGiftSays] = React.useState("");
  const [checking, setChecking] = React.useState(false);
  /* Which of the card's three fields Stripe says are complete. Pay waits for all three: a tap on an empty card made the
     intent and held the time for 10 minutes before Stripe checked it (review F3). */
  const [filled, setFilled] = React.useState({ number: false, expiry: false, cvc: false });
  const complete = filled.number && filled.expiry && filled.cvc;
  /* Development only, to see the ends without a charge: `?sim=no` (a
     decline), `ok`, `taken`, `refunded`, `failed`, `slow`, `broken`. */
  const sim =
    process.env.NODE_ENV === "production" ? null : typeof location === "undefined" ? null : new URLSearchParams(location.search).get("sim");
  /** One source for every pay button: when it takes a tap, and what it says while busy (null: its own idle words). */
  const canPay = (stage === "ready" && (complete || !!sim)) || (!!sim && stage === "loading");
  // The session's deposit in dollars, for the words and the wallet sheet; the server sets the charge itself.
  const usd = price ?? depositWith(body.slug, body.extras);
  const payLabel =
    stage === "paying"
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
  // Whether this card holds its time unpaid: left without paying, it gives the time back (`giveBack`).
  const held = React.useRef(false);
  const make = async (): Promise<{ clientSecret: string; intentId: string } | null> => {
    const key = JSON.stringify(body);
    if (kept.current?.key === key) return kept.current.made;
    const r = await postJson<{ clientSecret: string; intentId: string; amount?: number }>("/api/deposit", { ...body, hold: holdId(), shown: usd });
    if (!r.ok && (r.code === "taken" || r.code === "held")) {
      setStage(r.code);
      return null;
    }
    if (!r.ok && r.code === "price") {
      back(r.error ?? PAY_FAILED);
      return null;
    }
    if (!r.ok) throw new Error(r.error ?? String(r.status));
    held.current = true;
    const made = r.data;
    // Never charge a figure the button did not say: mid-deploy, the server can still be on the other deposit. The hold goes back on leaving.
    if (made.amount !== undefined && made.amount !== usd * 100) throw new Error("amount");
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
    held.current = false;
    setStage("confirming");
    for (let n = 0; n < 20; n++) {
      await new Promise((go) => setTimeout(go, 1000));
      const r = await getJson<{ status: Status; booking?: { uid: string } }>(`/api/deposit/${encodeURIComponent(intentId)}`);
      const status = r.ok ? r.data?.status : undefined;
      if (r.ok && status === "booked") return onBooked({ id: r.data.booking?.uid });
      if (status === "refunded" || status === "failed") return setStage(status);
    }
    setStage("slow");
  };
  // The wallet's handler is set once; it calls these as they are now.
  // Confirmed again after a lost answer, Stripe refuses an intent that already went through: that one is paid.
  const no = (e: StripeError, intentId: string) => {
    if (e.payment_intent?.status === "succeeded" || e.payment_intent?.status === "processing") return void paid(intentId);
    /* Declined: the webhook gave the time back, so the next Pay holds it again with a new intent. This one can no
       longer charge on its own, so a second one is safe here (unlike a lost answer, above). */
    // A failed bank check (3D Secure) is not a card_error, but it fails the intent the same way.
    if (e.type === "card_error" || e.code === "payment_intent_authentication_failure") {
      kept.current = null;
      held.current = false;
    }
    back(words(e));
  };
  const now = React.useRef({ make, back, words, paid, no });
  /* Left unpaid (back to the times or the form, or the tab closed): the time opens again now, not when the hold lapses.
     Not while a payment is in flight: a wallet or a bank check may still pay it. */
  const busy = React.useRef(false);
  React.useEffect(() => {
    busy.current = stage === "paying" || stage === "confirming";
  }, [stage]);
  React.useEffect(() => {
    const giveBack = () => {
      if (!held.current || busy.current) return;
      held.current = false;
      kept.current = null;
      navigator.sendBeacon?.("/api/deposit/release", JSON.stringify({ hold: holdId() }));
    };
    addEventListener("pagehide", giveBack);
    return () => {
      removeEventListener("pagehide", giveBack);
      giveBack();
    };
  }, []);
  React.useEffect(() => {
    now.current = { make, back, words, paid, no };
  });

  /* Stripe's separate card fields (they carry a one-color brand icon,
     which the Payment Element does not), and Apple Pay or Google Pay
     over them where the browser has one (Express Checkout). */
  React.useEffect(() => {
    let gone = false;
    let late: ReturnType<typeof setTimeout> | undefined;
    // a wallet that answers after its place closed stays out: opening it again would push the card fields down mid-typing
    let gaveUp = false;
    const made: Element[] = [];
    /* One per wallet. Stripe takes a button's color only when it is made (`update` ignores `buttonTheme`), so light and dark
       build it again in its place: never one the browser lacks, nor while its sheet is open or a payment is on its way. */
    type Wallet = "applePay" | "googlePay";
    const walls: { k: Wallet; el: Element; dark: boolean; lacks?: boolean }[] = [];
    let build: ((k: Wallet) => (typeof walls)[number]) | undefined;
    let sheet = false;
    let confirming = false;
    loadStripe()
      .then((s) => {
        if (gone || !box.current || !number.current || !expiry.current || !cvc.current || !apple.current || !google.current) return;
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
        setWallets({});
        setWaited(false);
        const fill = (k: keyof typeof filled) => (ev: { complete?: boolean }) =>
          !gone && setFilled((f) => (f[k] === !!ev.complete ? f : { ...f, [k]: !!ev.complete }));
        card.on("change", fill("number"));
        exp.on("change", fill("expiry"));
        code.on("change", fill("cvc"));
        card.mount(number.current);
        exp.mount(expiry.current);
        code.mount(cvc.current);
        // One element per wallet, each with its own outline: a browser can have both.
        build = (k) => {
          const theme = walletTheme(box.current!);
          const express = s.elements({
            mode: "payment",
            amount: usd * 100,
            currency: "usd",
            allowedPaymentMethodTypes: ["card"],
            // the corners of the place it mounts in (`.f-wal>div`), so the button and its line agree
            appearance: { variables: { borderRadius: getComputedStyle(apple.current!).borderTopLeftRadius } },
          });
          const wall = express.create("expressCheckout", {
            paymentMethods: {
              applePay: "never",
              googlePay: "never",
              link: "never",
              paypal: "never",
              amazonPay: "never",
              klarna: "never",
              [k]: "always",
            },
            buttonHeight: 48,
            buttonType: { applePay: "plain", googlePay: "plain" },
            buttonTheme: theme,
          });
          const wallet: (typeof walls)[number] = { k, el: wall, dark: theme.applePay === "black" };
          const has = (on: boolean) => {
            // one replaced since has nothing to say
            if (gone || wallet.el !== walls.find((w) => w.k === k)?.el) return;
            wallet.lacks = !on;
            if (!gaveUp || !on) setWallets((w) => ({ ...w, [k]: on }));
          };
          wall.on("ready", (e) => has(!!e.availablePaymentMethods));
          wall.on("loaderror", () => has(false));
          // Stripe opens the sheet only once a click it told of is resolved, within a second
          wall.on("click", (e) => {
            e.resolve?.({});
            sheet = true;
          });
          // it can also come after `confirm`, whose payment then still holds the button
          wall.on("cancel", () => {
            sheet = false;
            retheme();
          });
          wall.on("confirm", async () => {
            setError("");
            confirming = true;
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
            } finally {
              sheet = confirming = false;
              retheme();
            }
          });
          wall.mount((k === "applePay" ? apple : google).current!);
          return wallet;
        };
        walls.push(build("applePay"), build("googlePay"));
        late = setTimeout(() => {
          gaveUp = true;
          if (!gone) setWaited(true);
        }, 8000);
        made.push(card, exp, code);
        els.current = { stripe: s, card };
      })
      .catch(() => !gone && setStage("broken"));
    /* Stripe destroys an element itself when it fails to load (the
       wallet with no Apple or Google Pay, a key the account rejects);
       destroying it again throws and would take the page down. */
    const drop = (f: Element) => {
      try {
        f.destroy();
      } catch {}
    };
    // Light and dark, as the rest of the card.
    const retheme = () => {
      // an end screen ("taken", "refunded") has no fields and no wallets
      if (gone || !box.current || !apple.current || !google.current) return;
      made.forEach((f) => f.update({ style: fieldStyle(box.current!) }));
      const dark = walletTheme(box.current).applePay === "black";
      if (sheet || confirming || !build) return;
      walls.forEach((w, i) => {
        if (w.lacks || w.dark === dark) return;
        drop(w.el);
        walls[i] = build!(w.k);
      });
    };
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", retheme);
    const mo = new MutationObserver(() => requestAnimationFrame(() => !gone && retheme()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    return () => {
      gone = true;
      clearTimeout(late);
      mq.removeEventListener("change", retheme);
      mo.disconnect();
      [...made, ...walls.map((w) => w.el)].forEach(drop);
      els.current = null;
    };
  }, [tries, body.name, body.email, usd]);

  const pay = async () => {
    const e = els.current;
    if (stage === "paying") return;
    if (sim) {
      setStage("paying");
      setError("");
      await new Promise((go) => setTimeout(go, 900));
      if (sim === "no") {
        setError("Your card was declined.");
        return setStage("declined");
      }
      if (sim === "ok") return onBooked({ id: "sim" });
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
  const applyGift = async () => {
    const code = giftCode.replace(/\s+/g, "").toUpperCase();
    if (!code || checking) return;
    setChecking(true);
    setGiftSays("");
    const r = await getJson<{ valid: boolean; cents?: number; reason?: string; kind?: "deposit" | "full"; label?: string }>(
      `/api/gift/${encodeURIComponent(code)}`,
    );
    setChecking(false);
    if (!r.ok) return setGiftSays(r.status === 0 ? GIFT_OFFLINE : (r.error ?? GIFT_OFFLINE));
    if (!r.data.valid) return setGiftSays(GIFT_REASON[r.data.reason ?? "none"] ?? GIFT_REASON.none);
    // A deposit gift is for the session's deposit, whatever it was when it was bought; not for a pair's (the route says the same).
    const whole = r.data.kind === "deposit" && !pairOf(body.slug, body.extras);
    if (!whole && (r.data.cents ?? 0) < giftDeposit(body.slug, body.extras) * 100) return setGiftSays(GIFT_SHORT);
    setGift({ code, kind: r.data.kind === "full" ? "full" : "deposit", label: r.data.label ?? "Session" });
  };
  /* The gift path: no card and no intent. The server books the time and spends the code in one step, and answers booked. */
  const bookWithGift = async () => {
    if (!gift || stage === "paying") return;
    setStage("paying");
    setError("");
    const r = await postJson<{ status: string; booking?: { uid: string } }>("/api/deposit", { ...body, hold: holdId(), gift: gift.code });
    if (r.ok) return onBooked({ gift: gift.kind, id: r.data.booking?.uid });
    if (r.code === "taken" || r.code === "held") return setStage(r.code);
    back(r.error ?? PAY_FAILED);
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

  /** The balance under a gift code: the extras alone for a full one, all but the session's own deposit for a deposit one. */
  const left = (kind: "deposit" | "full", v: string) =>
    kind === "full" ? `$${wall?.extras ?? 0}` : wall?.total != null ? `$${wall.total - giftDeposit(body.slug, body.extras)}` : v;
  const bill = (
    <div className="bill lbl">
      {rows.map(([k, v]) => (
        <div key={k} className={k === "Deposit today" || k === "Paid in full" || k === "Total" ? "now" : undefined}>
          <span>{k}</span>
          <span>{k === LEFT_ROW && gift ? left(gift.kind, v) : v}</span>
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
    head: wall?.head ?? "Hold the date",
    sub: wall ? wall.sub : price ? `$${usd}, paid in full.` : `$${usd} holds your date. The balance is due after the shoot.`,
    body: (
      <div ref={box} className="f-stack" role="region" aria-label="Deposit" aria-busy={stage === "loading"}>
        {head}
        {bill}
        {giftsShown ? (
          <div className="f-stack gift-code">
            {gift ? (
              <>
                <p role="status" aria-live="polite">
                  Gift code {gift.code}: {gift.label},{" "}
                  {gift.kind === "full"
                    ? wall?.extras
                      ? `full session, your extras are $${wall.extras} after the shoot`
                      : "full session, nothing to pay"
                    : "deposit covered"}
                  .
                </p>
                <button type="button" className="gift-ask lbl" onClick={() => setGift(null)}>
                  Pay with a card instead
                </button>
              </>
            ) : (
              <>
                {giftOpen ? (
                  <div className="fld">
                    <label className="lbl mute" htmlFor="gift-code">
                      Gift code
                    </label>
                    <input
                      id="gift-code"
                      value={giftCode}
                      onChange={(e) => setGiftCode(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void applyGift())}
                      placeholder="JG-XXXX-XXXX"
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                    />
                    <button type="button" className="btn" onClick={() => void applyGift()} disabled={checking || !giftCode.trim()}>
                      {checking ? "Checking" : "Apply"}
                    </button>
                  </div>
                ) : (
                  <button type="button" className="gift-ask lbl" onClick={() => setGiftOpen(true)}>
                    Have a gift code?
                  </button>
                )}
                <p className={giftSays ? "err" : "sr-only"} role="status" aria-live="polite">
                  {giftSays}
                </p>
              </>
            )}
          </div>
        ) : null}
        {/* Kept mounted under a gift code (Stripe's fields are mounted once); hidden, since no card is used. */}
        <div className="f-stack" style={gift ? { display: "none" } : undefined}>
          {after ? <p className="f-after">{after}</p> : null}
          <div className="f-wal" style={noWallet("applePay") && noWallet("googlePay") ? { display: "none" } : undefined}>
            {(["applePay", "googlePay"] as const).map((k) => (
              <div
                key={k}
                ref={k === "applePay" ? apple : google}
                data-on={wallets[k] || undefined}
                className={cn(noWallet(k) && "hidden")}
              />
            ))}
          </div>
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
        </div>
        <p className="lbl mute">
          {price ? MINI_POLICY : DEPOSIT_POLICY} Card payment through Stripe. By paying you agree to the{" "}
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
        {wall ? null : (
          <button type="button" className="btn" onClick={onBack}>
            Back
          </button>
        )}
        {gift ? (
          <button type="button" className={wall ? "dp-go" : "btn fill"} onClick={() => void bookWithGift()} disabled={stage === "paying"}>
            <span>{stage === "paying" ? "Booking" : "Book with gift code"}</span>
          </button>
        ) : (
          <button type="button" className={wall ? "dp-go" : "btn fill"} onClick={pay} disabled={!canPay}>
            {wall ? (
              <>
                <span>{payLabel?.replace(` · $${usd}`, "") ?? "Pay deposit"}</span> <span>${usd}</span>
              </>
            ) : (
              (payLabel ?? (price ? `Pay $${usd}` : `Pay $${usd} deposit`))
            )}
          </button>
        )}
      </>
    ),
  });
}
