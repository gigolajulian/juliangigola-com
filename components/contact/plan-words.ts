import { STUDIO, UNSURE, type Ask } from "@/lib/leads/shoot-brief";

/* The planner's sentence: "I'd like portraits in your San Jose studio, wearing all black. Two looks, in the next month."
   Each question's blank, its prompt, and how each answer reads inside the sentence. */
export const SAY: Record<Ask, { blank: string; prompt: string; as: Record<string, string> }> = {
  session: {
    blank: "a shoot",
    prompt: "What is it for?",
    as: {
      Portraits: "portraits",
      Headshots: "headshots",
      Graduation: "graduation photos",
      "Studio digitals": "studio digitals",
      Weddings: "wedding photos",
    },
  },
  place: {
    blank: "somewhere",
    prompt: "Where do you see it?",
    as: {
      [STUDIO]: "in your San\u00a0Jose studio",
      Outdoors: "outdoors",
      "In the city": "in the city",
      [UNSURE]: "wherever you suggest",
      "City hall": "at city hall",
      "A venue": "at a venue",
    },
  },
  wear: {
    blank: "something",
    prompt: "What would you wear?",
    as: {
      "Clean and simple": "something clean and simple",
      "All black": "all black",
      "Texture and fur": "texture and fur",
      Costume: "a costume",
      [UNSURE]: "whatever you suggest",
    },
  },
  looks: {
    blank: "A few looks",
    prompt: "How many outfits?",
    as: { One: "One look", Two: "Two looks", "Three or more": "Three or more looks", [UNSURE]: "As many looks as you suggest" },
  },
  when: {
    blank: "sometime",
    prompt: "When?",
    as: {
      "In the next month": "in the next month",
      "In two or three months": "in two or three months",
      "Later on": "later on",
      Flexible: "whenever works for you",
    },
  },
};

/** An answer inside the sentence, or its blank. */
export const words = (k: Ask, v?: string, session?: string) =>
  !v ? SAY[k].blank : k === "place" && v === UNSURE && session === "Weddings" ? "somewhere not picked yet" : SAY[k].as[v];

/** The sentence's parts in order: fixed words, and a question with the mark that follows it. */
export type Part = string | [Ask, string];
export const sentence = (session?: string): Part[] =>
  session === "Weddings"
    ? ["I’d like", ["session", ""], ["place", ","], ["when", "."]]
    : session === "Studio digitals"
      ? ["I’d like", ["session", ""], ["when", "."]]
      : ["I’d like", ["session", ""], ["place", ","], "wearing", ["wear", "."], ["looks", ","], ["when", "."]];
