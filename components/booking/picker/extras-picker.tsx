import { EXTRA_PRICE, extraName, MAX_PHOTOS, type ExtraKey, type Extras } from "@/lib/booking/extras";
import { Icon } from "@/components/site/icon";

/** What an extra costs, and what a line of it means. */
const note = (k: ExtraKey, turnaround?: string) =>
  k === "photo"
    ? `$${EXTRA_PRICE.photo} each`
    : k === "second"
      ? `$${EXTRA_PRICE.second}, same place and time`
      : k === "rush" && turnaround
        ? `$${EXTRA_PRICE.rush}, usually ${turnaround}`
        : `$${EXTRA_PRICE[k]}`;

/** The extras of the details step (`lib/booking/extras.ts`): photos by the piece, the rest on or off. */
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
  set: (k: ExtraKey, n: number) => void;
  turnaround?: string;
}) {
  return (
    <div role="group" aria-label="Extras" className="bx">
      <h3>Extras</h3>
      {offers.map((k) => {
        const n = picked[k] ?? 0;
        const name = extraName(slug, k);
        return (
          <div className="bx-row" key={k}>
            <p>
              <b>{name}</b>
              <span>{note(k, turnaround)}</span>
            </p>
            {k === "photo" ? (
              <div className="bx-n">
                <button
                  type="button"
                  data-off={!n || undefined}
                  aria-label="One less photo"
                  aria-disabled={!n}
                  onClick={(e) => {
                    // hidden at none: the focus goes to plus, not to the page
                    if (n === 1) (e.currentTarget.parentElement!.lastElementChild as HTMLElement).focus();
                    if (n) set(k, n - 1);
                  }}
                >
                  <Icon name="minus" />
                </button>
                <output aria-label="Extra photos">{n}</output>
                <button
                  type="button"
                  aria-label="One more photo"
                  aria-disabled={n >= MAX_PHOTOS}
                  onClick={() => n < MAX_PHOTOS && set(k, n + 1)}
                >
                  <Icon name="plus" />
                </button>
              </div>
            ) : (
              <button type="button" aria-label={name} aria-pressed={!!n} onClick={() => set(k, n ? 0 : 1)}>
                <Icon name={n ? "check" : "plus"} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
