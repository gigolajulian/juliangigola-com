import Image from "next/image";
import Link from "next/link";
import { LENGTH, SESSIONS } from "@/lib/booking/catalog";
import { depositWith, DIGITALS_GETS, EDITORIAL_GETS, EXTRA_PRICE, extraMinutes, offersOf } from "@/lib/booking/extras";

/* "New to modeling?" on /model-digitals (Julian, 2026-12-29): digitals and Portraits in one visit, for less than the two
   booked apart. Portraits are an extra on digitals (`lib/booking/extras.ts`), so every figure is read from there. */

const PICS = [
  { src: "/work/yves/02.jpg", alt: "Studio digital, facing the camera in a black tee", name: "Studio digitals" },
  {
    src: "/work/threshold/08.jpg",
    alt: "Editorial portrait, looking down in a black suit and open white shirt",
    name: "Portraits",
  },
];

const D = SESSIONS["studio-digitals"];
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
  if (D.from == null || !offersOf("digitals").includes("editorial")) return null;
  const apart = D.from + (SESSIONS.portraits.from ?? 0);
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
          A price for beginner models: digitals and portraits in one visit. You get a plain set for agencies and a styled set for your
          book, and I direct your poses and expressions throughout.
        </p>
        <dl>
          <div>
            <dt>
              Studio digitals<span>{LENGTH["studio-digitals"]} minutes, {DIGITALS_GETS}</span>
            </dt>
            <dd>${D.from}</dd>
          </div>
          <div>
            <dt>
              Portraits<span>{LENGTH.portraits} minutes, {EDITORIAL_GETS}</span>
            </dt>
            <dd>${SESSIONS.portraits.from}</dd>
          </div>
          <div className="tot">
            <dt>One visit, {hours(LENGTH["studio-digitals"] + extraMinutes("digitals", "editorial"))}</dt>
            <dd>
              <span className="sr-only">
                ${apart} booked separately, ${D.from + EXTRA_PRICE.editorial} together
              </span>
              <span className="apart" aria-hidden="true">
                <del>${apart}</del> booked separately
              </span>
              <ins aria-hidden="true">${D.from + EXTRA_PRICE.editorial}</ins>
            </dd>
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
