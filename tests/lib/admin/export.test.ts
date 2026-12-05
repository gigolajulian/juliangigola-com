import { describe, expect, it, vi } from "vitest";

/* The admin CSV export: picked sets only, dates from `since`, formulas defused, several sets in one zip. 2026-12-04. */

vi.mock("../../../lib/leads/activity-log", async (actual) => ({
  ...(await actual<typeof import("../../../lib/leads/activity-log")>()),
  readMaster: async () => [
    {
      lead: "L1",
      email: "a@x.com",
      name: "Ann",
      event: { at: "2026-12-01T10:00:00Z", kind: "payment", amount: 50, note: "=HYPERLINK(1)", ref: "hand:1" },
    },
    { lead: "L1", email: "a@x.com", name: "Ann", event: { at: "2026-12-02T10:00:00Z", kind: "payment", amount: -50, ref: "undo:hand:1" } },
    { lead: "L1", email: "a@x.com", name: "Ann", event: { at: "2026-11-01T10:00:00Z", kind: "payment", amount: 300, ref: "pi_1" } },
    { lead: "L1", email: "a@x.com", name: "Ann", event: { at: "2026-12-01T11:00:00Z", kind: "mail" } },
  ],
}));
vi.mock("../../../lib/leads/lead-store", async (actual) => ({
  ...(await actual<typeof import("../../../lib/leads/lead-store")>()),
  everyLead: async () => [
    {
      id: "L1",
      email: "a@x.com",
      name: "Ann",
      firstAt: "2026-11-01",
      lastAt: "2026-12-02",
      events: [],
      tasks: [{ id: "t", text: "Edit set", due: "2026-12-10" }],
    },
    { id: "L2", email: "t@x.com", name: "Gone", firstAt: "2026-11-01", lastAt: "2026-12-02", events: [], trashedAt: "2026-12-03" },
  ],
}));
const { exportFiles, zipOf } = await import("../../../lib/admin/export");
const src = { kv: {} as never, s: {} as never };
const text = async (b: unknown) => (typeof b === "string" ? b : new TextDecoder().decode(b as Uint8Array));

describe("export", () => {
  it("payments: by hand and its undo net to nothing, formulas defused, other kinds left out", async () => {
    const f = await exportFiles(src, ["payments"]);
    const csv = await text(f.body);
    expect(f.name).toMatch(/^payments-.*\.csv$/);
    expect(csv).toContain(`'=HYPERLINK(1)`);
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(4);
    expect(csv).not.toContain(",mail,");
  });

  it("since leaves out older rows", async () => {
    const csv = await text((await exportFiles(src, ["payments"], "2026-12-01")).body);
    expect(csv).not.toContain("pi_1");
    expect(csv).toContain("undo:hand:1");
  });

  it("tasks skip trashed leads", async () => {
    const csv = await text((await exportFiles(src, ["tasks"])).body);
    expect(csv).toContain("Edit set");
    expect(csv).not.toContain("Gone");
  });

  it("two sets come back as one zip holding both files", async () => {
    const f = await exportFiles(src, ["payments", "tasks"], undefined, "2026-12-04");
    const bytes = f.body as Uint8Array;
    expect(f.type).toBe("application/zip");
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const all = new TextDecoder().decode(bytes);
    expect(all).toContain("payments-2026-12-04.csv");
    expect(all).toContain("tasks-2026-12-04.csv");
    expect(all).toContain("Edit set");
  });

  it("zipOf sizes the archive exactly", () => {
    const z = zipOf([{ name: "a.csv", text: "x\r\n" }]);
    // End of central directory: one entry.
    const end = z.length - 22;
    expect([...z.slice(end, end + 4)]).toEqual([0x50, 0x4b, 0x05, 0x06]);
    expect(z[end + 10]).toBe(1);
  });
});
