import { beforeEach, describe, expect, it, vi } from "vitest";
import { sealer } from "@/lib/seal";
import { FakeKV, LEADS_KEY } from "../fakes";

/* A hand change on the desk waits on Notion before it writes. A Stripe payment or Gmail reply that lands in that
   wait used to be overwritten by the copy the desk read first. The patch now folds onto a fresh read instead. */

const during = vi.hoisted(() => ({ run: async () => {}, calls: 0 }));
vi.mock("@/lib/leads/notion-lead", () => ({
  notionStage: vi.fn(async () => {
    during.calls++;
    await during.run();
    return "page-1";
  }),
  notionPaper: vi.fn(async () => {
    during.calls++;
    await during.run();
    return null;
  }),
}));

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
  });

  it("keeps a payment that lands while the stage is mirrored to Notion", async () => {
    const { kv, env, id } = await setup();
    const rev = (await readLead(kv as never, s, id))!.rev;
    during.run = async () => {
      await recordLead(env, email, { event: { at, kind: "payment", ref: "pi_1", amount: 500, note: "Deposit" } });
    };
    const out = await patchLead(kv as never, s, { id, stage: "Quoted", rev }, "notion-token");
    expect("lead" in out).toBe(true);
    const lead = (await readLead(kv as never, s, id))!;
    expect(lead.stage).toBe("Quoted");
    expect(lead.notion).toBe("page-1");
    expect(lead.events.map((e) => e.kind)).toEqual(expect.arrayContaining(["inquiry", "payment", "stage"]));
    expect(lead.events.find((e) => e.kind === "payment")?.amount).toBe(500);
  });

  it("keeps a Gmail reply's unread flag that lands during a contract mirror", async () => {
    const { kv, env, id } = await setup();
    await patchLead(kv as never, s, { id, seen: true }, undefined);
    expect((await readLead(kv as never, s, id))!.unread).toBe(false);
    during.run = async () => {
      await recordLead(env, email, { event: { at: "2026-12-02T10:00:00Z", kind: "wrote", ref: "msg:2", note: "Re: dates" } });
    };
    await patchLead(kv as never, s, { id, contract: "Sent" }, "notion-token");
    const lead = (await readLead(kv as never, s, id))!;
    expect(lead.contract).toBe("Sent");
    expect(lead.unread).toBe(true);
    expect(lead.events.some((e) => e.ref === "msg:2")).toBe(true);
  });

  it("still refuses a stale tab, and refuses a bad patch before Notion moves", async () => {
    const { kv, id } = await setup();
    const rev = (await readLead(kv as never, s, id))!.rev ?? 0;
    expect(await patchLead(kv as never, s, { id, stage: "Quoted", rev: rev + 5 }, "notion-token")).toMatchObject({ status: 409 });
    expect(await patchLead(kv as never, s, { id, stage: "Quoted", invoicePaid: { no: "9999", paid: true } }, "notion-token")).toMatchObject(
      {
        status: 404,
      },
    );
    expect(during.calls).toBe(0);
  });

  it("writes once when nothing came in meanwhile", async () => {
    const { kv, id } = await setup();
    const before = (await readLead(kv as never, s, id))!.rev ?? 0;
    await patchLead(kv as never, s, { id, notes: "Prefers mornings" }, undefined);
    const lead = (await readLead(kv as never, s, id))!;
    expect(lead.notes).toBe("Prefers mornings");
    expect(lead.rev).toBe(before + 1);
  });
});
