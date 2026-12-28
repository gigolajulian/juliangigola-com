import { describe, expect, it } from "vitest";
import { cleanOwn, type Rate } from "@/lib/leads/own";
import { ownRate, SITE_RATES, strays } from "@/lib/leads/rates";
import { SESSIONS } from "@/lib/booking/catalog";
import { depositFor } from "@/lib/leads/deposit-terms";

/* Every rate on one list (lib/leads/rates.ts). Private figures here are made up. */

const half: Rate = { id: "h1", at: "2026-12-28T10:00:00.000Z", name: "Half day", price: 1111, deposit: 200, length: "4 hours" };

describe("the public rates", () => {
  it("say the price and deposit the site charges, in every place that shows them", () => {
    const p = SITE_RATES.find((r) => r.id === "portraits")!;
    const [price, dep] = [`$${SESSIONS.portraits.from}`, `$${depositFor("portraits")}`];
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
    expect(says["Reply drafts"]).toBe("Off. Drafts never mention it");
    expect(ownRate({ ...half, reply: true }).says["Reply drafts"]).toBe("Half day, $1,111");
  });
  it("is checked before it is kept", () => {
    expect(cleanOwn("rate", { ...half, reply: "yes", evil: 1 })).toEqual(half);
    expect(cleanOwn("rate", { ...half, name: " " })).toEqual({ error: "Name it first." });
    expect(cleanOwn("rate", { ...half, price: 0 })).toEqual({ error: "Type a price above zero." });
    expect(cleanOwn("rate", { ...half, deposit: 2000 })).toEqual({ error: "The deposit is more than the price." });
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
