import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/site/icon";
import { PkDots } from "@/components/booking/pk-dots";
import { PageFoot } from "@/components/site/foot";
import { GiftCard } from "@/components/booking/gift-card";
import { LENGTH, SESSIONS, TAB_ORDER, priceLabel, type SessionSlug } from "@/lib/booking/catalog";
import { depositFor } from "@/lib/leads/deposit-terms";
import { pad } from "@/lib/utils";

/* /book's first step: the sessions that book online as package cards, cheapest
   first (Julian's mock, 2026-11-25). A card opens that session's calendar
   (/book/<slug>), whose rail counts this screen as step 01. Every word and
   figure is the catalog's. `data-step` on a link: the page moves right to left
   on that trip (page-transition.tsx, v3.css). */

/** Every session but the call: priced ones cheapest first, then the quoted ones in tab order (Julian's mock B, 2026-12-03). */
const CARDS = TAB_ORDER.filter((x) => x !== "consultation")
  .map((x) => SESSIONS[x])
  .sort((a, b) => (a.from ?? Infinity) - (b.from ?? Infinity));
/** A card's own photograph and crop (an object-position) where the calendar's is not the one (Julian's picks, mock B). */
const PHOTO: Partial<Record<SessionSlug, [string, string]>> = {
  portraits: ["/work/channel-orange/05.jpg", "50% 12%"],
  graduation: ["/work/graduation/03.jpg", "50% 25%"],
  "model-test": ["/work/sonder/05.jpg", "72% 50%"],
};
/** The paid flow's steps after this one (`stepsCopy`, components/booking/picker/steps.tsx). */
const STEPS = ["Session", "Time", "You", "Deposit", "Booked"];
const MORE: [string, string, string][] = [
  ["Rather talk first?", "Free 15 min call", "/book/consultation"],
  ["Commission or campaign?", "Inquire", "/contact/form"],
];

export function Packages() {
  return (
    <div className="v3 contents">
      <section className="v3page" id="p-pk">
        <div className="pk">
          {/* the same measuring box as the flow's step row (v3.css @container rail): under 600 wide only this step and the next are named */}
          <div className="rail-box">
            <ol className="rail lbl" aria-label="Steps">
              {STEPS.map((n, i) => (
                <li key={n} className={i ? undefined : "cur"} aria-current={i ? undefined : "step"}>
                  {pad(i + 1)} <span className="nm">{n}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="f-head">
            <h1>Book a session</h1>
          </div>
          <ul className="pk-row">
            {CARDS.map((s, k) => {
              const href = `/book/${s.slug}`;
              const [src, at] = PHOTO[s.slug] ?? [s.photo.d, s.photo.at?.d];
              return (
                <li className="pk-c" key={s.slug}>
                  {/* the button under it is the link a keyboard and a screen reader get */}
                  <Link className="pk-ph" href={href} data-step tabIndex={-1} aria-hidden="true">
                    <Image
                      src={src}
                      alt=""
                      fill
                      style={at ? { objectPosition: at } : undefined}
                      sizes="(max-width: 1023px) min(84vw, 340px), (min-width: 1700px) 16vw, 33vw"
                      loading={k < 2 ? "eager" : "lazy"}
                    />
                  </Link>
                  <h2>
                    {s.name} <span>{priceLabel(s)}</span>
                  </h2>
                  <ul className="pk-in">
                    {s.includes.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                  <dl className="pk-dl lbl">
                    <div>
                      <dt>Length</dt>
                      <dd>{LENGTH[s.slug] >= 480 ? "Full day" : `${LENGTH[s.slug]} min`}</dd>
                    </div>
                    <div>
                      <dt>Deposit</dt>
                      <dd>{s.paid ? `$${depositFor(s.cal?.split("/")[1] ?? "")}` : "Quote"}</dd>
                    </div>
                    {s.turnaround ? (
                      <div>
                        <dt>Delivery</dt>
                        <dd>{s.turnaround}</dd>
                      </div>
                    ) : null}
                  </dl>
                  <Link className="btn" href={href} data-step>
                    {s.paid ? "Book" : "Inquire about"} {s.name.toLowerCase()}
                  </Link>
                </li>
              );
            })}
          </ul>
          <PkDots count={CARDS.length} />
          <p className="pk-more lbl">
            {MORE.map(([q, a, href]) => (
              <Link key={href} href={href} prefetch={false} data-step={href.startsWith("/book/") ? "" : undefined}>
                <span>{q}</span>{" "}
                <b>
                  {a}
                  <Icon name="right" />
                </b>
              </Link>
            ))}
          </p>
          <GiftCard />
        </div>
      </section>
      <PageFoot bare />
    </div>
  );
}
