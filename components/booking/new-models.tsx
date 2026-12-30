import Image from "next/image";
import Link from "next/link";
import { LENGTH, SESSIONS } from "@/lib/booking/catalog";
import { depositWith, EXTRA_PRICE, extraMinutes } from "@/lib/booking/extras";
import { RATES } from "@/lib/rates";

/* "New to modeling?" on /model-digitals (Julian, 2026-12-29): digitals and editorial portraits in one visit. The portraits are
   the model test as an extra (`lib/booking/extras.ts`), so every figure is read from there. */

const PICS = [
  { src: "/work/yves/02.jpg", alt: "Studio digital, facing the camera in a black tee", name: "Studio digitals" },
  {
    src: "/work/threshold/08.jpg",
    alt: "Editorial portrait, looking down in a black suit and open white shirt",
    name: "Editorial portraits",
  },
];

const D = SESSIONS["studio-digitals"];
/** "One hour, one styled look, 5 retouched photos". */
const GETS = RATES.modelTest.includes.map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x)).join(", ");
/** "1 hour 45 minutes". */
const hours = (min: number) =>
  [
    [Math.floor(min / 60), "hour"],
    [min % 60, "minute"],
  ]
    .filter(([n]) => n)
    .map(([n, w]) => `${n} ${w}${n === 1 ? "" : "s"}`)
    .join(" ");

export function NewModels() {
  // A quote has no sum to show.
  if (D.from == null) return null;
  const both = depositWith("digitals", "editorial");
  return (
    <section className="sv-new" aria-labelledby="new-h">
      <div className="sv-new-pics">
        {PICS.map((p) => (
          <figure key={p.src}>
            <div className="ph">
              <Image src={p.src} alt={p.alt} fill sizes="(max-width: 900px) 50vw, 29vw" />
            </div>
            <figcaption className="lbl mute">{p.name}</figcaption>
          </figure>
        ))}
      </div>
      <div className="sv-new-copy">
        <h2 id="new-h">New to modeling?</h2>
        <p className="sv-lead">
          Add editorial portraits to your digitals. You get a plain set for agencies and a styled set for your book, and I direct your poses
          and expressions throughout.
        </p>
        <dl>
          <div>
            <dt>
              Studio digitals<span>{LENGTH["studio-digitals"]} minutes, front and profile, unretouched</span>
            </dt>
            <dd>${D.from}</dd>
          </div>
          <div>
            <dt>
              Editorial portraits<span>{GETS}</span>
            </dt>
            <dd>${EXTRA_PRICE.editorial}</dd>
          </div>
          <div className="tot">
            <dt>One visit, {hours(LENGTH["studio-digitals"] + extraMinutes("digitals", "editorial"))}</dt>
            <dd>${D.from + EXTRA_PRICE.editorial}</dd>
          </div>
        </dl>
        <div className="ctas">
          <Link className="btn fill" href="/book/studio-digitals?add=editorial">
            Book both
          </Link>
        </div>
        <p className="lbl mute sv-new-dep">A ${both} deposit holds the date</p>
      </div>
    </section>
  );
}
