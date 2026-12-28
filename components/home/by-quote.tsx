"use client";

import * as React from "react";
import Link from "next/link";
import { QUOTE_OPTS } from "@/lib/home/data";
import { Icon } from "@/components/site/icon";
import { CardsCtx } from "./ctx";
import { useDs } from "@/lib/flags/ds";

/* "Have something in mind?": the ask with its two ways in (a note, a free call), and the four kinds of work I quote
   as rows. A row opens the inquiry card on that kind of work; Inquire opens it on the first, as the live block did at rest. */
export function ByQuote() {
  const cards = React.useContext(CardsCtx);
  // ds: Weddings is a quote call with its own page, off this list
  const opts = useDs() ? QUOTE_OPTS.filter((o) => o.key !== "weddings") : QUOTE_OPTS;
  return (
    <section className="mt-quote" data-mt="quote" aria-labelledby="mt-ask-h">
      <div className="mt-frame mt-ask">
        <div>
          <h2 className="mt-ask-h" id="mt-ask-h">
            Have something in mind?
          </h2>
          <p className="mt-ask-note">
            Send a note or book a free call. <b>I’ll reply with an approach and a quote.</b> Outside the Bay Area, travel is in the quote.
          </p>
          <div className="mt-ask-cta">
            <button type="button" className="btn fill" onClick={(e) => cards.inquire("quote", QUOTE_OPTS[0].key, e.currentTarget)}>
              Inquire
            </button>
            <Link className="btn" href={QUOTE_OPTS[0].call}>
              Book a free 15-minute call
            </Link>
          </div>
        </div>
        <div className="mt-ask-rows">
          {opts.map((o) => (
            <button
              key={o.key}
              type="button"
              className="mt-ask-row"
              aria-label={`Inquire about ${o.name.toLowerCase()}`}
              onClick={(e) => cards.inquire("quote", o.key, e.currentTarget)}
            >
              <b>{o.name}</b>
              <span className="lbl">{o.holds.join(" | ")}</span>
              <i className="mt-go" aria-hidden>
                <Icon name="right" />
              </i>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
