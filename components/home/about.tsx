import Image from "next/image";
import Link from "next/link";
import { Fragment } from "react";
import { LogoBand } from "@/components/about/logo-band";
import { Marks } from "@/components/site/duo";
import { ABOUT_FACTS, ABOUT_SENTENCE } from "@/lib/home/data";

/* The statement, straight after the hero: my studio photo edge to edge with the sentence, the facts and the button
   over its dark left, then the clients as one drifting line of marks (About's band). Keeps the `#about` anchor the
   header and the /about redirect land on. */
export function HomeAbout() {
  return (
    <section id="about" className="mt-about" aria-label="About" data-mt="about">
      <div className="mt-st">
        {/* the same page as the button below, so the keyboard meets it once */}
        <Link className="mt-st-ph" href="/about" tabIndex={-1}>
          <Image
            src="/about/julian-studio.jpg"
            alt="Julian Gigola at the tether station on set"
            width={2048}
            height={1365}
            sizes="(min-width:1024px) and (min-height:600px) 100vw, 190vw"
          />
        </Link>
        <div className="mt-st-l">
          <h2 className="mt-st-t">
            {ABOUT_SENTENCE.map((l, i) => (
              <Fragment key={l}>
                {i ? " " : null}
                <span className="mt-st-ln">{l}</span>
              </Fragment>
            ))}
          </h2>
          <div className="mt-st-b">
            <dl className="mt-st-facts">
              {ABOUT_FACTS.map(([k, v]) => (
                <div key={k}>
                  <dt className="lbl mute">{k}</dt>
                  <dd className="lbl">{v}</dd>
                </div>
              ))}
            </dl>
            <Link className="btn mt-st-more" href="/about">
              More about me
            </Link>
          </div>
        </div>
      </div>
      <div className="mt-frame">
        <div className="mt-st-logos lbl">
          <span className="mute">
            Commissioned and
            <br />
            published by
          </span>
          <LogoBand>
            <Marks />
          </LogoBand>
        </div>
      </div>
    </section>
  );
}
