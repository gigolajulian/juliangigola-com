import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY, TEST_ACCESS as KEY } from "../fakes";
import { desk } from "../desk-routes";
import { sealer } from "@/lib/seal";
import { recordLead } from "@/lib/leads/lead-store";
import { eventsCsv, fillTemplate, leadsCsv, identity, ledger, manualLead, merge, stats } from "@/lib/leads/lead-crm";
import type { Lead } from "@/lib/leads/leads";

/* The desk as a CRM (`lib/leads/lead-crm.ts`, the routes under `app/api/leads`): leads
   added by hand, notes, reminders, details, quotes, merges, templates, the
   numbers and the export. */

const ctx = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@opennextjs/cloudflare", async () => (await import("../fakes")).cloudflareMock(ctx));

let kv: FakeKV;
beforeEach(() => {
  kv = new FakeKV();
  ctx.env = { INBOX: kv, TEST_ACCESS: KEY, LEADS_KEY };
});
const idOf = async (email: string) => (await sealer(LEADS_KEY)!).id(email);

describe("identity and manual leads", () => {
  it("keys a lead by address, else Instagram handle, else phone", () => {
    expect(identity({ email: " Maya@Example.com " })).toBe("maya@example.com");
    expect(identity({ ig: "@Maya.Shoots" })).toBe("ig:@maya.shoots");
    expect(identity({ phone: "(408) 555-0101" })).toBe("tel:4085550101");
    expect(identity({ email: "@nope", phone: "12" })).toBeNull();
  });

  it("adds one read, at the stage he picked, and refuses one with no way to reach them", () => {
    const l = manualLead(
      { name: " Ana ", ig: "ana.k", stage: "Quoted", source: "Instagram DM", notes: "Sister's wedding" },
      "2026-11-04T10:00:00Z",
    );
    expect(l).toMatchObject({
      email: "ig:@ana.k",
      name: "Ana",
      stage: "Quoted",
      unread: false,
      ig: "@ana.k",
      source: "Instagram DM",
      notes: "Sister's wedding",
    });
    expect(manualLead({ name: "Ana" }, "x")).toEqual({ error: expect.any(String) });
  });
});

describe("merge", () => {
  const base = (o: Partial<Lead>): Lead => ({
    email: "a@x.com",
    name: "A",
    stage: "Inquiry",
    stageAt: "2026-11-01T00:00:00Z",
    firstAt: "2026-11-01T00:00:00Z",
    lastAt: "2026-11-01T00:00:00Z",
    unread: false,
    events: [],
    ...o,
  });
  it("keeps both timelines, the furthest stage, the latest booking and both notes", () => {
    const a = base({ notes: "likes red", events: [{ at: "2026-11-01T00:00:00Z", kind: "inquiry", ref: "msg:1" }] });
    const b = base({
      email: "a@work.com",
      stage: "Confirmed",
      stageAt: "2026-11-03T00:00:00Z",
      firstAt: "2026-10-01T00:00:00Z",
      when: "2026-12-01T18:00:00Z",
      events: [
        { at: "2026-11-03T00:00:00Z", kind: "booking", ref: "cal:1" },
        { at: "2026-11-01T00:00:00Z", kind: "inquiry", ref: "msg:1" },
      ],
    });
    const m = merge(a, b, "2026-11-04T00:00:00Z");
    expect(m).toMatchObject({ email: "a@x.com", stage: "Confirmed", firstAt: "2026-10-01T00:00:00Z", when: "2026-12-01T18:00:00Z" });
    expect(m.notes).toContain("likes red");
    expect(m.notes).toContain("a@work.com");
    expect(m.events.map((e) => e.kind)).toEqual(["inquiry", "booking", "merge"]);
  });
});

describe("templates, numbers, export", () => {
  it("fills a template for one lead", () => {
    expect(
      fillTemplate("Hi {first}, the {kind} on {when}.", { name: "Maya Okafor", kind: "intro-call", when: "2026-11-05T18:00:00Z" }),
    ).toBe("Hi Maya, the intro call on Thursday, November 5.");
  });

  it("counts inquiries and bookings by week, the reply time, the booked rate, sources and lost reasons", () => {
    const now = Date.parse("2026-11-04T12:00:00Z");
    const mk = (o: Partial<Lead>): Lead => ({
      email: "x",
      name: "x",
      stage: "Inquiry",
      stageAt: "2026-10-01T00:00:00Z",
      firstAt: "2026-10-01T00:00:00Z",
      lastAt: "2026-10-01T00:00:00Z",
      unread: false,
      events: [],
      ...o,
    });
    const s = stats(
      [
        mk({
          source: "instagram.com",
          stage: "Confirmed",
          quote: 900,
          events: [
            { at: "2026-10-01T00:00:00Z", kind: "inquiry" },
            { at: "2026-10-01T04:00:00Z", kind: "stage", note: "Replied" },
            { at: "2026-10-05T00:00:00Z", kind: "stage", note: "Confirmed" },
          ],
        }),
        mk({
          source: "instagram.com",
          stage: "Lost",
          lostReason: "Price",
          events: [
            { at: "2026-10-02T00:00:00Z", kind: "inquiry" },
            { at: "2026-10-02T08:00:00Z", kind: "stage", note: "Replied" },
          ],
        }),
        mk({ source: "google.com", stage: "Quoted", quote: 1500, firstAt: "2026-11-03T00:00:00Z" }),
        mk({ trashedAt: "2026-11-01T00:00:00Z" }),
      ],
      now,
    );
    expect(s.total).toBe(3);
    expect(s.replyHours).toBe(6);
    expect(s.bookedRate).toBe(0.5);
    expect(s.sources[0]).toEqual({ source: "instagram.com", leads: 2, booked: 1, paid: 0 });
    expect(s.lost).toEqual([{ reason: "Price", n: 1 }]);
    expect(s).toMatchObject({ pipeline: 1500, won: 900 });
    // Confirmed 900 at .9, Quoted 1500 at .5; Lost and trash count nothing.
    expect(s.forecast).toBe(1560);
    expect(s.weeks.reduce((n, w) => n + w.inquiries, 0)).toBe(3);
  });

  it("adds up dollars paid by month (last 12, Pacific) and by source, from the activity log", () => {
    const now = Date.parse("2026-12-02T20:00:00Z");
    const mk = (id: string, source: string): Lead & { id: string } =>
      ({ id, email: `${id}@x.com`, name: id, source, stage: "Confirmed", firstAt: "2026-10-01T00:00:00Z", lastAt: "2026-10-01T00:00:00Z", events: [] }) as never;
    const e = (lead: string, at: string, kind: string, amount: number) => ({ lead, email: "", name: lead, event: { at, kind, amount } }) as never;
    const s = stats([mk("a", "instagram.com"), mk("b", "google.com")], now, [
      e("a", "2026-11-16T12:00:00Z", "payment", 1500),
      // 6 PM Pacific on Nov 30 is Dec 1 in UTC: it counts in November.
      e("a", "2026-12-01T02:00:00Z", "invoice-paid", 150),
      e("b", "2026-12-01T12:00:00Z", "payment", 400),
      e("b", "2026-12-01T13:00:00Z", "refund", 100),
      e("b", "2025-11-30T12:00:00Z", "payment", 999),
    ]);
    expect(s.paidByMonth).toHaveLength(12);
    expect(s.paidByMonth[0].month).toBe("2026-01");
    expect(s.paidByMonth.at(-1)).toEqual({ month: "2026-12", paid: 300 });
    expect(s.paidByMonth.at(-2)).toEqual({ month: "2026-11", paid: 1650 });
    expect(s.sources.find((r) => r.source === "instagram.com")?.paid).toBe(1650);
    expect(s.sources.find((r) => r.source === "google.com")?.paid).toBe(1299);
  });

  it("exports CSV with quotes escaped and formulas defused", () => {
    const out = leadsCsv([
      {
        email: "ig:@a",
        name: '=HYPERLINK("x")',
        stage: "Inquiry",
        stageAt: "",
        firstAt: "",
        lastAt: "",
        unread: false,
        events: [],
        notes: 'say "hi",\nthen',
      },
    ]);
    expect(out.split("\r\n")[0]).toMatch(/^name,email,phone/);
    expect(out).toContain(`"'=HYPERLINK(""x"")"`);
    expect(out).toContain('"say ""hi"",\nthen"');
    expect(out).not.toContain("ig:@a");
  });

  it("leaves events of a lead with no address to mail out of the activity CSV", () => {
    const ev = { at: "2026-11-01T00:00:00Z", kind: "inquiry" as const };
    const out = eventsCsv([
      { lead: "a", email: "a@x.com", name: "Ana", event: ev },
      { lead: "b", email: "ig:@bo", name: "Bo", event: ev },
      { lead: "c", email: "tel:+14155550100", name: "Cy", event: ev },
    ])
      .trim()
      .split("\r\n");
    expect(out).toEqual(["time,client,email,kind,detail,amount,lead id", "2026-11-01T00:00:00Z,Ana,a@x.com,inquiry,,,a"]);
  });
});

describe("the API", () => {
  it("adds a lead by hand, once, and lists it", async () => {
    const res = await desk("POST", "", { body: { name: "Ana", ig: "ana.k", stage: "Replied", source: "Referral" } });
    expect(res.status).toBe(200);
    expect((await desk("POST", "", { body: { name: "Ana again", ig: "@ANA.K" } })).status).toBe(409);
    expect((await desk("POST", "", { body: { name: "" } })).status).toBe(400);
    const { leads } = await (await desk("GET")).json();
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({ name: "Ana", stage: "Replied", unread: false });
    expect(leads[0]).not.toHaveProperty("source");
  });

  it("keeps notes, a reminder, details, a quote and a lost reason, with the reminder in the list", async () => {
    await recordLead({ INBOX: kv as never, LEADS_KEY }, "m@x.com", {
      event: { at: "2026-11-01T00:00:00Z", kind: "inquiry", ref: "msg:1" },
      name: "Maya",
    });
    const key = `lead:${await idOf("m@x.com")}`;
    const patch = async (body: object) => (await desk("PATCH", "", { body: { id: key.slice(5), ...body } })).json();
    expect((await patch({ notes: "Wants red light" })).lead.notes).toBe("Wants red light");
    // Capped like the field, so the row shows it whole.
    expect(
      (await patch({ remind: { at: "2026-11-06T17:00:00Z", text: "Send invoice, then send photos to select" } })).lead.remind.text,
    ).toHaveLength(28);
    expect((await patch({ remind: { at: "2026-11-06T17:00:00Z", text: "Send the quote" } })).lead.remind).toEqual({
      at: "2026-11-06T17:00:00.000Z",
      text: "Send the quote",
    });
    expect((await patch({ details: { name: "Maya Okafor", phone: "408 555 0101", ig: "maya", company: "" } })).lead).toMatchObject({
      name: "Maya Okafor",
      phone: "408 555 0101",
      ig: "@maya",
    });
    expect((await patch({ quote: 1200 })).lead.quote).toBe(1200);
    expect((await patch({ stage: "Lost", lostReason: "Dates" })).lead).toMatchObject({ stage: "Lost", lostReason: "Dates" });
    expect((await desk("PATCH", "", { body: { id: key.slice(5), quote: -5 } })).status).toBe(400);
    expect((await desk("PATCH", "", { body: { id: key.slice(5), remind: { at: "soon" } } })).status).toBe(400);
    const { leads } = await (await desk("GET")).json();
    expect(leads[0]).toMatchObject({ due: "2026-11-06T17:00:00.000Z", dueText: "Send the quote", quote: 1200 });
    expect(leads[0]).not.toHaveProperty("notes");
    expect((await patch({ remind: null })).lead).not.toHaveProperty("remind");
  });

  it("merges two records of one person, and the other goes for good", async () => {
    await recordLead({ INBOX: kv as never, LEADS_KEY }, "a@x.com", {
      event: { at: "2026-11-01T00:00:00Z", kind: "inquiry", ref: "msg:1" },
      name: "A",
    });
    await recordLead({ INBOX: kv as never, LEADS_KEY }, "a@work.com", {
      event: { at: "2026-11-02T00:00:00Z", kind: "call", ref: "cal:1" },
      name: "A",
    });
    const [a, b] = [`lead:${await idOf("a@x.com")}`, `lead:${await idOf("a@work.com")}`];
    // A merge whose patch fails keeps the other record.
    expect(
      (await desk("PATCH", "", { body: { id: a.slice(5), mergeFrom: b.slice(5), invoicePaid: { no: "0000", paid: true } } })).status,
    ).toBe(404);
    expect(await kv.get(b)).not.toBeNull();
    expect(await kv.get(`log:${b.slice(5)}`)).not.toBeNull();
    const { lead } = await (await desk("PATCH", "", { body: { id: a.slice(5), mergeFrom: b.slice(5) } })).json();
    expect(lead).toMatchObject({ stage: "Call booked" });
    expect(await kv.get(b)).toBeNull();
    expect(await kv.get(`gone:${b.slice(5)}`)).not.toBeNull();
  });

  it("saves templates, serves the defaults until then, and answers stats and CSV", async () => {
    expect((await (await desk("GET", "/templates")).json()).templates.length).toBeGreaterThan(2);
    const saved = await (
      await desk("PUT", "/templates", { body: { templates: [{ name: "Hi", subject: "S", body: "B" }, { bad: 1 }] } })
    ).json();
    // The quote nudges ride along, so a list saved before them still has them.
    expect(saved.templates[0]).toEqual({ id: "t0", name: "Hi", subject: "S", body: "B" });
    expect(saved.templates.map((t: { id: string }) => t.id)).toEqual(["t0", "nudge1", "nudge2", "nudge3"]);
    expect((await (await desk("GET", "/templates")).json()).templates).toHaveLength(4);
    await recordLead({ INBOX: kv as never, LEADS_KEY }, "m@x.com", {
      event: { at: "2026-11-01T00:00:00Z", kind: "inquiry", ref: "msg:1" },
      name: "Maya",
      source: "instagram.com",
    });
    expect((await (await desk("GET", "/stats")).json()).stats.sources).toEqual([{ source: "instagram.com", leads: 1, booked: 0, paid: 0 }]);
    const file = await desk("GET", "/csv");
    expect(file.headers.get("content-type")).toContain("text/csv");
    expect(file.headers.get("cache-control")).toContain("no-store");
    expect(await file.text()).toContain("m@x.com");
  });
});

describe("ledger", () => {
  const lead = (id: string, over: Partial<Lead>): Lead & { id: string } =>
    ({
      id,
      email: `${id}@example.com`,
      name: id,
      stage: "Confirmed",
      firstAt: "2026-11-20T10:00:00Z",
      lastAt: "2026-11-20T10:00:00Z",
      events: [],
      ...over,
    }) as never;
  const entry = (lead: string, at: string, kind: string, amount?: number, note?: string) =>
    ({ lead, email: `${lead}@example.com`, name: lead, event: { at, kind, amount, note } }) as never;
  const NOW = Date.parse("2026-12-02T20:00:00Z");

  it("lists every payment newest first, totals all time and this month, and owes quote less paid on won leads", () => {
    const leads = [
      lead("ana", { quote: 1700 }),
      lead("bo", { quote: 900, stage: "Quoted" }),
      // An old delivered job with nothing on record is settled, as its invoices are.
      lead("cy", { quote: 500, stage: "Delivered", firstAt: "2026-09-01T10:00:00Z" }),
      lead("gone", { quote: 999, trashedAt: "2026-11-30T10:00:00Z" }),
    ];
    const master = [
      entry("ana", "2026-11-16T12:00:00.000Z", "payment", 400, "Deposit"),
      entry("ana", "2026-12-01T12:00:00.000Z", "payment", 1000, "Zelle, 11262"),
      entry("ana", "2026-12-01T13:00:00.000Z", "refund", 100),
      entry("gone", "2026-12-01T12:00:00.000Z", "payment", 50),
      entry("ana", "2026-11-15T10:00:00Z", "inquiry"),
    ];
    const l = ledger(leads, NOW, master);
    expect(l.rows.map((r) => [r.kind, r.amount])).toEqual([
      ["refund", -100],
      ["payment", 1000],
      ["payment", 400],
    ]);
    expect(l.paidAll).toBe(1300);
    expect(l.paidMonth).toBe(900);
    // ana: 1700 less 1300. bo is not won, cy is old with no record, gone is in the trash.
    expect(l.outstanding).toBe(400);
  });

  it("names a payment by its lead today, falls back to the email, and never shows a Stripe id (Money tab, 2026-12-14)", () => {
    const leads = [lead("ana", { name: "Ana Ruiz", quote: 500 }), lead("bo", { name: "pi_3UVLFn2Bylws4J9O13zRBKgb", quote: 500 })];
    const at = "2026-12-01T12:00:00.000Z";
    const master = [
      // the log kept the email the lead had then
      { lead: "ana", email: "ana@example.com", name: "ana@example.com", event: { at, kind: "payment", amount: 100 } },
      { lead: "bo", email: "bo@example.com", name: "pi_3UVLFn2Bylws4J9O13zRBKgb", event: { at, kind: "payment", amount: 50 } },
      { lead: "gone-id", email: "cy@example.com", name: "", event: { at, kind: "payment", amount: 5 } },
    ] as never;
    // "gone-id" is not a live lead, so its payment is left out; the other two are named.
    expect(ledger(leads, NOW, master).rows.map((r) => r.name)).toEqual(["Ana Ruiz", "bo@example.com"]);
  });

  it("splits what is owed per lead with its state, and sums by month and by session type (Money tab, 2026-12-06)", () => {
    const leads = [
      lead("ana", { quote: 1700, kind: "studio-digitals", when: "2026-12-12T18:00:00Z" }),
      lead("bo", {
        quote: 1200,
        kind: "Commercial",
        invoices: [{ no: "1126", date: "2026-11-01", lines: [{ desc: "Shoot", qty: 1, rate: 800 }], paid: 0, at: "2026-11-20T10:00:00Z", unpaid: true }],
      }),
      lead("cy", { quote: 300 }),
    ];
    const master = [
      entry("ana", "2026-11-16T12:00:00.000Z", "payment", 400),
      entry("ana", "2026-12-01T12:00:00.000Z", "refund", 100),
      entry("bo", "2026-07-10T12:00:00.000Z", "payment", 400),
      entry("bo", "2025-12-20T12:00:00.000Z", "payment", 50),
    ];
    const l = ledger(leads, NOW, master);
    expect(l.owed.map((r) => [r.name, r.owed, r.state.tone])).toEqual([
      ["ana", 1400, "deposit"],
      ["bo", 750, "late"],
      ["cy", 300, "neutral"],
    ]);
    expect(l.owed[0].kind).toBe("Studio digitals");
    // Invoice 1126 is due Nov 15 (14 days after its date); Dec 2 is 17 days on.
    expect(l.owed[1].state.label).toBe("Invoice 1126 · 17 days late");
    expect(l.outstanding).toBe(2450);
    expect(l.paidLastMonth).toBe(400);
    expect(l.byMonth.map((r) => r.month)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(l.byMonth.map((r) => r.paid)).toEqual([400, 0, 0, 0, 400, -100]);
    // 2025's payment stays out of the year; a refund comes off its lead's type.
    expect(l.byKind).toEqual([
      { kind: "Commercial", paid: 400 },
      { kind: "Studio digitals", paid: 300 },
    ]);
  });
});
