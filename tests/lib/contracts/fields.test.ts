import { describe, expect, it } from "vitest";
import { CONTRACT_TEMPLATES, fillContract } from "@/lib/contracts/contract";
import { cleanFields, depositOver, fillText, fromRate, missing, moved, partsOf, sameWords, takeRate, UNSET, withFields, type Filled } from "@/lib/contracts/fields";
import { SITE_RATES, siteRateOf, usd, type DeskRate } from "@/lib/leads/rates";

/* What fills a contract, and what happens to a written one when a rate or a quote changes. Private figures are made up. */

const body = CONTRACT_TEMPLATES[0].body;
const heads = SITE_RATES.find((r) => r.id === "headshots")!;
const full: Filled = { body, client: "Ana Vale", today: "Monday, December 28, 2026", ...fromRate(heads), date: "Friday, January 8, 2027", location: "Oakland", due: "After the shoot", usage: "Personal use" };
const own = (o: Partial<DeskRate> = {}): DeskRate => ({ id: "h1", group: "Only you", name: "Half day", sub: "", price: 1111, says: {}, ...o });

describe("the text", () => {
  it("takes price, deposit, photos, length and delivery from the rate, and nothing is left to set", () => {
    const text = fillText(full);
    for (const s of [usd(heads.price!), usd(heads.deposit!), heads.photos!, heads.length!, `Within ${heads.back} of the session`, "Ana Vale", "Oakland"]) expect(text).toContain(s);
    expect(text).not.toMatch(UNSET);
    expect(text).not.toMatch(/\{\w+\}/);
    expect(missing(full)).toEqual([]);
  });
  it("says what is missing and holds the send with it, a zero deposit counted as set", () => {
    const f = { ...full, ...fromRate(own()), location: " " };
    expect(missing(f)).toEqual(["location", "length", "photos", "deposit", "delivery"]);
    expect(fillText(f)).toMatch(UNSET);
    expect(missing({ ...full, deposit: 0 })).toEqual([]);
  });
  it("leaves a field nobody knows alone, and never reads a value as another field", () => {
    expect(fillText({ ...full, body: "{client} {nope}", client: "{fee}" })).toBe("{fee} {nope}");
  });
  it("shows a template's fields by name", () => {
    expect(partsOf("Pay {fee} by {due}.")).toEqual([{ text: "Pay " }, { text: "price", from: "rate" }, { text: " by " }, { text: "final payment", from: "lead" }, { text: "." }]);
  });
  it("knows words edited by hand from words its values make", () => {
    expect(sameWords({ text: fillText(full), filled: full })).toBe(true);
    expect(sameWords({ text: `${fillText(full)} And one more line.`, filled: full })).toBe(false);
    expect(sameWords({ text: "Old" })).toBe(false);
  });
  it("turns the lines of a template he saved before into fields, and changes nothing else", () => {
    const old = body.replace("{photos}", "to be set").replace("{location}", "location to be set").replace("{delivery}", "to be set");
    expect(withFields(old)).toBe(body);
    expect(withFields(body)).toBe(body);
  });
  it("still reads a lead alone, with the rest to be set", () => {
    expect(fillContract("{client}, {fee}, {photos}", { name: "Ana", quote: 900 })).toBe("Ana, $900, to be set");
  });
});

describe("a change after it was written", () => {
  const base = { ...fromRate(own({ deposit: 300 })), date: "x" };
  it("names what the rate changed, and takes only that", () => {
    const { say, next } = moved(base, own({ price: 1212, deposit: 350 }));
    expect(say).toBe("price $1,111 to $1,212, deposit $300 to $350");
    expect(next).toMatchObject({ fee: 1212, deposit: 350, date: "x" });
    expect(moved(base, own({ deposit: 300 })).say).toBe("");
  });
  it("never offers to clear a value he typed because the rate has none", () => {
    expect(moved({ ...base, photos: "30 edited photos" }, own({ deposit: 300 })).say).toBe("");
  });
  it("keeps a booked client's terms, and says so when the quote on their lead changes", () => {
    const f = { ...base, terms: "booked" as const };
    expect(moved(f, own({ price: 1212, photos: "9 photos" }), 1111).say).toBe("");
    expect(moved(f, own({ price: 1212 }), 1400).say).toBe("price $1,111 to $1,400");
  });
  it("keeps the price he quoted, through a rate change and another rate", () => {
    const f = { ...base, fee: 900, terms: "quoted" as const };
    expect(moved(f, own({ price: 1212, deposit: 350 }), 900).say).toBe("");
    expect(takeRate(f, heads)).toMatchObject({ rate: "headshots", fee: 900, terms: "quoted", photos: heads.photos });
    expect(takeRate(base, heads)).toMatchObject({ fee: heads.price, terms: undefined });
  });
  it("names a quote given after it was written, whatever the rate says", () => {
    const { say, next } = moved(base, own({ deposit: 300 }), 900);
    expect(say).toBe("price $1,111 to $900");
    expect(next).toMatchObject({ fee: 900, terms: "quoted" });
    expect(moved(next, own({ price: 1212, deposit: 300 }), 900).say).toBe("");
  });
  it("gives a booked client their terms back when he picks another rate and returns", () => {
    const saved = { ...fromRate(heads), fee: 350, photos: "9 retouched photos", terms: "booked" as const };
    const away = takeRate({ ...saved, location: "Pier 7" }, own(), saved);
    expect(away).toMatchObject({ rate: "h1", fee: 1111, terms: undefined, photos: undefined });
    expect(takeRate(away, heads, saved)).toEqual({ ...saved, location: "Pier 7" });
  });
  it("does nothing when the rate is gone", () => {
    expect(moved(base, undefined).say).toBe("");
  });
});

it("finds the rate of a lead's kind by slug, event or page name, and none for the rest", () => {
  expect(["headshots", "Headshots ", "digitals", "Studio digitals"].map((k) => siteRateOf(k)?.id)).toEqual(["headshots", "headshots", "studio-digitals", "studio-digitals"]);
  expect([undefined, "", "brand", "photo"].map((k) => siteRateOf(k))).toEqual([undefined, undefined, undefined, undefined]);
});

it("sees a deposit over the price", () => {
  expect(depositOver({ fee: 150, deposit: 200 })).toBe(true);
  expect(depositOver({ fee: 200, deposit: 200 })).toBe(false);
  expect(depositOver({ deposit: 200 })).toBe(false);
});

it("takes only known values from a request", () => {
  expect(cleanFields({ fee: 500, date: " June 1\n2027 ", body: "x", client: "y", location: null })).toEqual({ fee: 500, date: "June 1 2027", location: undefined });
  for (const bad of [{ fee: 0 }, { fee: 1.5 }, { fee: "500" }, { deposit: -1 }, { date: 4 }]) expect(cleanFields(bad)).toHaveProperty("error");
});
