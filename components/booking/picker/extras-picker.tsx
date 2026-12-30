import type * as React from "react";
import { SESSIONS } from "@/lib/booking/catalog";
import { EDITORIAL_GETS, EXTRA_PRICE, extraName, type ExtraKey, type Extras } from "@/lib/booking/extras";
import { Icon } from "@/components/site/icon";

/** What an extra costs, and what a line of it means. Portraits: their price on their own crossed out, beside the one with digitals. */
const note = (k: ExtraKey, turnaround?: string): React.ReactNode =>
  k === "editorial" ? (
    <>
      <span className="sr-only">
        ${EXTRA_PRICE.editorial} with digitals, ${SESSIONS.portraits.from} on its own.{" "}
      </span>
      <span className="bx-price" aria-hidden="true">
        <del>${SESSIONS.portraits.from}</del> <strong>${EXTRA_PRICE.editorial} with digitals</strong>
      </span>
      One more hour, {EDITORIAL_GETS}
    </>
  ) : k === "second" ? (
    `$${EXTRA_PRICE.second}, same place and time`
  ) : k === "rush" && turnaround ? (
    `$${EXTRA_PRICE.rush}, usually ${turnaround}`
  ) : (
    `$${EXTRA_PRICE[k]}`
  );

/** The extras of the details step (`lib/booking/extras.ts`), each on or off. */
export function ExtrasPicker({
  slug,
  offers,
  picked,
  set,
  turnaround,
}: {
  slug: string;
  offers: ExtraKey[];
  picked: Extras;
  set: (k: ExtraKey, on: boolean) => void;
  turnaround?: string;
}) {
  return (
    <div role="group" aria-label="Extras" className="bx">
      <h3>Extras</h3>
      {offers.map((k) => {
        const on = !!picked[k];
        const name = extraName(slug, k);
        return (
          <div className="bx-row" key={k}>
            <p>
              <b>{name}</b>
              <span>{note(k, turnaround)}</span>
            </p>
            <button type="button" aria-label={name} aria-pressed={on} onClick={() => set(k, !on)}>
              <Icon name={on ? "check" : "plus"} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
