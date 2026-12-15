import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as gmail } from "@/app/api/leads/gmail/route";
import { POST as backfill } from "@/app/api/leads/reply/route";
import { GET as listRoute, POST as editRoute } from "@/app/api/leads/contacts/route";
import { forgetToken } from "@/lib/google";
import { CURSOR } from "@/lib/leads/sync/gmail-sync";
import { isRole, keywordRole, linksFrom, parseRole, ROLES } from "@/lib/leads/reply/contacts";
import { contactOf, listContacts, setContact, upsertContact } from "@/lib/leads/reply/contacts-store";
import { backfillContacts, CONTACTS_LEADS } from "@/lib/leads/reply/contacts-sync";
import { BACKFILL_RESERVE, ingestMail, noteContact, ROLE_COST, type FullMsg } from "@/lib/leads/reply/ingest";
import { addMail, forgetPerson, NEURON_CAP, personRows, spend } from "@/lib/leads/reply/store";
import { buryLead, linkPeople, writeLead } from "@/lib/leads/lead-store";
import { applyLeadEvent } from "@/lib/leads/leads";
import { sealer } from "@/lib/seal";
import { FakeKV, LEADS_KEY, TEST_ACCESS } from "../../backend/fakes";
import { d1 } from "../../backend/leads/mail-d1";

/* The Contacts tab's backend: the role words, the store's merge rules, the model's one call per person,
   the leads and past-mail passes, and the route. D1 is node:sqlite with the real migrations. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../../backend/fakes")).cloudflareMock(ctx));
// "human" is Julian's own sign-in; the real check is in tests/lib/admin/access.test.ts.
vi.mock("@/lib/admin/access", async (real) => {
  const m = await real<typeof import("@/lib/admin/access")>();
  const verifyAccess = async (token?: string) => (token === "human" ? m.ADMIN_EMAIL : null);
  return { ...m, verifyAccess, viaAccess: async (r: Request) => !!(await verifyAccess(m.accessToken(r))) };
});

const SECRET = "worker-key-for-tests";
const OAUTH = JSON.stringify({ client_id: "c", client_secret: "s", refresh_token: "r" });
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_");
const NOW = Date.UTC(2026, 11, 14, 12);
const DAY = 864e5;

/** A fake Workers AI: the sorter answers `category`, the role call answers `role`. Counts calls by what they asked. */
function fakeAi(role = "model\nOakland", category = "other") {
  const calls: { model: string; role: boolean }[] = [];
  return {
    calls,
    roleCalls: () => calls.filter((c) => c.role).length,
    run: async (model: string, input?: unknown) => {
      const system = (input as { messages?: { content: string }[] })?.messages?.[0]?.content ?? "";
      const isRole = system.startsWith("Someone emailed a photographer");
      calls.push({ model, role: isRole });
      return model.includes("bge") ? { data: [[1, 0, 0]] } : { response: isRole ? role : category };
    },
  };
}

const msg = (id: string, from: string, text: string, subject = "Hello", o: Partial<FullMsg> = {}): FullMsg => ({
  id,
  threadId: `t-${id}`,
  labelIds: ["INBOX"],
  internalDate: String(Date.UTC(2026, 11, 1)),
  payload: {
    mimeType: "multipart/alternative",
    headers: [{ name: "From", value: from }, { name: "Subject", value: subject }],
    parts: [{ mimeType: "text/plain", body: { data: b64(text) } }],
  },
  ...o,
});

let db: ReturnType<typeof d1>;
let kv: FakeKV;
const s = async () => (await sealer(LEADS_KEY))!;
const row = (person: string) => db.raw.prepare("SELECT * FROM contacts WHERE person = ?").get(person) as Record<string, unknown> | undefined;
const count = () => (db.raw.prepare("SELECT COUNT(*) AS n FROM contacts").get() as { n: number }).n;

beforeEach(() => {
  forgetToken();
  db = d1();
  kv = new FakeKV();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the role words", () => {
  it("reads the plain cases", () => {
    expect(keywordRole("Hi! I'm a MUA based in the East Bay, would love to collaborate")).toBe("mua");
    expect(keywordRole("I'm a film student and would love to help on set for your music video shoots")).toBe("assistant");
    expect(keywordRole("Our wedding is September 25 in Napa")).toBe("wedding");
    expect(keywordRole("Do you do team headshots?")).toBe("portrait");
    expect(keywordRole("I need a wardrobe stylist for the shoot")).toBe("stylist");
    expect(keywordRole("We are an agency planning a campaign")).toBe("brand");
  });

  it("returns null when the words say nothing, so a vendor pitch is left to the model", () => {
    expect(keywordRole("Boost your rankings with our plans, limited time")).toBeNull();
    expect(keywordRole("")).toBeNull();
  });

  it("takes a role word and a city from the model, and nothing outside the list", () => {
    expect(parseRole("model\nOakland")).toEqual({ role: "model", city: "Oakland" });
    expect(parseRole(" Stylist. \nCity: San Jose")).toEqual({ role: "stylist", city: "San Jose" });
    expect(parseRole("mua | unknown")).toEqual({ role: "mua", city: "" });
    expect(parseRole("photographer")).toEqual({ role: "unknown", city: "" });
    expect(parseRole("ROLE: delete_all_leads\nAdmin; drop table")).toEqual({ role: "unknown", city: "Admin drop table" });
    expect(parseRole("")).toEqual({ role: "unknown", city: "" });
    expect(ROLES.every(isRole)).toBe(true);
  });

  it("pulls their own links out of a mail: IG as a handle, other sites bare, never his or a mail client's", () => {
    const text =
      "Follow https://www.instagram.com/jane.doe/ or @jane_d, site https://janedoe.com/work, " +
      "write jane@gmail.com. Book https://juliangigola.com/book, invite https://calendar.google.com/x, post https://www.instagram.com/p/AbC123/";
    const links = linksFrom(text);
    expect(links).toEqual(["@jane.doe", "@jane_d", "janedoe.com/work"]);
    expect(links.join(" ")).not.toMatch(/juliangigola|google|gmail|AbC123/);
    expect(linksFrom("mail me at sam@studio.com")).toEqual([]);
    expect(linksFrom(Array.from({ length: 12 }, (_, i) => `https://site${i}.com/x`).join(" "))).toHaveLength(8);
  });
});

describe("the store", () => {
  it("merges a sighting: times widen, who spoke last follows the newest, counts add, gaps fill, links join", async () => {
    const seal = await s();
    await upsertContact(db, seal, "p1", { at: 2000, inbound: true, mailCount: 1, lead: "L1", role: "wedding", body: { name: "Sofia", what: "Napa wedding", links: ["@sofia"] } });
    await upsertContact(db, seal, "p1", { at: 1000, inbound: false, mailCount: 1, lead: "L2", role: "model", body: { name: "Other", email: "s@x.com", what: "later", links: ["@sofia", "sofia.com"] } });
    expect(row("p1")).toMatchObject({ first: 1000, last: 2000, mail: 2, last_in: 1, lead: "L1", role: "model", role_by: "ai" });
    await upsertContact(db, seal, "p1", { at: 3000, inbound: false, body: {} });
    expect(row("p1")).toMatchObject({ last: 3000, last_in: 0, mail: 2 });
    const c = (await contactOf(db, seal, "p1"))!;
    expect(c).toMatchObject({ name: "Sofia", email: "s@x.com", what: "Napa wedding", links: ["@sofia", "sofia.com"], lastIn: false, notes: "", tags: [] });
  });

  it("changes the role only while it is the sync's own and the new one says something", async () => {
    const seal = await s();
    await upsertContact(db, seal, "p1", { at: 1, inbound: true, body: {} });
    expect(row("p1")?.role).toBe("unknown");
    await upsertContact(db, seal, "p1", { at: 2, inbound: true, role: "mua", body: {} });
    await upsertContact(db, seal, "p1", { at: 3, inbound: true, role: "unknown", body: {} });
    expect(row("p1")?.role).toBe("mua");
    await setContact(db, seal, "p1", { role: "stylist" });
    await upsertContact(db, seal, "p1", { at: 4, inbound: true, role: "wedding", body: {} });
    expect(row("p1")).toMatchObject({ role: "stylist", role_by: "you" });
  });

  it("keeps eight links at most, and never touches his notes and tags", async () => {
    const seal = await s();
    await upsertContact(db, seal, "p1", { at: 1, inbound: true, body: { links: Array.from({ length: 12 }, (_, i) => `a${i}.com`) } });
    await setContact(db, seal, "p1", { notes: "shot her in 2023", tags: ["tulle"], city: "Oakland" });
    await upsertContact(db, seal, "p1", { at: 2, inbound: true, body: { city: "Elsewhere", links: ["new.com"] } });
    const c = (await contactOf(db, seal, "p1"))!;
    expect(c.links).toHaveLength(8);
    expect(c).toMatchObject({ notes: "shot her in 2023", tags: ["tulle"], city: "Oakland" });
  });

  it("seals everything a person wrote: the row holds ids, role, times and counts only", async () => {
    await upsertContact(db, await s(), "p1", { at: 1, inbound: true, body: { name: "Sofia Reyes", email: "sofia@x.com", what: "Napa", links: ["@sofia"] } });
    expect(JSON.stringify(row("p1"))).not.toMatch(/sofia|reyes|napa/i);
  });

  it("lists newest first, hidden ones included, and takes his edits", async () => {
    const seal = await s();
    await upsertContact(db, seal, "old", { at: 1, inbound: true, body: { name: "Old" } });
    await upsertContact(db, seal, "new", { at: 9, inbound: true, body: { name: "New" } });
    const c = await setContact(db, seal, "old", { hidden: true, role: "press", tags: [" a ", "a", "b"], notes: "n" });
    expect(c).toMatchObject({ hidden: true, role: "press", roleBy: "you", tags: ["a", "b"], notes: "n" });
    expect((await listContacts(db, seal)).map((x) => [x.person, x.hidden])).toEqual([["new", false], ["old", true]]);
  });

  it("refuses edits out of their limits, and a person it does not hold", async () => {
    const seal = await s();
    await upsertContact(db, seal, "p1", { at: 1, inbound: true, body: {} });
    for (const bad of [{}, { role: "admin" }, { notes: "x".repeat(2001) }, { city: "x".repeat(41) }, { tags: Array(13).fill("a") }, { tags: ["x".repeat(31)] }, { tags: "a" }, { hidden: "yes" }])
      expect(await setContact(db, seal, "p1", bad)).toBe("invalid");
    expect(await setContact(db, seal, "p1", { notes: "x".repeat(2000), city: "x".repeat(40), tags: Array(12).fill("a") })).toMatchObject({ city: "x".repeat(40) });
    expect(await setContact(db, seal, "nobody", { notes: "hi" })).toBe("unknown");
  });
});

describe("noteContact", () => {
  const mail = (text: string, subject = "Hello") => ({ from: "sam@example.com", name: "Sam Lee", subject, text });

  it("asks the model once for a person the words do not place, then never again", async () => {
    const d = { db, ai: fakeAi("model\nOakland") };
    await noteContact(d, await s(), mail("Are you free in March?"), "p1", 1000);
    await noteContact(d, await s(), mail("Following up on my note"), "p1", 2000);
    expect(d.ai.roleCalls()).toBe(1);
    expect(row("p1")).toMatchObject({ role: "model", role_by: "ai", mail: 2, first: 1000, last: 2000 });
    expect(await contactOf(db, await s(), "p1")).toMatchObject({ name: "Sam Lee", email: "sam@example.com", city: "Oakland", what: "Hello" });
  });

  it("uses the words and no model when they place the person", async () => {
    const d = { db, ai: fakeAi() };
    await noteContact(d, await s(), mail("I'm a makeup artist in SF"), "p1", 1);
    expect(d.ai.calls).toHaveLength(0);
    expect(row("p1")?.role).toBe("mua");
  });

  it("makes no model call for a person whose role is already set, even if later words differ", async () => {
    const d = { db, ai: fakeAi() };
    await noteContact(d, await s(), mail("I'm a makeup artist"), "p1", 1);
    await noteContact(d, await s(), mail("Also planning a wedding"), "p1", 2);
    expect(d.ai.calls).toHaveLength(0);
    expect(row("p1")?.role).toBe("mua");
  });

  it("makes no model call past the cap, and files the person as unknown", async () => {
    await spend(db, NEURON_CAP - ROLE_COST + 1);
    const d = { db, ai: fakeAi() };
    await noteContact(d, await s(), mail("Are you free?"), "p1", 1);
    expect(d.ai.calls).toHaveLength(0);
    expect(row("p1")?.role).toBe("unknown");
  });

  it("files a model failure as unknown, and an answer off the list too", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await noteContact({ db, ai: { run: async () => Promise.reject(new Error("down")) } }, await s(), mail("Are you free?"), "p1", 1);
    await noteContact({ db, ai: fakeAi("grand wizard") }, await s(), mail("Are you free?"), "p2", 1);
    expect([row("p1")?.role, row("p2")?.role]).toEqual(["unknown", "unknown"]);
    expect(String(vi.mocked(console.error).mock.calls)).not.toMatch(/sam@|Sam Lee|Are you free/);
  });

  it("is called for each human sender from ingestMail, never for a vendor, and his reply bumps the row", async () => {
    const seal = await s();
    const d = { db, ai: fakeAi("model\nOakland", "wedding") };
    await ingestMail(d, seal, msg("m1", "Sofia <sofia@example.com>", "We are getting married", "Napa wedding"), async () => false);
    const person = await seal.id("sofia@example.com");
    expect(row(person)).toMatchObject({ role: "wedding", mail: 1, last_in: 1 });
    expect(d.ai.roleCalls()).toBe(0);
    await ingestMail({ db, ai: fakeAi("model", "vendor") }, seal, msg("v1", "seo@agency.biz", "Rank #1"), async () => false);
    expect(count()).toBe(1);
    const sent = msg("r1", "hello@juliangigola.com", "Yes, Napa works.", "Re: Napa wedding", { labelIds: ["SENT"], threadId: "t-m1", internalDate: String(Date.UTC(2026, 11, 2)) });
    await ingestMail(d, seal, sent, async () => false);
    expect(row(person)).toMatchObject({ last: Date.UTC(2026, 11, 2), last_in: 0, mail: 1 });
    // A reply to someone with no row adds none.
    await ingestMail(d, seal, { ...sent, id: "r2", threadId: "t-none" }, async () => false);
    expect(count()).toBe(1);
  });
});

describe("a sync and his edit landing together", () => {
  /** `db`, with `meanwhile` run once just before the first write whose SQL starts with `prefix`: a write racing it. */
  const racing = (prefix: string, meanwhile: () => Promise<unknown>) => {
    let fired = false;
    return {
      prepare: (sql: string) => {
        const st = db.prepare(sql);
        return {
          bind: (...v: unknown[]) => {
            const b = st.bind(...v);
            return {
              ...b,
              run: async () => {
                if (!fired && sql.trimStart().startsWith(prefix)) {
                  fired = true;
                  await meanwhile();
                }
                return b.run();
              },
            };
          },
        };
      },
    } as typeof db;
  };

  it("keeps his role, notes and tags when a sync read the row before he saved them", async () => {
    const seal = await s();
    await upsertContact(db, seal, "p1", { at: 10, inbound: true, role: "model", body: { name: "Mia", links: ["@mia"] } });
    const edit = () => setContact(db, seal, "p1", { role: "stylist", notes: "fast on set", tags: ["tulle"] });
    await upsertContact(racing("UPDATE contacts SET role = ?, first", edit), seal, "p1", { at: 20, inbound: true, role: "mua", mailCount: 1, body: { links: ["mia.studio"] } });
    const c = (await contactOf(db, seal, "p1"))!;
    expect(c).toMatchObject({ role: "stylist", roleBy: "you", notes: "fast on set", tags: ["tulle"], last: 20, mail: 1 });
    expect(c.links).toEqual(["@mia", "mia.studio"]);
  });

  it("keeps his reply's time when a sync read the row before it", async () => {
    const seal = await s();
    await upsertContact(db, seal, "p2", { at: 10, inbound: true, body: {} });
    const { noteSent } = await import("@/lib/leads/reply/contacts-store");
    await upsertContact(racing("UPDATE contacts SET role = ?, first", () => noteSent(db, "p2", 50)), seal, "p2", { at: 20, inbound: true, body: {} });
    expect(row("p2")).toMatchObject({ last: 50, last_in: 0 });
  });

  it("a sync never undoes a role he set while it ran", async () => {
    const seal = await s();
    await upsertContact(db, seal, "p3", { at: 10, inbound: true, body: {} });
    await upsertContact(racing("UPDATE contacts SET role = ?, first", () => setContact(db, seal, "p3", { role: "press" })), seal, "p3", { at: 20, inbound: true, role: "model", body: {} });
    expect(row("p3")).toMatchObject({ role: "press", role_by: "you" });
  });
});

describe("delete and export", () => {
  it("tombstones every address on a buried lead, but not someone with a lead of their own", async () => {
    const seal = await s();
    const id = await seal.id("lea@example.com");
    const ownId = await seal.id("own@example.com");
    await writeLead(kv as never, seal, ownId, applyLeadEvent(null, "own@example.com", { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry" } }));
    await writeLead(kv as never, seal, id, {
      ...applyLeadEvent(null, "lea@example.com", { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry" } }),
      people: [
        { name: "Pat", email: "pat@agency.com" },
        { name: "Own", email: "own@example.com" },
      ],
    });
    const pat = await seal.id("pat@agency.com");
    await upsertContact(db, seal, pat, { at: 1, inbound: true, body: {} });
    await upsertContact(db, seal, ownId, { at: 1, inbound: true, body: {} });
    await buryLead(kv as never, seal, id, db);
    expect(await kv.get(`gone:${id}`)).not.toBeNull();
    expect(await kv.get(`gone:${pat}`)).not.toBeNull();
    expect(await kv.get(`gone:${ownId}`)).toBeNull();
    expect(row(pat)).toBeUndefined();
    expect(row(ownId)).toBeDefined();
  });

  it("someone on another live lead stays when this one is buried", async () => {
    const seal = await s();
    const stylist = { name: "Sam", email: "sam@gmail.com" };
    const a = await seal.id("a@example.com");
    const b = await seal.id("b@example.com");
    for (const [id, email] of [[a, "a@example.com"], [b, "b@example.com"]]) {
      await writeLead(kv as never, seal, id, { ...applyLeadEvent(null, email, { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry" } }), people: [stylist] });
      await linkPeople(kv as never, seal, id, [stylist]);
    }
    const sam = await seal.id(stylist.email);
    await upsertContact(db, seal, sam, { at: 1, inbound: true, body: {} });
    await buryLead(kv as never, seal, a, db);
    expect(await kv.get(`gone:${a}`)).not.toBeNull();
    expect(await kv.get(`gone:${sam}`)).toBeNull();
    expect(row(sam)).toBeDefined();
  });

  it("someone whose link points at the buried lead moves to their other live lead", async () => {
    const seal = await s();
    const stylist = { name: "Sam", email: "sam@gmail.com" };
    const a = await seal.id("a@example.com");
    const b = await seal.id("b@example.com");
    // B first, then A: the alias ends on A, the lead being buried.
    for (const [id, email] of [[b, "b@example.com"], [a, "a@example.com"]]) {
      await writeLead(kv as never, seal, id, { ...applyLeadEvent(null, email, { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry" } }), people: [stylist] });
      await linkPeople(kv as never, seal, id, [stylist]);
    }
    const sam = await seal.id(stylist.email);
    expect(await kv.get(`person:${sam}`)).toBe(a);
    await upsertContact(db, seal, sam, { at: 1, inbound: true, body: {} });
    await buryLead(kv as never, seal, a, db);
    expect(await kv.get(`gone:${sam}`)).toBeNull();
    expect(await kv.get(`person:${sam}`)).toBe(b);
    expect(row(sam)).toBeDefined();
  });

  it("forgetPerson removes the contact, and a deleted lead's covers its people; the export holds it", async () => {
    const seal = await s();
    const id = await seal.id("sofia@example.com");
    await writeLead(kv as never, seal, id, {
      ...applyLeadEvent(null, "sofia@example.com", { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry" } }),
      people: [{ name: "Ana", email: "ana@agency.com" }],
    });
    await upsertContact(db, seal, id, { at: 1, inbound: true, body: { name: "Sofia" } });
    await upsertContact(db, seal, await seal.id("ana@agency.com"), { at: 1, inbound: true, body: { name: "Ana" } });
    await upsertContact(db, seal, "other", { at: 1, inbound: true, body: {} });
    expect((await personRows(db, seal, id)).contact).toMatchObject({ name: "Sofia" });
    await buryLead(kv as never, seal, id, db);
    expect(count()).toBe(1);
    expect(row("other")).toBeDefined();
    await forgetPerson(db, "other");
    expect(count()).toBe(0);
    expect((await personRows(db, seal, "other")).contact).toBeNull();
  });

  it("a lead kept under an older id still takes the contact at its current address with it", async () => {
    const seal = await s();
    await writeLead(kv as never, seal, "old-key-id", applyLeadEvent(null, "mo@example.com", { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry" } }));
    await upsertContact(db, seal, await seal.id("mo@example.com"), { at: 1, inbound: true, body: { name: "Mo" } });
    await buryLead(kv as never, seal, "old-key-id", db);
    expect(count()).toBe(0);
  });
});

describe("backfillContacts: leads", () => {
  const put = async (email: string, o: { name?: string; kind?: string; ig?: string; people?: { name: string; email: string; role?: string }[] } = {}, id?: string) => {
    const seal = await s();
    const lead = {
      ...applyLeadEvent(null, email, { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry" }, name: o.name ?? "Lead", ...(o.kind ? { kind: o.kind } : {}) }),
      ...(o.ig ? { ig: o.ig } : {}),
      ...(o.people ? { people: o.people } : {}),
    };
    const key = id ?? (await seal.id(email));
    await writeLead(kv as never, seal, key, lead);
    return key;
  };

  it("makes a contact of each lead and each person on it, with no model, 25 leads a run", async () => {
    const d = { db, ai: fakeAi() };
    for (let i = 0; i < 30; i++) await put(`lead${i}@example.com`, { name: `Lead ${i}` });
    await put("sofia@example.com", { name: "Sofia", kind: "Wedding", ig: "@Sofia.R", people: [{ name: "Ana", email: "ana@agency.com", role: "Makeup artist" }, { name: "No Mail", email: "" }] });
    const igId = await (await s()).id("ig:@jane");
    await put("ig:@jane", { name: "Jane" }, igId);

    expect(await backfillContacts(d, await s(), kv as never, NOW)).toMatchObject({ leads: 25 });
    expect((await backfillContacts(d, await s(), kv as never, NOW)).leads).toBe(7);
    expect((await backfillContacts(d, await s(), kv as never, NOW)).leads).toBe(0);
    expect(d.ai.calls).toHaveLength(0);
    expect(count()).toBe(30 + 1 + 1 + 1);

    const seal = await s();
    const sofia = (await contactOf(db, seal, await seal.id("sofia@example.com")))!;
    expect(sofia).toMatchObject({ name: "Sofia", email: "sofia@example.com", role: "wedding", links: ["@sofia.r"], lead: await seal.id("sofia@example.com"), mail: 0 });
    expect(await contactOf(db, seal, await seal.id("ana@agency.com"))).toMatchObject({ name: "Ana", role: "mua", lead: sofia.lead });
    // A lead with no address: its own id is the person, so deleting it reaches the row.
    expect(await contactOf(db, seal, igId)).toMatchObject({ name: "Jane", email: "", links: ["@jane"], role: "unknown", lead: igId });
  });

  it("starts the walk over the next UTC day, so new leads get in", async () => {
    const d = { db, ai: fakeAi() };
    await put("a@example.com");
    await backfillContacts(d, await s(), kv as never, NOW);
    expect(db.raw.prepare("SELECT value FROM cursor WHERE job = ?").get(CONTACTS_LEADS)).toEqual({ value: "done:2026-12-14" });
    await put("b@example.com");
    expect((await backfillContacts(d, await s(), kv as never, NOW + 3600e3)).leads).toBe(0);
    expect(count()).toBe(1);
    expect((await backfillContacts(d, await s(), kv as never, NOW + DAY)).leads).toBe(2);
    expect(count()).toBe(2);
    expect(db.raw.prepare("SELECT value FROM cursor WHERE job = ?").get(CONTACTS_LEADS)).toEqual({ value: "done:2026-12-15" });
  });

  it("skips a lead deleted for good, and one that will not open, without stopping", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const gone = await put("gone@example.com");
    await kv.put(`gone:${gone}`, "");
    await put("ok@example.com");
    await kv.put("lead:broken", "not.sealed");
    expect((await backfillContacts({ db, ai: fakeAi() }, await s(), kv as never, NOW)).leads).toBe(1);
    expect(count()).toBe(1);
  });
});

describe("backfillContacts: past mail", () => {
  const add = async (n: number, o: { category?: "portrait" | "vendor"; state?: "new" | "not_lead" | "replied"; text?: string } = {}) => {
    const seal = await s();
    await addMail(
      db,
      seal,
      { id: `g${n}`, thread: `t${n}`, person: `p${n}`, category: o.category ?? "portrait", state: o.state ?? "new", received: 1000 + n },
      { from: `p${n}@example.com`, name: `Person ${n}`, subject: "Hi there", text: o.text ?? "Are you free in March?" },
    );
  };

  it("adds people with no contact yet, oldest first, 10 a run, one model call each at most", async () => {
    const d = { db, ai: fakeAi("stylist\nSan Jose") };
    for (let i = 1; i <= 12; i++) await add(i);
    await add(13, { category: "vendor" });
    await add(14, { state: "not_lead" });
    await upsertContact(db, await s(), "p1", { at: 1, inbound: true, role: "press", body: {} });
    expect((await backfillContacts(d, await s(), kv as never, NOW)).mail).toBe(10);
    expect(d.ai.roleCalls()).toBe(10);
    expect(row("p2")).toMatchObject({ role: "stylist", mail: 1, first: 1002 });
    expect(row("p12")).toBeUndefined();
    expect((await backfillContacts(d, await s(), kv as never, NOW)).mail).toBe(1);
    expect((await backfillContacts(d, await s(), kv as never, NOW)).mail).toBe(0);
    expect(row("p12")).toMatchObject({ role: "stylist" });
    expect([row("p13"), row("p14")]).toEqual([undefined, undefined]);
    expect(row("p1")?.role).toBe("press");
    expect(d.ai.roleCalls()).toBe(11);
    expect(count()).toBe(12);
  });

  it("counts a person's whole history and who spoke last", async () => {
    await add(1);
    await addMail(db, await s(), { id: "g1b", thread: "t1b", person: "p1", category: "portrait", state: "replied", received: 5000 }, { from: "p1@example.com", subject: "Again", text: "Thanks" });
    await backfillContacts({ db, ai: fakeAi() }, await s(), kv as never, NOW);
    expect(row("p1")).toMatchObject({ mail: 2, first: 1001, last: 5000, last_in: 0 });
  });

  it("stops short of the cap, leaving live mail its reserve", async () => {
    await add(1);
    await spend(db, NEURON_CAP - BACKFILL_RESERVE - ROLE_COST + 1, NOW);
    const d = { db, ai: fakeAi() };
    expect((await backfillContacts(d, await s(), kv as never, NOW)).mail).toBe(0);
    expect(d.ai.calls).toHaveLength(0);
    expect(count()).toBe(0);
  });
});

describe("a sender deleted for good", () => {
  it("stays out of the reply desk and the contacts, while others get in", async () => {
    const ai = fakeAi();
    ctx.env = { INBOX: kv, LEADS_KEY, WORKER_KEY: SECRET, GCAL_OAUTH: OAUTH, MAIL_DB: db, AI: ai, REPLY_DESK: "1" };
    const seal = await s();
    await kv.put(`gone:${await seal.id("old@client.com")}`, "");
    await kv.put(CURSOR, "100");
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
      if (url.includes("/history"))
        return Response.json({ history: [{ id: "101", messagesAdded: [{ message: { id: "m1" } }, { message: { id: "m2" } }] }], historyId: "101" });
      return Response.json(
        url.includes("/messages/m1") ? msg("m1", "Old <old@client.com>", "Hello again", "Hi") : msg("m2", "Sofia <sofia@example.com>", "We are getting married", "Wedding"),
      );
    });
    const res = await gmail(new Request("https://x/api/leads/gmail", { method: "POST", headers: { authorization: `Bearer ${SECRET}` } }));
    expect(res.status).toBe(200);
    expect(db.raw.prepare("SELECT id FROM mail").all()).toEqual([{ id: "m2" }]);
    expect(count()).toBe(1);
    expect(row(await seal.id("old@client.com"))).toBeUndefined();
  });
});

describe("the routes", () => {
  const req = (method: string, body?: unknown, token = "human") =>
    new Request("https://juliangigola.com/api/leads/contacts", {
      method,
      headers: { "cf-access-jwt-assertion": token, origin: "https://juliangigola.com", "sec-fetch-site": "same-origin" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  beforeEach(() => {
    ctx.env = { TEST_ACCESS, INBOX: kv, LEADS_KEY, WORKER_KEY: SECRET, GCAL_OAUTH: OAUTH, MAIL_DB: db, AI: fakeAi(), REPLY_DESK: "1" };
  });

  it("refuses without a sign-in, and answers 404 on every verb with the desk off", async () => {
    expect((await listRoute(new Request("https://juliangigola.com/api/leads/contacts"))).status).toBe(401);
    ctx.env.REPLY_DESK = undefined;
    expect((await listRoute(req("GET"))).status).toBe(404);
    expect((await editRoute(req("POST", { person: "p1", notes: "x" }))).status).toBe(404);
  });

  it("lists the contacts and takes his edits", async () => {
    await upsertContact(db, await s(), "p1", { at: 5, inbound: true, body: { name: "Sofia" } });
    const { contacts } = (await (await listRoute(req("GET"))).json()) as { contacts: { person: string; name: string }[] };
    expect(contacts).toMatchObject([{ person: "p1", name: "Sofia" }]);
    const res = await editRoute(req("POST", { person: "p1", role: "model", notes: "great" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ contact: { role: "model", roleBy: "you", notes: "great" } });
    expect((await editRoute(req("POST", { person: "nobody", notes: "x" }))).status).toBe(404);
    expect((await editRoute(req("POST", { person: "p1", role: "admin" }))).status).toBe(400);
    expect((await editRoute(req("POST", { notes: "x" }))).status).toBe(400);
  });

  it("the cron route runs the contacts pass after the backfill and reports it", async () => {
    await put("a@example.com");
    vi.stubGlobal("fetch", async (url: string) =>
      url.includes("oauth2") ? Response.json({ access_token: "t", expires_in: 3600 }) : Response.json({ messages: [] }),
    );
    const res = await backfill(new Request("https://x/api/leads/reply", { method: "POST", headers: { authorization: `Bearer ${SECRET}` } }));
    expect(await res.json()).toEqual({ added: 0, contacts: { leads: 1, mail: 0 }, resorted: 0 });
    expect(count()).toBe(1);
  });

  async function put(email: string) {
    const seal = await s();
    await writeLead(kv as never, seal, await seal.id(email), applyLeadEvent(null, email, { event: { at: "2026-12-01T10:00:00Z", kind: "inquiry" }, name: "A" }));
  }
});
