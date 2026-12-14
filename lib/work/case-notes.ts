/**
 * Short case notes on the top commercial projects: Brief, Where and
 * Delivered, one line each. Wording is Julian's. A project with no entry here shows no block, so a note
 * is added by adding a line (Julian approves each in the PR).
 */
export type CaseNote = { brief: string; where?: string; delivered: string };

// Julian's wording, 2026-12-13. No "where" means the line is left out.
export const CASE_NOTES: Record<string, CaseNote> = {
  diesel: {
    brief: "A spec ad for Diesel: For Successful Living, directed by Lynette, with five models and a full crew.",
    where: "San Francisco.",
    delivered: "Seven frames.",
  },
  "wired-magazine": {
    brief: "Direction and photography for a WIRED merch release. They wanted it to feel late 90s, early 00s.",
    where: "San Francisco sidewalks and a rooftop above the skyline.",
    delivered: "Seventeen frames.",
  },
  "oakley-x-nike": {
    brief: "A spec shoot featuring Oakley Radar EV and the Nike Tech hoodie.",
    where: "In the studio.",
    delivered: "Six frames.",
  },
  sago: {
    brief: "A campaign for the clothing brand SAGO, led by the SAGO moto jacket.",
    delivered: "Eleven frames.",
  },
  jubo: {
    brief: "A campaign for Jubo, with Ryan Ohaya modeling and styling.",
    where: "San Jose.",
    delivered: "Four frames.",
  },
};
