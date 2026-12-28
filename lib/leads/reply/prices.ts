/* ── prices in a mail, however they are typed ─────────────────────
 * One reader for both sides of a reply draft (rules.ts): his past mail, where a price the draft may not quote is taken out, and
 * the draft itself, where one he has not said is marked for him to check.
 * - With a currency beside it ($, €, £, USD, dollars, bucks, grand) it is a price: sure.
 * - A bare number needs a money word: right after it ("1500/day", "1500 flat"), or before it with only small words between
 *   ("my day rate is 1500"): sure. A money word further off in the sentence is a maybe: marked in a draft, left alone in past mail.
 * - A bare "10,000" or "2.2k" with nothing to count after it is sure too.
 * Dates, times, years, phone numbers, invoice and quote numbers, lens lengths, counts and durations are no price.
 * shortcut: a bare number with no money word in its own sentence ("I can do 1500", "1500 works") is missed, as are "a couple grand"
 * and spelled numbers with no hundred, thousand or currency word; upgrade when one turns up in a draft.
 * ─────────────────────────────────────────────────────────────── */

const ONES = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const WORD = `(?:${[...TENS, ...ONES].join("|")}|a|hundred|thousand)`;
const SPELLED = `\\b${WORD}(?:(?:[\\s-]|\\sand\\s)${WORD})*`;
const NUM = "(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?(?:k\\b)?";
/** "1 500", only where a currency says it is one number. */
const WIDE = `(?:\\d{1,3}(?: \\d{3})+(?!\\d)|${NUM})`;
const SIGN = "(?:(?:us)?[$€£]|\\b(?:usd|eur|gbp)(?![a-z]))";
const CASH = new RegExp(
  [
    `${SIGN}\\s?${WIDE}(?:\\s?(?:-|to)\\s?${SIGN}?\\s?${WIDE})?`,
    `(?<![\\d.,])${NUM}(?:\\s?(?:-|to)\\s?${NUM})?\\s?(?:[$€£](?!\\s?\\d)|(?:dollars?|bucks|usd|euros?|eur|gbp|grand)\\b(?! piano))`,
    `${SPELLED}\\s(?:dollars|bucks|euros|grand)\\b(?! piano)`,
  ].join("|"),
  "gi",
);
const BARE = new RegExp(`(?<![\\w#$€£:/.,'-])(?:${NUM}(?:\\s?(?:-|to)\\s?${NUM})?(?![\\w:%$€£]|[-.,]\\d|/\\d)|${SPELLED}(?<=hundred|thousand)\\b)`, "gi");

/** What makes a number a price when it comes right after it. */
const PER = "(?:half[- ]?|full[- ]?)?(?:day|hour|hr|shoot|session|person|image|photo|look|night|week|month|project)\\b";
const AFTER = new RegExp(`^\\s?(?:(?:/|per\\s|an?\\s)\\s?${PER}|(?:flat|all[- ]in|each|total|deposit|fee|budget|retainer)\\b)`, "i");
/** What makes it a count, a length or a place: one word may sit between ("10,000 monthly views"). */
const COUNTED = new RegExp(
  "^[\\s-]?(?:(?!for |per |and |an? |with |flat |to )\\w+\\s)?(?:mm|cm|ft|feet|inch(?:es)?|px|mp|fps|[gmt]b|photos?|images?|pictures|pics|shots|frames|looks|outfits|people|guests|persons|models|followers|subscribers|views|likes|plays|streams|copies|fans|hours?|hrs?|minutes?|mins?|seconds|days?|weeks?|months?|years?|miles?|km|run|race|steps|am|pm|video|footage|camera|resolution|monitor|street|st|ave|avenue|blvd|road|rd|percent|words|sq|square)\\b",
  "i",
);
const MONEY = "(?:rates?|fees?|budget|quot(?:e|ed|es|ing)|charg(?:e|ed|es|ing)|costs?|pric(?:e|ed|es|ing)|deposit|balance|retainer|pay|paid|paying)";
const NEAR = new RegExp(`\\b${MONEY}\\b`, "i");
/** A money word and only small words up to the number. */
const BESIDE = new RegExp(
  `\\b${MONEY}\\b(?:[\\s:=,]+(?:is|was|are|were|of|at|for|from|to|be|would|will|the|an?|my|your|you|me|i|it|that|this|day|half|full|hour|hourly|daily|usually|normally|starts?|starting|around|about|roughly|just|only|up|under|over|comes|came|shoot|session|\\d hours?))*[\\s:=]+$`,
  "i",
);
/** The number of a paper or a place, or the day of a month. "I'd quote 1500" is a price, "quote 1226" is not. */
const NUMBERED =
  /(?:\b(?:invoice|order|booking|ref|reference|no\.?|number|room|suite|unit|apt|zip|po|iso|jan\w*|feb\w*|mar(?:ch)?|apr\w*|may|june?|july?|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)|(?<!\b(?:i|you|we|to|can|would|will|'d|'ll)\s)\bquote)[\s#:]*$/i;

/** Each amount in `text`, in units: "2.2k" is 2200, "fifteen hundred" 1500. */
export function amounts(text: string): number[] {
  const grand = /\bgrand\b/i.test(text) ? 1000 : 1;
  const typed = [...text.matchAll(/((?:\d{1,3}(?:[, ]\d{3})+(?!\d)|\d+)(?:\.\d+)?)(k\b)?/gi)].map((m) => Number(m[1].replace(/[, ]/g, "")) * (m[2] ? 1000 : grand));
  if (typed.length) return typed;
  let [sum, part] = [0, 0];
  for (const w of text.toLowerCase().split(/[\s-]+/)) {
    if (w === "hundred") part = (part || 1) * 100;
    else if (w === "thousand") [sum, part] = [sum + (part || 1) * 1000, 0];
    else if (ONES.includes(w)) part += ONES.indexOf(w) + 1;
    else if (TENS.includes(w)) part += (TENS.indexOf(w) + 2) * 10;
  }
  return sum + part ? [(sum + part) * grand] : [];
}

/** What a bare number is: a price, maybe one, or none. */
function bare(m: string, before: string, after: string): "sure" | "maybe" | null {
  const n = Math.min(...amounts(m));
  const most = Math.max(...amounts(m));
  const priced = AFTER.test(after);
  if (NUMBERED.test(before) || (COUNTED.test(after) && !priced)) return null;
  // A phone number's halves, and a year.
  if (/^\d{3}-\d{4}$/.test(m) && !priced) return null;
  if (/^\d{4}$/.test(m) && n >= 1990 && n < 2040 && n !== 2000 && !priced) return null;
  if (most < 20) return null;
  if (priced) return n >= 100 ? "sure" : "maybe";
  if (n >= 100 && BESIDE.test(before)) return "sure";
  // "4k" with no money word is a camera.
  if (/,\d{3}|k$/i.test(m) && !/^\dk$/i.test(m)) return "sure";
  // "24-70" is a lens.
  return NEAR.test(before) && !(n !== most && most < 100) ? "maybe" : null;
}

/** `text` with each price it finds passed through `swap`. `maybe`: the unclear ones too. */
export function eachPrice(text: string, swap: (price: string) => string, maybe = false): string {
  const cash = [...text.matchAll(CASH)].map((m) => [m.index, m.index + m[0].length] as const);
  const found = [...cash];
  for (const m of text.matchAll(BARE)) {
    const [from, to] = [m.index, m.index + m[0].length];
    if (cash.some(([a, b]) => from < b && to > a)) continue;
    const before = text.slice(Math.max(0, from - 60), from).split(/[.?!]\s|\n/).at(-1)!;
    const is = bare(m[0], before, text.slice(to, to + 40));
    if (is === "sure" || (is && maybe)) found.push([from, to]);
  }
  let out = text;
  for (const [a, b] of found.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + swap(out.slice(a, b)) + out.slice(b);
  return out;
}
