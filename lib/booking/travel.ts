import { EXTRA_PRICE } from "@/lib/booking/extras";
import { RATES } from "@/lib/rates";

/** What travel adds to a session outside the studio, one way from downtown San Jose (Julian, 2026-12-27).
    Weddings, teams and commissions keep travel in their quote. */
export const TRAVEL_MILES = RATES.travel.free;
export const TRAVEL_NEAR = RATES.travel.near;
export const TRAVEL_NEAR_MILES = RATES.travel.nearMiles;
export const TRAVEL_FAR = RATES.travel.far;
export const TRAVEL_FAR_MILES = RATES.travel.farMiles;
/** The `backdrop` extra (`lib/booking/extras.ts`) where a page quotes travel. */
export const SETUP_NOTE = `A studio backdrop on location adds $${EXTRA_PRICE.backdrop}.`;
export const TRAVEL_NOTE = "Travel from downtown San Jose:";
export const TRAVEL_ROWS: [string, string][] = [
  [`Up to ${TRAVEL_MILES} miles`, "Included"],
  [`Up to ${TRAVEL_NEAR_MILES} miles, like Palo Alto or Fremont`, `$${TRAVEL_NEAR}`],
  [`Up to ${TRAVEL_FAR_MILES} miles, like San Francisco or Oakland`, `$${TRAVEL_FAR}`],
];
