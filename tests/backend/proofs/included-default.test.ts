import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH as lrPatch, POST as lrPost } from "@/app/api/proof/route";
import { PATCH as deskPatch, POST as deskPost } from "@/app/api/proof/gallery/route";
import { readLead, writeLead } from "@/lib/leads/lead-store";
import { LIGHTROOM_PRICES } from "@/lib/proofs/proof-model";
import { readProof, writeProof } from "@/lib/proofs/proof-store";
import { sealer } from "@/lib/seal";
import { FakeKV, LEADS_KEY, TEST_ACCESS } from "../fakes";

/* What a new gallery includes and charges: what the booking promised (Portraits 15, Headshots 3, Model test 5, Graduation 25,
   any other 10), $25 a photo past it. A client who
   booked before 2026-12-28 keeps 20 and $15 (Julian, 2026-12-28). Both are money, so they have to match what they were told. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

type Handler = (r: Request) => Promise<Response | undefined>;
let kv: FakeKV;
const seal = async () => (await sealer(LEADS_KEY))!;
const send = async (h: Handler, body: Record<string, unknown>) => {
  const res = (await h(
    new Request("https://juliangigola.com/api/proof", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "cf-access-jwt-assertion": TEST_ACCESS },
    }),
  ))!;
  expect(res.ok).toBe(true);
  return res.json();
};
const stored = async (token: string) => (await readProof(kv as never, await seal(), token))!;
const included = async (token: string) => (await stored(token)).included;
const price = async (token: string) => (await stored(token)).price;
const NOW = "2027-01-10T00:00:00Z";
const BEFORE = "2026-12-01T00:00:00Z";
/** A booking on the site: with a total since 2026-12-28, without one before. */
const booking = (total?: number, ref = "b1") => ({ at: total ? NOW : BEFORE, kind: "booking", ref, ...(total ? { total } : {}) });
/** A client who booked on the site under the new terms, unless `events` says otherwise. */
const lead = async (email: string, kind?: string, events: object[] = [booking(600)], more: object = {}) => {
  const s = await seal();
  const at = NOW;
  const l = { email, name: "Maya", kind, stage: "Confirmed", stageAt: at, firstAt: at, lastAt: at, events, ...more };
  await writeLead(kv as never, s, await s.id(email), l as never);
};
/** Lightroom's create: its form sends 10 whether or not Julian touched it. */
const fromLightroom = async (email: string, n = 10): Promise<string> =>
  (await send(lrPost, { action: "create", name: "Shoot", email, included: n, price: 15, days: 14 })).token;

beforeEach(async () => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS, LEADS_KEY, PROOFS: { put: vi.fn(), get: vi.fn(async () => null), delete: vi.fn() } };
  await lead("maya@x.com", "portraits");
});

describe("frames a new gallery includes", () => {
  it("is 15 for a Portraits client, from Lightroom and from the desk", async () => {
    expect(await included(await fromLightroom("maya@x.com"))).toBe(15);
    expect(await included((await send(deskPost, { name: "Shoot", email: "maya@x.com" })).token)).toBe(15);
  });

  it("reads the session however a lead spells it", async () => {
    for (const kind of ["Portraits", "portrait", "portrait session", "Portrait shoot"]) {
      await lead("other@x.com", kind);
      expect(await included(await fromLightroom("other@x.com")), kind).toBe(15);
    }
  });

  it("stays 10 for any other session, an address with no lead, and no address", async () => {
    for (const kind of ["headshots", "graduation portraits", "wedding portraits", "weddings", "digitals", undefined]) {
      await lead("other@x.com", kind);
      expect(await included(await fromLightroom("other@x.com")), String(kind)).toBe(10);
    }
    expect(await included(await fromLightroom("new@x.com"))).toBe(10);
    expect(await included(await fromLightroom(""))).toBe(10);
  });

  it("keeps a number Julian typed", async () => {
    expect(await included(await fromLightroom("maya@x.com", 15))).toBe(15);
    expect(await included((await send(deskPost, { name: "Shoot", email: "maya@x.com", included: 10 })).token)).toBe(10);
  });

  it("survives the next publish from Lightroom, and the desk can still lower it", async () => {
    const token = await fromLightroom("maya@x.com");
    await send(lrPatch, { token, email: "maya@x.com", included: 10, price: 15, days: 14 });
    expect(await included(token)).toBe(15);
    await send(deskPatch, { token, included: 25 });
    await send(lrPatch, { token, email: "maya@x.com", included: 10 });
    expect(await included(token)).toBe(25);
    await send(lrPatch, { token, included: 12 });
    expect(await included(token)).toBe(12);
    await send(deskPatch, { token, included: 10 });
    expect(await included(token)).toBe(10);
  });

  it("follows the client's address when it is added after the gallery is made", async () => {
    const token = await fromLightroom("");
    await send(lrPatch, { token, email: "maya@x.com", included: 10 });
    expect(await included(token)).toBe(15);
  });

  it("never changes a gallery that is already with its client", async () => {
    const token = await fromLightroom("");
    const s = await seal();
    await writeProof(kv as never, s, { ...(await stored(token)), sentAt: "2026-12-02T00:00:00Z" });
    await send(lrPatch, { token, email: "maya@x.com", included: 10 });
    expect(await included(token)).toBe(10);
    // Made before this rule, address and all: a republish leaves its 10.
    const old = await fromLightroom("maya@x.com");
    await send(deskPatch, { token: old, included: 10 });
    await send(lrPatch, { token: old, email: "maya@x.com", included: 10 });
    expect(await included(old)).toBe(10);
  });
});

describe("a gallery includes what its booking promised", () => {
  /** A booking as `recordBooking` files it now: its total and the photos it promised. */
  const said = (photos: number | undefined, ref = "b1") => ({ ...booking(400, ref), ...(photos ? { photos } : {}) });
  const both = async (kind: string | undefined, ...events: object[]) => {
    await lead("c@x.com", kind, events);
    const lr = await included(await fromLightroom("c@x.com"));
    expect(await included((await send(deskPost, { name: "Shoot", email: "c@x.com" })).token)).toBe(lr);
    return lr;
  };

  it("Headshots 3, Model test 5, Graduation 25, Portraits 15, Studio digitals 10", async () => {
    expect(await both("headshots", said(3))).toBe(3);
    expect(await both("model-test", said(5))).toBe(5);
    expect(await both("Model test", said(5))).toBe(5);
    expect(await both("graduation", said(25))).toBe(25);
    expect(await both("portraits", said(15))).toBe(15);
    expect(await both("digitals", said(undefined))).toBe(10);
  });

  it("takes the most when two bookings or another kind of shoot are on the lead", async () => {
    expect(await both("headshots", said(25), said(3, "b2"))).toBe(25);
    expect(await both("headshots", said(3), said(undefined, "b2"))).toBe(10);
    expect(await both("campaign", said(3))).toBe(10);
    expect(await both("portraits", said(3))).toBe(15);
  });

  it("without the promise on the booking, never goes under 10, and Graduation still has 25", async () => {
    expect(await both("headshots", said(undefined))).toBe(10);
    expect(await both("graduation", said(undefined))).toBe(25);
  });

  it("an earlier client who books again gets the higher of the two, still at $15", async () => {
    const again = async (kind: string, ...events: object[]) => {
      const n = await both(kind, booking(), ...events);
      expect(await price(await fromLightroom("c@x.com"))).toBe(15);
      return n;
    };
    // earlier Headshots, or an old mini, then Graduation
    expect(await again("graduation", said(25, "b2"))).toBe(25);
    // the lead's kind was set back by hand: the new booking still counts
    expect(await again("headshots", said(25, "b2"))).toBe(25);
    expect(await again("campaign", said(15, "b2"))).toBe(15);
    // earlier Portraits, then Headshots, with the lead still on Portraits
    expect(await again("portraits", said(3, "b2"))).toBe(20);
    // cancelled again: back to the earlier 10
    expect(await again("graduation", said(25, "b2"), { at: NOW, kind: "cancel", ref: "cancel:b2" })).toBe(10);
  });

  it("without the promise stored, reads the session the booking names, whatever the lead's kind", async () => {
    const named = (note: string, ref = "b1") => ({ ...booking(400, ref), note });
    expect(await both("campaign", named("Graduation | second graduate, $100"))).toBe(25);
    expect(await both("campaign", named("Graduation photos"))).toBe(25);
    expect(await both("campaign", named("Portraits"))).toBe(15);
    expect(await both("campaign", named("Headshots"))).toBe(10);
    // an earlier booking's name promises nothing
    expect(await both("campaign", { ...booking(), note: "Graduation" })).toBe(10);
  });

  it("leaves an earlier client, and one with no booking, at 10", async () => {
    expect(await both("headshots", booking())).toBe(10);
    expect(await both("headshots", booking(), said(3, "b2"))).toBe(10);
    expect(await both("graduation", booking())).toBe(10);
    expect(await both("headshots")).toBe(10);
  });

  it("the 3 survives Lightroom's publish and the desk's save, and a typed number wins", async () => {
    await lead("c@x.com", "headshots", [said(3)]);
    const token = await fromLightroom("c@x.com");
    await send(lrPatch, { token, email: "c@x.com", included: 10, price: 15, days: 14 });
    expect(await included(token)).toBe(3);
    await send(deskPatch, { token, included: 3, price: 25, days: 14 });
    expect(await included(token)).toBe(3);
    await send(lrPatch, { token, included: 6 });
    expect(await included(token)).toBe(6);
    await send(deskPatch, { token, included: 10 });
    expect(await included(token)).toBe(10);
    expect(await included((await send(deskPost, { name: "Shoot", email: "c@x.com", included: 10 })).token)).toBe(10);
  });

  it("follows an address put right later, both ways, unless he typed the number or the proofs are out", async () => {
    await lead("c@x.com", "headshots", [said(3)]);
    const moved = async (from: string, to: string, then: (token: string) => Promise<unknown> = async () => {}) => {
      const token = await fromLightroom(from);
      await then(token);
      await send(deskPatch, { token, email: to, included: (await stored(token)).included, price: 25, days: 14 });
      return included(token);
    };
    expect(await moved("c@x.com", "maya@x.com")).toBe(15);
    expect(await moved("maya@x.com", "c@x.com")).toBe(3);
    expect(await moved("maya@x.com", "c@x.com", (token) => send(deskPatch, { token, included: 8 }))).toBe(8);
    const sent = async (token: string) => writeProof(kv as never, await seal(), { ...(await stored(token)), sentAt: NOW });
    expect(await moved("maya@x.com", "c@x.com", sent)).toBe(15);
  });

  it("never takes a gallery from before under its 10", async () => {
    await lead("c@x.com", "headshots", [said(3)]);
    const token = await fromLightroom("");
    await writeProof(kv as never, await seal(), { ...(await stored(token)), stockIncluded: undefined, stockPrice: undefined });
    await send(lrPatch, { token, email: "c@x.com", included: 10, price: 15, days: 14 });
    expect(await included(token)).toBe(10);
  });
});

describe("a client who booked before the new terms", () => {
  const both = async (email: string) => {
    const lr = await fromLightroom(email);
    const desk = (await send(deskPost, { name: "Shoot", email })).token;
    expect([await included(lr), await price(lr)]).toEqual([await included(desk), await price(desk)]);
    return [await included(desk), await price(desk)];
  };

  it("keeps 20 photos and $15, and a new one gets 15 and $25", async () => {
    await lead("old@x.com", "portraits", [booking()]);
    expect(await both("old@x.com")).toEqual([20, 15]);
    expect(await both("maya@x.com")).toEqual([15, 25]);
    await lead("extras@x.com", "portraits", [booking(850)]);
    expect(await both("extras@x.com")).toEqual([15, 25]);
  });

  it("keeps $15 for any session, and $25 is for everyone else", async () => {
    await lead("old@x.com", "headshots", [booking()]);
    expect(await both("old@x.com")).toEqual([10, 15]);
    await lead("brand@x.com", "campaign", []);
    expect(await both("brand@x.com")).toEqual([10, 25]);
    expect(await both("nobody@x.com")).toEqual([10, 25]);
    expect(await both("")).toEqual([10, 25]);
  });

  it("with both kinds of booking keeps the kinder terms, and a cancelled one does not count", async () => {
    await lead("two@x.com", "portraits", [booking(), booking(600, "b2")]);
    expect(await both("two@x.com")).toEqual([20, 15]);
    await lead("off@x.com", "portraits", [booking(), { at: BEFORE, kind: "cancel", ref: "cancel:b1" }, booking(600, "b2")]);
    expect(await both("off@x.com")).toEqual([15, 25]);
  });

  it("booked by hand goes by the date of the first payment or yes, and Portraits then has 20 either way", async () => {
    const pay = (at: string) => ({ at, kind: "payment", ref: "p1", amount: 250 });
    await lead("hand@x.com", "portraits", [pay(BEFORE)]);
    expect(await both("hand@x.com")).toEqual([20, 15]);
    await lead("yes@x.com", "headshots", [], { stageAt: BEFORE });
    expect(await both("yes@x.com")).toEqual([10, 15]);
    await lead("later@x.com", "portraits", [pay(NOW)]);
    expect(await both("later@x.com")).toEqual([20, 25]);
  });

  it("is still known once the booking has left the lead's last 50 events", async () => {
    await lead("busy@x.com", "portraits", [booking()]);
    const s = await seal();
    const id = await s.id("busy@x.com");
    const was = (await readLead(kv as never, s, id))!;
    const mails = Array.from({ length: 50 }, (_, i) => ({ at: NOW, kind: "wrote", ref: `m${i}` }));
    // as `recordLead` writes: the lead before each write, so its new events reach the full log
    await writeLead(kv as never, s, id, was, null);
    await writeLead(kv as never, s, id, { ...was, events: mails } as never, was);
    expect((await readLead(kv as never, s, id))!.events.some((e) => e.kind === "booking")).toBe(false);
    expect(await both("busy@x.com")).toEqual([20, 15]);
  });

  it("is what a lead that cannot be opened is taken for: $15, never more", async () => {
    await kv.put(`lead:${await (await seal()).id("broken@x.com")}`, "not sealed");
    expect(await both("broken@x.com")).toEqual([10, 15]);
  });
});

describe("the price of an extra photo", () => {
  it("typed by Julian always wins, on the desk and in Lightroom", async () => {
    await lead("old@x.com", "portraits", [booking()]);
    for (const email of ["maya@x.com", "old@x.com"]) {
      expect(await price((await send(deskPost, { name: "Shoot", email, price: 15 })).token)).toBe(15);
      expect(await price((await send(deskPost, { name: "Shoot", email, price: 40 })).token)).toBe(40);
      expect(await price((await send(lrPost, { action: "create", name: "Shoot", email, included: 10, price: 30 })).token)).toBe(30);
    }
  });

  it("is not moved by the $15 Lightroom sends again on every publish", async () => {
    const token = await fromLightroom("maya@x.com");
    await send(lrPatch, { token, email: "maya@x.com", included: 10, price: 15, days: 14 });
    expect(await price(token)).toBe(25);
    await send(deskPatch, { token, price: 40 });
    await send(lrPatch, { token, email: "maya@x.com", included: 10, price: 15, days: 14 });
    expect(await price(token)).toBe(40);
    await send(lrPatch, { token, price: 30 });
    expect(await price(token)).toBe(30);
  });

  it("follows the client whichever untouched price Lightroom sends: $25 now, $15 from galleries saved before", async () => {
    await lead("old@x.com", "headshots", [booking()]);
    for (const sent of [25, 15]) {
      const publish = (token: string, email: string) => send(lrPatch, { token, email, included: 10, price: sent, days: 14 });
      const create = async (email: string): Promise<string> =>
        (await send(lrPost, { action: "create", name: "Shoot", email, included: 10, price: sent, days: 14 })).token;
      for (const [email, theirs] of [
        ["old@x.com", 15],
        ["maya@x.com", 25],
      ] as const) {
        const token = await create(email);
        expect(await price(token), `${email} created at ${sent}`).toBe(theirs);
        await publish(token, email);
        expect(await price(token), `${email} published again at ${sent}`).toBe(theirs);
        const late = await create("");
        await publish(late, email);
        expect(await price(late), `${email} added later at ${sent}`).toBe(theirs);
        // set on the desk, either way round: no publish moves it
        for (const typed of [15, 25, 40]) {
          await send(deskPatch, { token, price: typed });
          await publish(token, email);
          expect(await price(token), `${typed} from the desk, published at ${sent}`).toBe(typed);
        }
        await send(lrPatch, { token, email, included: 10, price: 30, days: 14 });
        expect(await price(token)).toBe(30);
      }
    }
  });

  it("knows the price the plugin's form starts at", () => {
    const lua = readFileSync("lightroom/juliangigola.lrplugin/GallerySettings.lua", "utf8");
    expect(LIGHTROOM_PRICES).toContain(Number(lua.match(/^M\.DEFAULTS = .*\bprice = (\d+)/m)?.[1]));
  });

  it("follows an address added later, unless he typed it or the proofs are out", async () => {
    await lead("old@x.com", "headshots", [booking()]);
    const late = async (then: (token: string) => Promise<unknown>) => {
      const token = await fromLightroom("");
      await then(token);
      await send(lrPatch, { token, email: "old@x.com", included: 10, price: 15, days: 14 });
      return price(token);
    };
    expect(await late(async () => {})).toBe(15);
    // the desk's settings box sends every number, moved or not
    expect(await late((token) => send(deskPatch, { token, included: 10, price: 25, days: 14 }))).toBe(15);
    expect(await late((token) => send(deskPatch, { token, price: 40 }))).toBe(40);
    const sent = async (token: string) => writeProof(kv as never, await seal(), { ...(await stored(token)), sentAt: NOW });
    expect(await late(sent)).toBe(25);
  });

  it("never changes on a gallery from before", async () => {
    await lead("old@x.com", "headshots", [booking()]);
    for (const was of [15, 25]) {
      const token = await fromLightroom("");
      const before = { ...(await stored(token)), stockPrice: undefined };
      await writeProof(kv as never, await seal(), { ...before, price: was });
      await send(lrPatch, { token, email: was === 15 ? "maya@x.com" : "old@x.com", included: 10, price: 15, days: 14 });
      expect(await price(token)).toBe(was);
    }
  });
});
