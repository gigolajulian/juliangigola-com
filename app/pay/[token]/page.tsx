import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { readLead } from "@/lib/leads/lead-store";
import { askState, checkoutForm, checkoutKey, payUrl, readToken, type DepositAsk } from "@/lib/leads/deposit-ask";
import { todayPT } from "@/lib/booking/engine";
import { usd } from "@/lib/leads/invoice";
import { sealerFor } from "@/lib/seal";
import { stripe } from "@/lib/stripe";

/* A deposit he asked for (`lib/leads/deposit-ask.ts`), from the link in his mail. Open: straight on to Stripe Checkout.
   Paid, or back from Stripe with a paid session: the thank-you. Expired or taken back: one line to reply. The webhook,
   not this page, marks it paid. */

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Deposit", robots: { index: false, follow: false } };

const Shell = ({ children }: { children: React.ReactNode }) => (
  <section className="v3 mx-auto flex min-h-svh max-w-xl flex-col justify-center gap-5 px-4 py-24">{children}</section>
);
const Note = ({ children }: { children: React.ReactNode }) => (
  <Shell>
    <span className="lbl mute">Deposit</span>
    <p>{children}</p>
  </Shell>
);
const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between gap-4 border-t border-[var(--line)] py-3">
    <span className="mute">{k}</span>
    <b className="font-medium">{v}</b>
  </div>
);

function Thanks({ a, name }: { a: DepositAsk; name: string }) {
  return (
    <Shell>
      <span aria-hidden className="grid size-10 place-items-center rounded-full text-[var(--accent)] shadow-[inset_0_0_0_1.5px_var(--accent)]">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
      <h1 className="font-[family-name:var(--display)] text-[34px] leading-[1.08] font-medium tracking-[-0.02em] text-balance">
        {/* An Instagram or phone lead's name can be its handle or number: no name then. */}
        {/[@+\d]/.test(name) ? "Deposit paid. Thank you." : `Deposit paid. Thank you, ${name.split(" ")[0]}.`}
      </h1>
      <p className="mute">
        {usd(a.amount)}, {/^deposit\b/i.test(a.for) ? "d" + a.for.slice(1) : a.for}. Stripe is emailing your receipt.
      </p>
      <div>
        <Row k="Paid" v={usd(a.amount)} />
        {a.rest ? <Row k="Due after the shoot" v={usd(a.rest)} /> : null}
      </div>
      <p className="mute">I’ll be in touch about the details. Questions, just reply to my email.</p>
      <Link href="/portfolio" className="underline underline-offset-4">
        See the work
      </Link>
    </Shell>
  );
}

export default async function PayPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ paid?: string }> }) {
  const [{ token }, { paid }] = await Promise.all([params, searchParams]);
  const ids = readToken(token);
  if (!ids) notFound();
  const { env } = await getCloudflareContext({ async: true });
  const seal = await sealerFor(env);
  if (!seal || !env.INBOX) return <Note>Payments are down right now. Try again in a few minutes.</Note>;
  const lead = await readLead(env.INBOX, seal, ids.lead).catch(() => undefined);
  if (lead === undefined) return <Note>This page did not load. Try again in a minute, or reply to my email.</Note>;
  const a = lead?.asks?.find((x) => x.id === ids.ask);
  if (!lead || !a) notFound();
  if (a.paidAt) return <Thanks a={a} name={lead.name} />;

  const key = env.STRIPE_SECRET_KEY;
  // Back from Stripe before the webhook landed: the session itself says whether it paid.
  if (paid && key && /^cs_(test|live)_[A-Za-z0-9]+$/.test(paid)) {
    const s = (await stripe(key, `/checkout/sessions/${paid}`).catch(() => null)) as { payment_status?: string; metadata?: { ask?: string } } | null;
    if (s?.payment_status === "paid" && s.metadata?.ask === a.id) return <Thanks a={a} name={lead.name} />;
  }
  const state = askState(a, todayPT());
  if (state !== "Waiting") return <Note>This link has closed. Reply to my email and I’ll send a new one.</Note>;
  if (!key) return <Note>Payments are off. Reply to my email and I’ll sort it.</Note>;

  // The site's own address, so one link always makes the same session (the key) whatever host it was opened on; local runs stay local.
  const host = (await headers()).get("host") ?? "";
  const back = /^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? `http://${host}/pay/${token}` : payUrl(ids.lead, a.id);
  const url = await openCheckout(key, a, ids.lead, lead.email, back);
  if (!url) return <Note>Payments are down right now. Try again in a few minutes.</Note>;
  redirect(url);
}

/** One clock for the form and its key, so the expiry and the idempotency key come from the same half hour. */
async function openCheckout(key: string, a: DepositAsk, lead: string, email: string, back: string): Promise<string | undefined> {
  const now = Date.now();
  try {
    const s = (await stripe(key, "/checkout/sessions", checkoutForm(a, lead, email, back, now), checkoutKey(a, now))) as { url?: string };
    return s.url;
  } catch (e) {
    console.error("ask checkout", String(e));
  }
}
