"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PageFoot } from "@/components/site/foot";
import { Failed, Field, FlowShell, Hidden, NEED_MSG, SendButton, checkYou, emailBlur, first, useEnquiry } from "@/components/enquiry/flow";
import { BRAND_BUDGETS } from "@/lib/leads/brand-inquiry";
import { DOORS } from "@/lib/photos";
import { RESPONSE_TIME } from "@/lib/site";

/* /brand-inquiry: the commission flow's single page for a brand or campaign brief. It posts through the same enquiry
   action as the contact form (`lib/leads/enquiry-action.ts`, with `form=brand`), so the honeypot, the bot check, the
   cooldown, the mail to Julian and the visitor's "got it" note are that pipeline's, not a copy of it. */

const EMPTY = { name: "", email: "", org: "", role: "", campaign: "", timeline: "", message: "" };

export function BrandInquiry() {
  const router = useRouter();
  const { state, pending, sent, st, send, ts } = useEnquiry();
  const [v, setV] = React.useState(EMPTY);
  const [budget, setBudget] = React.useState("");
  const [err, setErr] = React.useState<Record<string, string>>({});
  const f = (key: keyof typeof v) => ({ k: key, value: v[key], err: err[key], onChange: (x: string) => setV({ ...v, [key]: x }) });
  React.useEffect(() => {
    if (sent) scrollTo(0, 0);
  }, [sent]);

  const sum: [string, React.ReactNode][] = [["Project", "Brand campaign"]];
  if (v.org.trim()) sum.push(["Company", v.org.trim()]);
  if (v.timeline.trim()) sum.push(["Timeline", v.timeline.trim()]);
  if (budget) sum.push(["Budget", budget]);

  const submit = (form: HTMLFormElement) => {
    if (sent) return router.push("/portfolio");
    const bad = checkYou(v.name, v.email);
    if (!v.org.trim()) bad.org = "Add your company";
    if (!v.campaign.trim()) bad.campaign = NEED_MSG;
    if (!v.timeline.trim()) bad.timeline = "Add a timeline";
    setErr(bad);
    // The first field in page order, not the order the checks ran.
    const order = ["name", "email", "org", "campaign", "timeline"].find((k) => bad[k]);
    if (order) return form.querySelector<HTMLElement>(`#f-${order}`)?.focus();
    send(form);
  };

  return (
    <div className="v3 contents">
      <section className="v3page bi" id="p-flow">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit(e.currentTarget);
          }}
        >
          <Hidden type="campaign" />
          <input type="hidden" name="form" value="brand" />
          <input type="hidden" name="budget" value={budget} />
          <FlowShell
            h1
            steps={[]}
            at={sent ? 2 : 1}
            ok={sent ? "Sent" : undefined}
            head={sent ? "Sent." : "Brand campaign inquiry"}
            sub={
              sent
                ? `Thanks${v.name.trim() ? `, ${first(v.name)}` : ""}. I read every brief myself and will reply with an approach and a quote.${RESPONSE_TIME ? ` I reply ${RESPONSE_TIME}.` : ""}`
                : "Tell me what the campaign is and when it runs. I’ll reply with an approach and a quote."
            }
            body={
              sent ? (
                <div className="done-lines">
                  {[
                    `${v.org.trim()}, ${v.timeline.trim()}${budget ? `, ${budget}` : ""}.`,
                    `A note confirming this is on its way to ${v.email.trim()}.`,
                    "If it is urgent, say so in a reply and I will call.",
                  ].map((l) => (
                    <p key={l}>{l}</p>
                  ))}
                </div>
              ) : (
                <>
                  <Field label="Name" ac="name" req {...f("name")} />
                  <Field label="Email" type="email" ac="email" req {...f("email")} onBlur={emailBlur(v.email, setErr)} />
                  <Field label="Company" ac="organization" req {...f("org")} />
                  <Field label="Your role" ac="organization-title" {...f("role")} />
                  <Field label="What the campaign is" hint="Product, audience, where it runs" area req {...f("campaign")} />
                  <Field label="Timeline" hint="Shoot date or window" req {...f("timeline")} />
                  <div className="fld" role="group" aria-label="Budget">
                    <span className="lbl mute">Budget</span>
                    <div className="wrapopts lbl">
                      {BRAND_BUDGETS.map((o) => (
                        <button key={o} type="button" className="opt" aria-pressed={budget === o} onClick={() => setBudget(budget === o ? "" : o)}>
                          {o}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Field label="Anything else" area {...f("message")} />
                  <p className="lbl mute in-alt">
                    Rather talk first? <Link href="/book/consultation">Free 15 min call</Link> <span aria-hidden>·</span>{" "}
                    <a href="mailto:hello@juliangigola.com">hello@juliangigola.com</a>
                  </p>
                  <Failed state={state} />
                </>
              )
            }
            bar={
              <SendButton st={st} pending={pending} ts={ts}>
                {sent ? "See the work" : "Send inquiry"}
              </SendButton>
            }
            photo={{ d: DOORS.commissions.d, l: DOORS.commissions.d }}
            name="Brand campaigns"
            sum={sum}
          />
        </form>
      </section>
      <PageFoot bare />
    </div>
  );
}
