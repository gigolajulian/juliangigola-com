import { describe, expect, it, vi } from "vitest";
import { DEPOSIT_POLICY } from "@/lib/booking/rules";
import { RATES } from "@/lib/rates";
import { RATES_CHARS } from "@/lib/leads/own";
import { DRAFT_COST, DRAFT_TOKENS, draftPrompt, FACTS, markRush } from "@/lib/leads/reply/draft";
import { enforceRules } from "@/lib/leads/reply/rules";
import { personKey, writeLead } from "@/lib/leads/lead-store";
import type { Lead } from "@/lib/leads/leads";
import { photoPriceFor } from "@/lib/proofs/terms";
import { sealer } from "@/lib/seal";
import { FakeKV, LEADS_KEY } from "../fakes";

/* What a reply draft knows about prices, and which figures it may say. Made-up people only. */

const mail = { from: "ana@example.com", name: "Ana Vale", subject: "Photos", text: "Hello" };
const system = (photo?: { price: number; theirs: boolean }) => draftPrompt(mail, "portrait", [], undefined, undefined, photo)[0].content;
const line = (name: string) => FACTS.split("\n").find((l) => l.startsWith(`${name}:`))!;

describe("the facts", () => {
  it("hold each extra under the sessions that offer it, the travel steps, the deposit terms and the model test, from the site's files", () => {
    const { extras: x, travel: t, modelTest: m, deposits: d } = RATES;
    expect(line("Portraits")).toContain(`30 more minutes, a third look, $${x.time}; Photos in 48 hours, $${x.rush}.`);
    expect(line("Graduation")).toContain(`Second graduate, $${x.second}`);
    expect(line("Headshots")).toContain("Photos in 48 hours: not available for Headshots, 3 business days is the fastest.");
    expect(line("Headshots")).not.toContain(`$${x.rush}`);
    for (const m of m2()) expect(line("Model test")).toContain(m);
    expect(FACTS).toContain(`Up to ${t.nearMiles} miles, like Palo Alto or Fremont, $${t.near}; Up to ${t.farMiles} miles, like San Francisco or Oakland, $${t.far}; farther by quote. A flat fee`);
    expect(FACTS).toContain(DEPOSIT_POLICY);
    function m2() {
      return [`$${m.from}`, `$${d["model-test"]} deposit`, ...m.includes, m.turnaround];
    }
  });

  it("let every real figure through, and mark a wrong one, a count of photos or minutes with a $ too", () => {
    for (const n of [...Object.values(RATES.extras), RATES.travel.near, RATES.travel.far, RATES.modelTest.from]) expect(enforceRules(`It is $${n}.`, FACTS)).toBe(`It is $${n}.`);
    for (const n of [12, 15, 25, 30, 48, 60, 90, 350, 775]) expect(enforceRules(`It is $${n}.`, FACTS)).toBe(`It is [[$${n}]].`);
    // What they wrote themselves is known, typed as a price.
    expect(enforceRules("You said $50.", "Could you do $50?")).toBe("You said $50.");
  });

  it("give an extra photo's price for the person writing, or none", () => {
    expect(system({ price: 15, theirs: true })).toContain("for this person: $15 each");
    expect(system({ price: 15, theirs: true })).not.toMatch(/\$25\b/);
    expect(system({ price: 25, theirs: false })).toContain("on a new booking: $25 each");
    expect(system()).toMatch(/not known here.*give no figure/);
    expect(system()).not.toMatch(/\$(15|25)\b/);
  });

  it("do not let his past mail repeat an old price that is an extra's or a deposit's today", () => {
    const user = draftPrompt(mail, "portrait", [{ source: "hello", incoming: "How much?", reply: `A session is $${RATES.extras.time}, travel is $${RATES.travel.near}.` }])[1].content;
    expect(user).toContain("A session is a quoted price, travel is a quoted price.");
  });

  it("fit the cost a draft is charged, at its longest", () => {
    const long = "x".repeat(9000);
    const ex = Array.from({ length: 4 }, () => ({ source: "hello", incoming: long, reply: long }));
    const all = draftPrompt({ from: long, name: long, subject: long, text: long }, "collab", ex, long, long, { price: 25, theirs: false });
    const chars = all.reduce((n, m) => n + m.content.length, 0);
    expect(all[0].content).toContain("x".repeat(RATES_CHARS));
    expect(chars).toBeLessThan(18_000);
    expect(DRAFT_COST).toBeGreaterThanOrEqual(((chars / 3) * 26_668 + DRAFT_TOKENS * 204_805) / 1e6);
  });
});

it("marks a 48-hour promise for a session that has none, never a refusal or the deposit terms", () => {
  expect(markRush("Headshots are $400. You can get the photos within 48 hours for $100.")).toBe("Headshots are $400. You can get the photos [[within 48 hours]] for $100.");
  expect(markRush("Your headshot is ready in 48 hours.")).toBe("Your headshot is ready [[in 48 hours]].");
  for (const s of [
    "Photos in 48 hours are not available for Headshots.",
    "I don't offer 48 hours for headshots.",
    "Headshots: 90% back up to 48 hours before the shoot.",
    "Portraits can be ready in 48 hours for $100.",
  ])
    expect(markRush(s)).toBe(s);
});

describe("the extra photo price of who wrote", () => {
  const T = "2026-12-31T20:00:00Z";
  const setup = async (o?: Partial<Lead>) => {
    const kv = new FakeKV();
    const s = (await sealer(LEADS_KEY))!;
    if (o) await writeLead(kv as never, s, await s.id(mail.from), { email: mail.from, name: "Ana Vale", stage: "Inquiry", stageAt: T, firstAt: T, lastAt: T, unread: false, events: [], ...o }, null);
    return (email = mail.from, client = false) => photoPriceFor(kv as never, s, email, client);
  };
  it("is the new one for a stranger, and for someone who only asked so far", async () => {
    expect(await (await setup())()).toEqual({ price: 25, theirs: false });
    expect(await (await setup({}))()).toEqual({ price: 25, theirs: false });
  });
  it("is the old one for a client from before, and the new one for a client since", async () => {
    const at = "2026-11-14T20:00:00Z";
    expect(await (await setup({ stage: "Delivered", stageAt: at, events: [{ at, kind: "booking", ref: "b", note: "Portraits" }] }))()).toEqual({ price: 15, theirs: true });
    expect(await (await setup({ stage: "Confirmed", events: [{ at: T, kind: "booking", ref: "b", note: "Portraits", total: 600, photos: 15 }] }))()).toEqual({ price: 25, theirs: true });
  });
  it("is left out for a client the records do not show, for someone on another's lead, and when the records cannot be read", async () => {
    expect(await (await setup())(mail.from, true)).toBeUndefined();
    expect(await (await setup({}))(mail.from, true)).toBeUndefined();
    const s = (await sealer(LEADS_KEY))!;
    const kv = new FakeKV();
    const id = await s.id("client@example.com");
    await writeLead(kv as never, s, id, { email: "client@example.com", name: "Cleo Hart", stage: "Delivered", stageAt: T, firstAt: T, lastAt: T, unread: false, events: [], people: [{ name: "Ana Vale", email: mail.from }] } as never, null);
    await kv.put(personKey(await s.id(mail.from)), id);
    expect(await photoPriceFor(kv as never, s, mail.from, false)).toBeUndefined();
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await photoPriceFor({ get: async () => { throw new Error("down"); } } as never, s, mail.from, false)).toBeUndefined();
  });
});
