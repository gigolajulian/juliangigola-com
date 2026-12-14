/**
 * Three-line case notes on the top commercial projects: Brief, Where and
 * Delivered, one line each. Facts come from the project's credits, frames
 * and alt text only. A project with no entry here shows no block, so a note
 * is added by adding a line (Julian approves each in the PR).
 */
export type CaseNote = { brief: string; where: string; delivered: string };

export const CASE_NOTES: Record<string, CaseNote> = {
  diesel: {
    brief: "A Diesel: For Successful Living shoot, directed by Lynette, with five models and a full crew.",
    where: "A paint-splattered warehouse, with a tan couch for a set.",
    delivered: "Seven frames.",
  },
  "wired-magazine": {
    brief: "Frames for WIRED of people in WIRED tees and totes, with Mark Tsui on lighting.",
    where: "Sunlit sidewalks, glass buildings, and a rooftop desk above the skyline.",
    delivered: "Seventeen frames.",
  },
  "oakley-x-nike": {
    brief: "Portraits and product frames for Oakley x Nike, with one model and two assistants.",
    where: "In the studio, on teal and cyan backdrops.",
    delivered: "Six frames.",
  },
  sago: {
    brief: "Clothing frames for SAGO: the leather jacket, the knit polo, and the graphic tees.",
    where: "Tall grass in warm backlight, a pale seamless, and a white room with a teal painting.",
    delivered: "Eleven frames.",
  },
  jubo: {
    brief: "Clothing frames for Jubo, with Ryan Ohaya modeling and styling.",
    where: "A chain-link footbridge, with trees behind.",
    delivered: "Four frames.",
  },
};
