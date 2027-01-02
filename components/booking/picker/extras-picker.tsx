import type * as React from "react";
import { SESSIONS } from "@/lib/booking/catalog";
import { EDITORIAL_GETS, EXTRA_GIST, EXTRA_PRICE, extraName, minutesOfExtra, MODEL_TEST_GETS, type ExtraKey, type Extras } from "@/lib/booking/extras";
import { Icon } from "@/components/site/icon";

/** A session added to digitals: its own session, and what it brings. */
const PAIRED = {
  editorial: { own: SESSIONS.portraits.from, gets: EDITORIAL_GETS },
  modeltest: { own: SESSIONS["model-test"].from, gets: MODEL_TEST_GETS },
};
const more = (k: ExtraKey) => {
  const m = minutesOfExtra(k);
  return m === 60 ? "One more hour" : `${m} more minutes`;
};

/** What an extra costs, and what a line of it means. Portraits or a model test: their price on their own crossed out, beside the one with digitals. */
const note = (k: ExtraKey, turnaround?: string): React.ReactNode =>
  k === "editorial" || k === "modeltest" ? (
    <>
      <span className="sr-only">
        ${EXTRA_PRICE[k]} with digitals, ${PAIRED[k].own} on its own.{" "}
      </span>
      <span className="bx-price" aria-hidden="true">
        <del>${PAIRED[k].own}</del> <strong>${EXTRA_PRICE[k]} with digitals</strong>
      </span>
      {more(k)}, {PAIRED[k].gets}
    </>
  ) : k === "second" ? (
    `$${EXTRA_PRICE.second}, same place and time`
  ) : k === "rush" && turnaround ? (
    `$${EXTRA_PRICE.rush}, usually ${turnaround}`
  ) : (
    [`$${EXTRA_PRICE[k]}`, EXTRA_GIST[k]].filter(Boolean).join(", ")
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
