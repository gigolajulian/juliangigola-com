import { beforeEach, describe, expect, it, vi } from "vitest";
import { sealer } from "@/lib/seal";
import { FakeKV, LEADS_KEY } from "../fakes";

/* A hand change on the desk reads the lead, checks the patch, then reads it again right before the write. A Stripe
   payment or Gmail reply that lands between the two reads used to be overwritten by the copy the desk read first.
   The patch folds onto the fresh read instead. `during.run` lands that write just before the second read. */

const during = vi.hoisted(() => ({ run: async () => {}, calls: 0, reads: 0 }));
vi.mock("@/lib/leads/lead-store", async (actual) => {
  const real = await actual<typeof import("@/lib/leads/lead-store")>();
  return {
    ...real,
    openLead: async (...a: Parameters<typeof real.openLead>) => {
      if (during.reads++ > 0) {
        during.calls++;
        await during.run();
      }
      return real.openLead(...a);
    },
  };
});

const { patchLead } = await import("@/lib/leads/lead-patch");
const { readLead, recordLead } = await import("@/lib/leads/lead-store");

const s = (await sealer(LEADS_KEY))!;
const email = "ana@example.com";
const at = "2026-12-01T10:00:00Z";

async function setup() {
  const kv = new FakeKV();
  const env = { INBOX: kv as never, LEADS_KEY };
  await recordLead(env, email, { event: { at, kind: "inquiry", ref: "msg:1" }, name: "Ana" });
  const id = await s.id(email);
  return { kv, env, id };
}

describe("patchLead while a webhook writes", () => {
  beforeEach(() => {
    during.run = async () => {};
    during.calls = 0;
    during.reads = 0;
  });

  it("keeps a payment that lands between the two reads", async () => {
    const { kv, env, id } = await setup();
    const rev = (await readLead(kv as never, s, id))!.rev;
    during.reads = 0;
    during.run = async () => {
      await recordLead(env, email, { event: { at, kind: "payment", ref: "pi_1", amount: 500, note: "Deposit" } });
    };
    const out = await patchLead(kv as never, s, { id, stage: "Quoted", rev });
    expect("lead" in out).toBe(true);
    const lead = (await readLead(kv as never, s, id))!;
    expect(lead.stage).toBe("Quoted");
    expect(lead.events.map((e) => e.kind)).toEqual(expect.arrayContaining(["inquiry", "payment", "stage"]));
    expect(lead.events.find((e) => e.kind === "payment")?.amount).toBe(500);
  });

  it("keeps a Gmail reply's unread flag that lands between the two reads", async () => {
    const { kv, env, id } = await setup();
    await patchLead(kv as never, s, { id, seen: true });
    expect((await readLead(kv as never, s, id))!.unread).toBe(false);
    during.reads = 0;
    during.run = async () => {
      await recordLead(env, email, { event: { at: "2026-12-02T10:00:00Z", kind: "wrote", ref: "msg:2", note: "Re: dates" } });
    };
    await patchLead(kv as never, s, { id, contract: "Sent" });
    const lead = (await readLead(kv as never, s, id))!;
    expect(lead.contract).toBe("Sent");
    expect(lead.unread).toBe(true);
    expect(lead.events.some((e) => e.ref === "msg:2")).toBe(true);
  });

  it("still refuses a stale tab, and refuses a bad patch before the second read", async () => {
    const { kv, id } = await setup();
    const rev = (await readLead(kv as never, s, id))!.rev ?? 0;
    during.reads = -1;
    expect(await patchLead(kv as never, s, { id, stage: "Quoted", rev: rev + 5 })).toMatchObject({ status: 409 });
    expect(await patchLead(kv as never, s, { id, stage: "Quoted", invoicePaid: { no: "9999", paid: true } })).toMatchObject({
      status: 404,
    });
    expect(during.calls).toBe(0);
  });

  it("writes once when nothing came in meanwhile", async () => {
    const { kv, id } = await setup();
    const before = (await readLead(kv as never, s, id))!.rev ?? 0;
    await patchLead(kv as never, s, { id, notes: "Prefers mornings" });
    const lead = (await readLead(kv as never, s, id))!;
    expect(lead.notes).toBe("Prefers mornings");
    expect(lead.rev).toBe(before + 1);
  });
});
