import { describe, expect, it, vi } from "vitest";
import { contractStep } from "@/lib/contracts/contract-lead";
import { readLead, writeLead } from "@/lib/leads/lead-store";
import { sealer } from "@/lib/seal";
import { applyLeadEvent } from "@/lib/leads/leads";
import { FakeKV, LEADS_KEY } from "../../backend/fakes";

/* A contract's step on its lead (`lib/contracts/contract-lead.ts`): the
   Contract paper and a timeline line, and never a throw, because the
   signature is already stored by the time this runs. */

const at = "2026-11-15T18:00:00.000Z";
const signed = { at, kind: "contract" as const, ref: "signed:c1" };

async function withLead() {
  const kv = new FakeKV();
  const s = (await sealer(LEADS_KEY))!;
  const id = await s.id("ana@example.com");
  await writeLead(
    kv as never,
    s,
    id,
    applyLeadEvent(null, "ana@example.com", { event: { at, kind: "inquiry", ref: "msg:1" }, name: "Ana" }),
  );
  return { kv, s, id };
}

describe("contractStep", () => {
  it("sets the paper and adds the event to the stored lead", async () => {
    const { kv, s, id } = await withLead();
    const lead = await contractStep(kv as never, s, id, "Signed", signed);
    expect(lead?.contract).toBe("Signed");
    const stored = await readLead(kv as never, s, id);
    expect(stored?.contract).toBe("Signed");
    expect(stored?.events.some((e) => e.kind === "contract" && e.ref === "signed:c1")).toBe(true);
  });

  it("is null for a lead that is not there", async () => {
    const { kv, s } = await withLead();
    expect(await contractStep(kv as never, s, "missing", "Sent", signed)).toBeNull();
  });

  it("is null, not a throw, when KV is down", async () => {
    const { kv, s, id } = await withLead();
    kv.broken = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(contractStep(kv as never, s, id, "Signed", signed)).resolves.toBeNull();
    expect(err).toHaveBeenCalledWith("contract lead", expect.stringContaining("KV is down"));
    err.mockRestore();
  });
});

describe("contractStep under KV's one-write-a-second", () => {
  it("reads again and writes once more when the first write is refused", async () => {
    const { kv, s, id } = await withLead();
    const put = kv.put.bind(kv);
    let refused = 0;
    kv.put = (async (...a: Parameters<typeof put>) => {
      if (!refused++) throw new Error("429 Too Many Requests");
      return put(...a);
    }) as typeof kv.put;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const lead = await contractStep(kv as never, s, id, "Signed", signed); // waits out LEAD_RETRY_MS for real
    expect(lead?.contract).toBe("Signed");
    expect((await readLead(kv as never, s, id))?.contract).toBe("Signed");
    expect(err).toHaveBeenCalledWith("contract lead, retrying", expect.stringContaining("429"));
    err.mockRestore();
  });
});

describe("shootTitle", () => {
  it("names the shoot from the contract's own lines, or nothing", async () => {
    const { shootTitle } = await import("@/lib/contracts/contract");
    const t = "1. Scope\nType of services: Portraits\nDate, time and location: Sunday, January 3, 2027, San Francisco\n";
    expect(shootTitle(t)).toBe("Portraits, Sunday, January 3.");
    expect(shootTitle("Type of services: Headshots\nDate, time and location: to be set, to be set")).toBe("Headshots.");
    expect(shootTitle("Type of services: to be set\nDate, time and location: Sunday, January 3, 2027")).toBeNull();
    expect(shootTitle("Image Usage License\n\nNo shoot lines here.")).toBeNull();
  });
});
