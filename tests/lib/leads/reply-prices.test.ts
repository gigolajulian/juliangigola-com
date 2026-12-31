import { describe, expect, it } from "vitest";
import { amounts } from "@/lib/leads/reply/prices";
import { enforceRules, hidePrices } from "@/lib/leads/reply/rules";

/* Prices in a mail, however they are typed (lib/leads/reply/prices.ts). Every number and sentence here is made up. */

const marked = (text: string, known = "") => [...enforceRules(text, known).matchAll(/\[\[(.*?)\]\]/g)].map((m) => m[1]);

/** A sentence, and what is a price in it. */
const CAUGHT: [string, string][] = [
  ["It is $1,511 for that", "$1,511"],
  ["It is $1 511 for that", "$1 511"],
  ["It is $1.5k for that", "$1.5k"],
  ["It is $1511-1711 for that", "$1511-1711"],
  ["It is USD 1511 for that", "USD 1511"],
  ["It is US$1511 for that", "US$1511"],
  ["It is 1511$ for that", "1511$"],
  ["It is €1511 for that", "€1511"],
  ["It is £911 for that", "£911"],
  ["It is 1511 dollars for that", "1511 dollars"],
  ["It is 2 grand for that", "2 grand"],
  ["It is two grand for that", "two grand"],
  ["It is fifteen hundred dollars for that", "fifteen hundred dollars"],
  ["My day rate is 1511", "1511"],
  ["My day rate is 2000", "2000"],
  ["My rate is 4k", "4k"],
  ["My rate for 4 hours is 1211", "1211"],
  ["My rate is fifteen hundred", "fifteen hundred"],
  ["I charge around 1511 for it", "1511"],
  ["I'd quote 1511 for it", "1511"],
  ["Budget: 1511", "1511"],
  ["I do it at 1511/day", "1511"],
  ["I do it at 1511 a day", "1511"],
  ["I do it at 1511 per hour", "1511"],
  ["I do it at 1511 flat", "1511"],
  ["I do it at 1211-1511 per day", "1211-1511"],
  ["Usage is 2.2k on top", "2.2k"],
  ["Usage is 3,311 on top", "3,311"],
];
const LEFT = [
  "The shoot is 12/14/2026 or 3/7",
  "My rate changes in 2027",
  "Pay by March 15",
  "Call 408-555-0142 about the fee",
  "Call 555-0142 about the fee",
  "Call (408) 555-0142 or 408.555.0142 about the rate",
  "I paid invoice 11262 and invoice #11263",
  "It is on quote 1226 and Q1226-5",
  "My rate covers a 35mm and a 24-70",
  "My rate covers 4K video and 8k footage",
  "The fee covers 40 photos and 12 retouched images",
  "The deposit holds it for 48 hours",
  "The rate is for 200 guests",
  "They have 10,000 followers and 12,500 monthly views",
  "I did a 5k run and a 10k race",
  "I have two hundred photos to sort",
  "We are at 1400 Market Street",
  "There were 300 of us",
  "The set has one grand piano",
];

describe("a price in a mail", () => {
  it.each(CAUGHT)("is taken out of past mail and marked in a draft: %s", (text, price) => {
    expect(hidePrices(text, "")).toBe(text.replace(price, "a quoted price"));
    expect(marked(text)).toEqual([price]);
  });
  it.each(LEFT)("is not seen in: %s", (text) => {
    expect(hidePrices(text, "")).toBe(text);
    // A date, a phone number and a street address are marked by their own rules, never as a price.
    expect(marked(text).filter((m) => !/\/|March|^\(?\d{3}\)?[\s.-]\d{3}[.-]\d{4}$|^\d+ [A-Z][a-z]+ Street$/.test(m))).toEqual([]);
  });
  it("that is unclear is marked in a draft, and left alone in past mail", () => {
    for (const [text, price] of [["The fee with the second look comes out near 1511", "1511"], ["I do it at 45 an hour", "45"]]) {
      expect(hidePrices(text, "")).toBe(text);
      expect(marked(text)).toEqual([price]);
    }
  });
  it("stays when the facts say it, however each is typed", () => {
    const known = "Portraits: $1,511. A day is 2k.";
    for (const text of ["It is $1511", "My rate is 1511", "It is 1,511 dollars", "It is $2,000", "It is two grand", "My rate is two thousand"]) {
      expect(hidePrices(text, known)).toBe(text);
      expect(marked(text, known)).toEqual([]);
    }
    expect(hidePrices("It is $1511 to $1911", known)).toBe("It is a quoted price");
  });
});

it("reads an amount in any form", () => {
  expect(["$1,511", "$1 511", "2.2k", "2 grand", "fifteen hundred", "two thousand five hundred", "$1511-1711"].map(amounts)).toEqual([[1511], [1511], [2200], [2000], [1500], [2500], [1511, 1711]]);
});
