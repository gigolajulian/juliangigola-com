/**
 * Short case notes on the top commercial projects: Brief, Where and
 * Delivered, one line each. Wording is Julian's. A project with no entry here shows no block, so a note
 * is added by adding a line (Julian approves each in the PR).
 */
export type CaseNote = { brief: string; where?: string; delivered?: string; frames?: string; published?: { text: string; href: string } };

// Julian's wording, 2026-12-13. No "where" means the line is left out.
export const CASE_NOTES: Record<string, CaseNote> = {
  diesel: {
    brief: "A spec ad for Diesel: For Successful Living, directed by Lynette Esparza, with five models and a full crew.",
    where: "San Francisco.",
    delivered: "Seven frames.",
  },
  "wired-magazine": {
    brief: "Direction and photography for a WIRED merch release. They wanted it to feel late 90s, early 00s.",
    where: "San Francisco sidewalks and a rooftop above the skyline.",
    frames: "Seventeen.",
    published: { text: "WIRED, July 13, 2024", href: "https://www.wired.com/story/wireds-merch-store-summer-2024-refresh/" },
  },
  "oakley-x-nike": {
    brief: "A spec shoot featuring Oakley Radar EV and the Nike Tech hoodie.",
    where: "In the studio.",
    delivered: "Six frames.",
  },
  sago: {
    brief: "A campaign for the Bay Area clothing brand SAGO Studio, led by their moto jacket.",
    delivered: "Eleven frames.",
  },
  jubo: {
    brief: "A campaign for Jubo, with Ryan Ohaya modeling and styling.",
    where: "San Jose.",
    delivered: "Four frames.",
  },
  // the openings of two case studies (lib/work/case-studies.ts)
  valgur: {
    brief:
      "The Common Bunch, a production company, approached me about Valgur, a sibling duo in need of a press kit. Swords and chainmail run through much of my editorial work, which is why they came to me. We planned a single editorial shoot to supply the whole kit, cover art included.",
    where: "Soundwave Studios, Oakland.",
    frames: "Thirteen.",
  },
  paranoia: {
    brief: "Khloe Farran, the art director, approached me with the concept: a set of photos that portrays paranoia.",
    where: "An art studio in San Francisco.",
    frames: "Eleven.",
  },
};
