import { describe, expect, it } from "vitest";
import { cleanOwn, forDrafts, RATES_CHARS, type Rate } from "@/lib/leads/own";
import { CONTRACT_TEMPLATES } from "@/lib/contracts/contract";
import { fineId, ownRate, SITE_RATES, strays, usd } from "@/lib/leads/rates";
import { SESSIONS } from "@/lib/booking/catalog";
import { depositFor } from "@/lib/leads/deposit-terms";
import { ADDED, TOGETHER, TRAVEL } from "@/tests/prices";

/* Every rate on one list (lib/leads/rates.ts). Private figures here are made up. */

const half: Rate = { id: "h1", at: "2026-12-28T10:00:00.000Z", name: "Half day", price: 1111, deposit: 200, length: "4 hours" };

describe("the public rates", () => {
  it("say the price and deposit the site charges, in every place that shows them", () => {
    const p = SITE_RATES.find((r) => r.id === "portraits")!;
    const [price, dep] = [usd(SESSIONS.portraits.from!), usd(depositFor("portraits"))];
    expect(p).toMatchObject({ price: SESSIONS.portraits.from, deposit: depositFor("portraits") });
    expect(p.says["Booking page"]).toContain(price);
    expect(p.says.Contracts).toBe(`Total ${price}, deposit ${dep}`);
  });
  it("lists each paid session once, and a quoted one with no price", () => {
    const paid = Object.values(SESSIONS).filter((s) => s.paid);
    expect(
      SITE_RATES.filter((r) => r.group === "Sessions" && r.price !== null)
        .map((r) => r.id)
        .sort(),
    ).toEqual(paid.map((s) => s.slug).sort());
    expect(SITE_RATES.find((r) => r.id === "weddings")).toMatchObject({ price: null });
    expect(new Set(SITE_RATES.map((r) => r.id)).size).toBe(SITE_RATES.length);
  });
  it("does not say the drafts quote the model test: they are not told of it", () => {
    expect(SITE_RATES.find((r) => r.id === "model-test")!.says["Reply drafts"]).toBeUndefined();
  });
});

describe("a private rate", () => {
  it("is never on a page or mail of the site, and off in the drafts until he turns it on", () => {
    const says = ownRate(half).says;
    for (const p of ["Booking page", "Confirmation email", "Client gallery"] as const) expect(says[p]).toBeUndefined();
    expect(says["Reply drafts"]).toBe("Off. Drafts are not given it");
    expect(ownRate({ ...half, reply: true }).says["Reply drafts"]).toBe("Half day, $1,111");
  });
  it("is checked before it is kept", () => {
    expect(cleanOwn("rate", { ...half, reply: "yes", evil: 1 })).toEqual(half);
    expect(cleanOwn("rate", { ...half, name: " " })).toEqual({ error: "Name it first." });
    expect(cleanOwn("rate", { ...half, price: 0 })).toEqual({ error: "Type a price above zero." });
    expect(cleanOwn("rate", { ...half, deposit: 2000 })).toEqual({ error: "The deposit is more than the price." });
  });
});

it("gives a draft whole rates only, and says which had no room", () => {
  const many = Array.from({ length: 40 }, (_, i): Rate => ({ ...half, id: `r${i}`, name: `Rate ${i} ${"x".repeat(40)}`, reply: true }));
  const got = forDrafts([{ ...half, id: "off" }, ...many]);
  expect(got.length).toBeGreaterThan(5);
  expect(got.length).toBeLessThan(40);
  expect(got.map((g) => g.id)).not.toContain("off");
  expect(got.map((g) => g.line).join("\n").length).toBeLessThanOrEqual(RATES_CHARS);
  for (const g of got) expect(g.line).toMatch(/: \$1,111, 4 hours\.$/);
  expect(ownRate({ ...half, reply: true }, false).says["Reply drafts"]).toMatch(/no room/);
});

describe("an old price in a sentence that names its session", () => {
  const all = [...SITE_RATES, ownRate(half)];
  const rate = (id: string) => SITE_RATES.find((r) => r.id === id)!;
  const said = (text: string) => strays([{ from: "A", text }], all).map((o) => o.said);
  const [p, h] = [rate("portraits"), rate("headshots")];

  it("knows what digitals cost with Portraits, and takes that for no other session", () => {
    const both = TOGETHER;
    expect(said(`Digitals with portraits are ${usd(both)}, with a ${usd(both / 2)} deposit.`)).toEqual([]);
    expect(said(`Portraits in the same visit add ${usd(ADDED)}.`)).toEqual([]);
    for (const n of [ADDED, both]) expect(said(`Portraits are ${usd(n)}.`)).toEqual([usd(n)]);
    expect(said(`Headshots are ${usd(both)}.`)).toEqual([usd(both)]);
  });

  it("is held to that session, not to any rate that happens to match", () => {
    expect(said(`Portraits are ${usd(h.price!)}.`)).toEqual([usd(h.price!)]);
    expect(said(`Headshots are ${usd(p.price!)}.`)).toEqual([usd(p.price!)]);
    expect(said(`Headshots come with ${parseInt(p.photos!, 10)} retouched photos.`)).toEqual([p.photos]);
    expect(said(`Half day is ${usd(p.price!)}.`)).toEqual([usd(p.price!)]);
  });
  it("is read however he typed it", () => {
    expect(said("Portraits are $ 777")).toEqual(["$777"]);
    expect(said("Portraits are 777 dollars")).toEqual(["$777"]);
    expect(said(`Portraits run ${usd(p.price!)}-777`)).toEqual(["$777"]);
    expect(said("A shoot is $7.7k")).toEqual(["$7,700"]);
    expect(said("Portraits come with 99 Retouched Images")).toEqual(["99 Retouched Images"]);
  });
  it("leaves alone what is right, and what is no promise", () => {
    expect(said(`Portraits are ${usd(p.price!)} with a ${usd(p.deposit!)} deposit and ${p.photos}.`)).toEqual([]);
    expect(said("Send me 3 photos you like.")).toEqual([]);
    expect(said(`Up to $${TRAVEL.near} to ${TRAVEL.nearMiles} miles out.`)).toEqual([]);
    expect(
      strays(
        CONTRACT_TEMPLATES.map((t) => ({ from: t.name, text: t.body })),
        all,
      ),
    ).toEqual([]);
  });
  it("keeps one name per finding, for the ones he says are fine", () => {
    expect(fineId({ from: "A", said: "$50" })).toBe(fineId({ from: "A", said: "$50" }));
    expect(fineId({ from: "A", said: "$50" })).not.toBe(fineId({ from: "B", said: "$50" }));
    expect(cleanOwn("setting", { id: fineId({ from: "A", said: "$50" }), value: 1 })).toMatchObject({ value: 1 });
  });
});

it("names a figure or count typed by hand that matches no rate, once each", () => {
  const all = [...SITE_RATES, ownRate(half)];
  const portraits = SITE_RATES.find((r) => r.id === "portraits")!;
  const words = [
    { from: "A", text: `Portraits are $${portraits.price} with ${portraits.photos}. Half day $1,111.` },
    { from: "B", text: "Now $777, yes $777, with 99 retouched photos." },
  ];
  expect(strays(words, all)).toEqual([
    { from: "B", said: "$777" },
    { from: "B", said: "99 retouched photos" },
  ]);
});
