import { describe, expect, it, vi } from "vitest";
import { DEPOSIT_POLICY } from "@/lib/booking/rules";
import { halfOf, RATES } from "@/lib/rates";
import { SESSIONS } from "@/lib/booking/catalog";
import { RATES_CHARS } from "@/lib/leads/own";
import { DRAFT_COST, DRAFT_TOKENS, draftPrompt, FACTS, markRush } from "@/lib/leads/reply/draft";
import { enforceRules, unmark } from "@/lib/leads/reply/rules";
import { personKey, writeLead } from "@/lib/leads/lead-store";
import type { Lead } from "@/lib/leads/leads";
import { photoPriceFor } from "@/lib/leads/reply/photo-price";
import type { Category } from "@/lib/leads/reply/sort";
import { writeProof } from "@/lib/proofs/proof-store";
import type { Proof } from "@/lib/proofs/proof-model";
import { sealer } from "@/lib/seal";
import { DEPOSITS } from "@/tests/prices";
import { FakeKV, LEADS_KEY } from "../fakes";

/* What a reply draft knows about prices, and which figures it may say. Made-up people only. */

const mail = { from: "ana@example.com", name: "Ana Vale", subject: "Photos", text: "Hello" };
const system = (photo?: { price: number; theirs: boolean }) => draftPrompt(mail, "portrait", [], undefined, undefined, photo)[0].content;
const line = (name: string) => FACTS.split("\n").find((l) => l.startsWith(`${name}:`))!;

describe("the facts", () => {
  it("hold each extra under the sessions that offer it, the travel steps, the deposit terms and the model test, from the site's files", () => {
    const { extras: x, travel: t, modelTest: m } = RATES;
    expect(line("Portraits")).toContain(`Studio backdrop on location (needs a large room or rented studio), $${x.backdrop}; 30 more minutes, a third look, $${x.time}; Photos in 48 hours, $${x.rush}; Tethering (see your photos while we shoot), $${x.tether}.`);
    expect(line("Graduation")).toContain(`Second graduate, $${x.second}`);
    expect(line("Graduation")).not.toMatch(/Tethering|backdrop/);
    expect(line("Headshots")).toContain("Photos in 48 hours: not available for Headshots, the turnaround stays 3 business days.");
    expect(line("Headshots")).toContain(`Tethering (see your photos while we shoot), $${x.tether}`);
    // tethering costs the same as rush, so the check names the extra with its price
    expect(line("Headshots")).not.toContain(`Photos in 48 hours, $${x.rush}`);
    for (const m of m2()) expect(line("Model test")).toContain(m);
    expect(FACTS).toContain(`Up to ${t.nearMiles} miles, like Palo Alto or Fremont, $${t.near}; Up to ${t.farMiles} miles, like San Francisco or Oakland, $${t.far}; farther by quote. The miles are one way, and the fee is added once to the session. Weddings, teams and commissions`);
    expect(FACTS).toContain(DEPOSIT_POLICY);
    // Digitals and a model test in one visit: one discount on the pair, its own photo count, half down.
    const pair = SESSIONS["studio-digitals"].from! + RATES.modelTest.from - RATES.together.off;
    expect(line("Digitals + Model test in one visit")).toContain(`$${pair}, $${RATES.together.off} less than booked apart`);
    expect(line("Digitals + Model test in one visit")).toContain(`${RATES.together.modelTestPhotos} retouched photos`);
    expect(line("Digitals + Model test in one visit")).toContain(`half, $${halfOf(pair)}`);
    function m2() {
      return [`$${m.from}`, `$${DEPOSITS["model-test"]} deposit`, ...m.includes, m.turnaround];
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
    expect(chars).toBeLessThan(25_000);
    // DeepSeek V4.1 Flash: 27,273 neurons per M input tokens, 109,091 per M output.
    expect(DRAFT_COST).toBeGreaterThanOrEqual(((chars / 3) * 27_273 + DRAFT_TOKENS * 109_091) / 1e6);
  });
});

describe("a 48-hour promise", () => {
  const heads = "I need a headshot.";
  it.each([
    ["Headshots are $400. You can get the photos within 48 hours for $100.", heads],
    ["Yes, I can have them ready in 48 hours.", heads],
    ["Your digitals can be ready in 48 hours.", ""],
    ["No problem, your headshots can be ready in 48 hrs.", ""],
    ["If you can't wait, I can have them in two days.", heads],
    ["A portrait headshot is ready in 48 hours.", ""],
    ["It is ready in 48 hours.", "Hello"],
  ])("is marked once where it is not sold: %s", (text, mail) => {
    const out = markRush(enforceRules(text, `${FACTS}\nwithin 48 hours`), mail);
    expect(out.match(/\[\[/g)).toHaveLength(1);
    expect(unmark(out)).toBe(text);
    // A mark that is there already is not marked again: `unmark` takes off one, and Gmail would show the rest.
    expect(markRush(out, mail)).toBe(out);
  });
  it.each([
    ["Photos in 48 hours are not available for Headshots.", heads],
    ["I don't offer 48 hours for headshots.", heads],
    ["I can\u2019t do 48 hours for headshots.", heads],
    ["Headshots: 90% back up to 48 hours before the shoot.", heads],
    ["Please cancel at least 48 hours in advance.", heads],
    ["Portraits can be ready within 48 hours for $100.", "How fast are portraits?"],
  ])("is left alone where it is sold, refused, or the deposit terms: %s", (text, mail) => {
    expect(markRush(enforceRules(text, `${FACTS}\nwithin 48 hours`), mail)).toBe(text);
  });
});

describe("the extra photo price of who wrote", () => {
  const T = "2026-12-31T20:00:00Z";
  const at = "2026-11-14T20:00:00Z";
  const NEW = "How many photos come with a portrait session, and can I add to it?";
  const setup = async (o?: Partial<Lead>, galleries: Partial<Proof>[] = []) => {
    const kv = new FakeKV();
    const s = (await sealer(LEADS_KEY))!;
    if (o) await writeLead(kv as never, s, await s.id(mail.from), { email: mail.from, name: "Ana Vale", stage: "Inquiry", stageAt: T, firstAt: T, lastAt: T, unread: false, events: [], ...o }, null);
    for (const [i, g] of galleries.entries())
      await writeProof(kv as never, s, { token: String(i).repeat(32), name: "Nov portraits", email: mail.from, included: 20, price: 15, days: 14, createdAt: T, frames: [], selects: [], notes: {}, ...g } as Proof);
    return (text = NEW, category: Category = "portrait") => photoPriceFor(kv as never, s, { ...mail, text }, category);
  };
  const before: Partial<Lead> = { stage: "Delivered", stageAt: at, events: [{ at, kind: "booking", ref: "b", note: "Portraits" }] };

  it("is the new one for a stranger asking about a first session, and for someone who only asked so far", async () => {
    expect(await (await setup())()).toEqual({ price: 25, theirs: false });
    expect(await (await setup({}))()).toEqual({ price: 25, theirs: false });
  });
  it("is the old one for a client from before, and the new one for a client since", async () => {
    expect(await (await setup(before))()).toEqual({ price: 15, theirs: true });
    expect(await (await setup({ stage: "Confirmed", events: [{ at: T, kind: "booking", ref: "b", note: "Portraits", total: 600, photos: 15 }] }))()).toEqual({ price: 25, theirs: true });
  });
  it("is their own gallery's when he typed one, and none when two galleries differ", async () => {
    expect(await (await setup(before, [{ price: 20 }, { price: 40, email: "other@example.com" }]))()).toEqual({ price: 20, theirs: true });
    expect(await (await setup(before, [{ price: 15 }, { price: 25 }]))()).toBeUndefined();
  });
  it.each([
    ["portrait", "It's Ana from my work address. I'd like six more photos from our shoot. How much each?"],
    ["portrait", "I loved the gallery. What would a few extra edits cost?"],
    ["portrait", "Could I get another picture from last month?"],
    ["other", NEW],
    ["client", NEW],
  ] as const)("is left out for a sender the records do not know who may be a client: %s, %s", async (category, text) => {
    expect(await (await setup())(text, category)).toBeUndefined();
    expect(await (await setup({}))(text, category)).toBeUndefined();
  });
  it("is left out for someone on another's lead, and when a record cannot be read", async () => {
    const s = (await sealer(LEADS_KEY))!;
    const kv = new FakeKV();
    const id = await s.id("client@example.com");
    await writeLead(kv as never, s, id, { email: "client@example.com", name: "Cleo Hart", stage: "Delivered", stageAt: T, firstAt: T, lastAt: T, unread: false, events: [], people: [{ name: "Ana Vale", email: mail.from }] } as never, null);
    await kv.put(personKey(await s.id(mail.from)), id);
    expect(await photoPriceFor(kv as never, s, { ...mail, text: NEW }, "portrait")).toBeUndefined();
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await photoPriceFor({ get: async () => { throw new Error("down"); } } as never, s, { ...mail, text: NEW }, "portrait")).toBeUndefined();
  });
});
