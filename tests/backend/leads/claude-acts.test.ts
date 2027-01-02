import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeKV, LEADS_KEY } from "../fakes";
import { sealer, type Sealer } from "@/lib/seal";
import { openLead, writeLead } from "@/lib/leads/lead-store";
import { patchLead } from "@/lib/leads/lead-patch";
import { readLog } from "@/lib/leads/activity-log";
import { addNote, addReminder, addTask, setShootDate, setStage, undoLast } from "@/lib/leads/claude-acts";
import { newLink } from "@/lib/leads/ask-new";
import type { Lead } from "@/lib/leads/leads";

/* Changes Claude makes on a lead through the connector: through patchLead, logged as Claude's, and undo that never takes
   back Julian's own edit. Fake people only. */

const flag = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/flags/leadrules", () => ({
  get LEAD_RULES() {
    return flag.on;
  },
}));

const at = "2026-12-20T00:00:00.000Z";
const base = { email: "r@example.com", name: "Robin Vale", stage: "Replied", stageAt: at, firstAt: at, lastAt: at, unread: false, events: [] } as unknown as Lead;
let kv: FakeKV;
let s: Sealer;
let id: string;
const k = () => kv as never;
const read = async () => (await openLead(k(), s, id))!;
const ok = <T,>(r: T | { error: string; status: number }) => {
  if (r && typeof r === "object" && "error" in r) throw new Error(`refused: ${r.error}`);
  return r as T;
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-01T20:00:00Z"));
  flag.on = true;
  kv = new FakeKV();
  s = (await sealer(LEADS_KEY))!;
  id = await s.id(base.email);
  await writeLead(k(), s, id, base, null);
});
afterEach(() => vi.useRealTimers());

describe("set_stage", () => {
  it("moves the lead, logs the line as Claude's with what it changed, and undo puts it back", async () => {
    ok(await setStage(k(), s, id, "Quoted"));
    const l = await read();
    expect(l.stage).toBe("Quoted");
    const line = l.events.at(-1)!;
    expect(line).toMatchObject({ kind: "stage", note: "Quoted", by: "claude", undo: { was: { stage: "Replied" }, now: { stage: "Quoted" } } });
    expect(line.ref).toMatch(/^claude:/);
    ok(await undoLast(k(), s, id));
    const back = await read();
    expect([back.stage, back.stageAt]).toEqual(["Replied", at]);
    expect(back.events.at(-1)).toMatchObject({ kind: "edit", by: "claude", ref: `undo:${line.ref}`, note: "undid:stage:Quoted" });
  });

  it("refuses an unknown stage, the stage it is at, an unknown lead and a trashed one, and writes nothing", async () => {
    const puts = kv.puts.length;
    expect(await setStage(k(), s, id, "Booked")).toMatchObject({ status: 400 });
    expect(await setStage(k(), s, id, "Replied")).toMatchObject({ status: 409 });
    expect(await setStage(k(), s, "nope", "Quoted")).toMatchObject({ status: 404 });
    expect(await setStage(k(), s, "", "Quoted")).toMatchObject({ status: 400 });
    await writeLead(k(), s, id, { ...(await read()), trashedAt: at }, null);
    const trashed = kv.puts.length;
    expect(await setStage(k(), s, id, "Quoted")).toMatchObject({ status: 404 });
    expect(kv.puts.length).toBe(trashed);
    expect(trashed).toBe(puts + 1);
  });

  it("is held to the desk's rules: Confirmed asks for what it needs first", async () => {
    expect(await setStage(k(), s, id, "Confirmed")).toMatchObject({ status: 409, error: expect.stringMatching(/^Confirmed needs/) });
    expect((await read()).stage).toBe("Replied");
  });

  it("Lost under the rules is an outcome; undo takes the outcome back and logs it, so the job's replay sees it reopened", async () => {
    ok(await setStage(k(), s, id, "Lost"));
    expect((await read()).outcome).toBe("lost");
    ok(await undoLast(k(), s, id));
    const l = await read();
    expect([l.outcome, l.stage]).toEqual([undefined, "Replied"]);
    expect(l.events.slice(-2)).toMatchObject([{ kind: "outcome", note: "", by: "claude" }, { kind: "edit", note: "undid:outcome:lost" }]);
  });

  it("undo of a stage move logs the stage it put back, and puts back a left-the-booking mark the move cleared", async () => {
    const left = { at, slot: "2027-01-05T18:00:00.000Z", event: "portraits" };
    await writeLead(k(), s, id, { ...(await read()), abandoned: left } as unknown as Lead, null);
    ok(await setStage(k(), s, id, "Quoted"));
    expect((await read()).abandoned).toBeUndefined();
    ok(await undoLast(k(), s, id));
    const l = await read();
    expect(l.abandoned).toEqual(left);
    expect(l.events.slice(-2)).toMatchObject([{ kind: "stage", note: "Replied", by: "claude" }, { kind: "edit" }]);
  });

  it("undo is refused once Julian moved the stage himself, and his move stays", async () => {
    ok(await setStage(k(), s, id, "Quoted"));
    ok(await patchLead(k(), s, { id, stage: "Call booked" }));
    // Short values, so a failure names this line.
    const r = await undoLast(k(), s, id);
    expect("error" in r ? r.error : "undone").toContain("stage changed");
    expect((await read()).stage).toBe("Call booked");
  });
});

describe("set_shoot_date", () => {
  it("sets the date in Pacific words and undo clears it", async () => {
    ok(await setShootDate(k(), s, id, "2027-01-08", "15:00"));
    expect((await read()).shootOn).toBe("2027-01-08T15:00");
    expect((await read()).events.at(-1)).toMatchObject({ kind: "edit", note: "shoot date 2027-01-08T15:00", by: "claude" });
    ok(await undoLast(k(), s, id));
    expect((await read()).shootOn).toBeUndefined();
  });

  it("refuses bad dates and times, and far ones", async () => {
    for (const [d, t] of [["2027-02-30", undefined], ["2027-01-08", "25:00"], ["2027-01-08", "3pm"], ["Jan 8", undefined], [undefined, "15:00"], ["2031-01-08", undefined], ["2025-06-01", undefined]])
      expect(await setShootDate(k(), s, id, d, t)).toMatchObject({ status: 400 });
    expect((await read()).shootOn).toBeUndefined();
  });

  it("with the lead rules off, still sets the date, and no other rule turns on: Confirmed goes through as it does today", async () => {
    flag.on = false;
    ok(await setShootDate(k(), s, id, "2027-01-08", "15:00"));
    expect((await read()).shootOn).toBe("2027-01-08T15:00");
    expect(await setShootDate(k(), s, id, "2027-02-30", undefined)).toMatchObject({ status: 400 });
    ok(await setStage(k(), s, id, "Confirmed"));
    expect((await read()).stage).toBe("Confirmed");
    ok(await setStage(k(), s, id, "Lost"));
    expect([(await read()).stage, (await read()).outcome]).toEqual(["Lost", undefined]);
  });

  it("with the lead rules on, Confirmed no longer asks for the shoot date once it is set", async () => {
    ok(await setShootDate(k(), s, id, "2027-01-08", "15:00"));
    const r = await setStage(k(), s, id, "Confirmed");
    expect("error" in r ? r.error : "moved").not.toMatch(/shoot date/);
  });
});

describe("add_note", () => {
  it("adds a line to the end, and undo takes only that line off", async () => {
    await writeLead(k(), s, id, { ...(await read()), notes: "Met at the fair" }, null);
    ok(await addNote(k(), s, id, "wants film look"));
    expect((await read()).notes).toBe("Met at the fair\nwants film look");
    expect((await read()).events.at(-1)).toMatchObject({ kind: "edit", note: "note added", by: "claude", undo: { note: "wants film look" } });
    ok(await undoLast(k(), s, id));
    expect((await read()).notes).toBe("Met at the fair");
  });

  it("undo is refused once Julian wrote in the notes after it, and his words stay", async () => {
    ok(await addNote(k(), s, id, "wants film look"));
    ok(await patchLead(k(), s, { id, notes: "wants film look\nand a second look" }));
    expect(await undoLast(k(), s, id)).toMatchObject({ status: 409 });
    expect((await read()).notes).toBe("wants film look\nand a second look");
  });

  it("a long note still reaches the activity log (its undo stays out of the master log's metadata)", async () => {
    ok(await addNote(k(), s, id, "é".repeat(500)));
    expect((await readLog(k(), s, id)).at(-1)).toMatchObject({ kind: "edit", note: "note added", by: "claude" });
    // Cloudflare refuses KV metadata over 1024 bytes; the fake doesn't, so measure it.
    const big = [...kv.data].filter(([key]) => key.startsWith("logm:")).map(([, e]) => new TextEncoder().encode(JSON.stringify(e.metadata)).length);
    expect(Math.max(...big)).toBeLessThanOrEqual(1024);
  });

  it("refuses empty and long notes, and notes that would pass the cap", async () => {
    expect(await addNote(k(), s, id, "  ")).toMatchObject({ status: 400 });
    expect(await addNote(k(), s, id, "x".repeat(501))).toMatchObject({ status: 400 });
    await writeLead(k(), s, id, { ...(await read()), notes: "y".repeat(4800) }, null);
    expect(await addNote(k(), s, id, "x".repeat(300))).toMatchObject({ status: 400 });
  });

  it("a write that lands between the reads is not folded over: refused, his edit kept", async () => {
    const get = kv.get.bind(kv);
    let n = 0;
    vi.spyOn(kv, "get").mockImplementation(async (key: string, type?: string) => {
      // The first read is Claude's own; Julian saves from the desk before patchLead reads.
      if (key.startsWith("lead:") && ++n === 2) await writeLead(k(), s, id, { ...(await openLead({ get } as never, s, id))!, notes: "his" }, null);
      return get(key, type);
    });
    expect(await addNote(k(), s, id, "claude's")).toMatchObject({ status: 409 });
    vi.restoreAllMocks();
    expect((await read()).notes).toBe("his");
  });
});

describe("add_task", () => {
  it("adds a task with a due day, and undo takes that task off", async () => {
    ok(await addTask(k(), s, id, "Send the mood board", "2027-01-05"));
    const t = (await read()).tasks!;
    expect(t).toMatchObject([{ text: "Send the mood board", due: "2027-01-05" }]);
    expect((await read()).events.at(-1)).toMatchObject({ kind: "edit", note: "task added: Send the mood board", by: "claude", undo: { task: t[0] } });
    ok(await undoLast(k(), s, id));
    expect((await read()).tasks).toBeUndefined();
  });

  it("refuses bad due days and long words; undo is refused once the task was ticked", async () => {
    expect(await addTask(k(), s, id, "x", "Friday")).toMatchObject({ status: 400 });
    expect(await addTask(k(), s, id, "x", "2027-02-30")).toMatchObject({ status: 400 });
    expect(await addTask(k(), s, id, "x".repeat(81))).toMatchObject({ status: 400 });
    ok(await addTask(k(), s, id, "Call back"));
    const [t] = (await read()).tasks!;
    ok(await patchLead(k(), s, { id, tasks: [{ ...t, doneAt: at }] }));
    expect(await undoLast(k(), s, id)).toMatchObject({ status: 409 });
    expect((await read()).tasks).toHaveLength(1);
  });

  it("undo is refused once Julian rewrote the task, and his words stay", async () => {
    ok(await addTask(k(), s, id, "Send contract"));
    const [t] = (await read()).tasks!;
    ok(await patchLead(k(), s, { id, tasks: [{ ...t, text: "Send the signed contract" }] }));
    expect(await undoLast(k(), s, id)).toMatchObject({ status: 409 });
    expect((await read()).tasks!.map((x) => x.text)).toEqual(["Send the signed contract"]);
  });
});

describe("add_reminder", () => {
  it("reads the time as Pacific and stores the exact instant", async () => {
    ok(await addReminder(k(), s, id, "2027-01-08T15:00", "Call about looks"));
    expect((await read()).remind).toEqual({ at: "2027-01-08T23:00:00.000Z", text: "Call about looks" });
    ok(await undoLast(k(), s, id));
    expect((await read()).remind).toBeUndefined();
  });

  it("leaves one still ahead alone, and refuses past, bad and long ones", async () => {
    await writeLead(k(), s, id, { ...(await read()), remind: { at: "2027-01-03T18:00:00.000Z", text: "his" } }, null);
    expect(await addReminder(k(), s, id, "2027-01-08T15:00", "")).toMatchObject({ status: 409 });
    expect((await read()).remind!.text).toBe("his");
    for (const a of ["2026-12-31T15:00", "2027-01-08", "2027-01-08T3pm", "2027-02-30T10:00"]) expect(await addReminder(k(), s, id, a, "")).toMatchObject({ status: 400 });
    expect(await addReminder(k(), s, id, "2027-01-09T10:00", "x".repeat(29))).toMatchObject({ status: 400 });
  });
});

describe("undo_last", () => {
  it("steps back one change at a time, then says there is none", async () => {
    ok(await addNote(k(), s, id, "first"));
    ok(await addTask(k(), s, id, "second"));
    ok(await undoLast(k(), s, id));
    expect([(await read()).notes, (await read()).tasks]).toEqual(["first", undefined]);
    ok(await undoLast(k(), s, id));
    expect((await read()).notes).toBeUndefined();
    expect(await undoLast(k(), s, id)).toMatchObject({ status: 404 });
  });

  it("never touches Julian's own change: with none of Claude's there is nothing to undo", async () => {
    ok(await patchLead(k(), s, { id, stage: "Quoted" }));
    expect(await undoLast(k(), s, id)).toMatchObject({ status: 404 });
    expect((await read()).stage).toBe("Quoted");
  });

  it("stops at a deposit link it can't take back, and never skips past it to an older change", async () => {
    ok(await addNote(k(), s, id, "older"));
    await writeLead(k(), s, id, { ...(await read()), quotes: [{ no: "Q1", at, date: "2026-12-20", lines: [{ desc: "Portraits", qty: 1, rate: 600 }], paid: 0 }] } as unknown as Lead, null);
    ok(await newLink(k(), s, id, {}));
    expect(await undoLast(k(), s, id)).toMatchObject({ status: 409, error: expect.stringContaining("deposit link made by Claude") });
    expect((await read()).notes).toBe("older");
  });
});
