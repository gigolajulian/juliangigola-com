/** What travel adds to a session outside the studio, one way from downtown San Jose (Julian, 2026-12-27).
    Weddings, teams and commissions keep travel in their quote. */
export const TRAVEL_MILES = 12;
export const TRAVEL_NEAR = 75;
export const TRAVEL_FAR = 175;
export const TRAVEL_NOTE = "Travel from downtown San Jose:";
export const TRAVEL_ROWS: [string, string][] = [
  [`Up to ${TRAVEL_MILES} miles`, "Included"],
  ["Up to 30 miles, like Palo Alto or Fremont", `$${TRAVEL_NEAR}`],
  ["Up to 60 miles, like San Francisco or Oakland", `$${TRAVEL_FAR}`],
];
