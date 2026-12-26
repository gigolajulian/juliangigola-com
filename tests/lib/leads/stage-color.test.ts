import { describe, expect, it } from "vitest";
import { STAGES, type LeadSummary, type Stage } from "@/lib/leads/leads";
import { carded, lateLeads, leadColor, stageColor, stageGroup } from "@/lib/leads/stage-color";

const NOW = Date.parse("2026-12-25T20:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3600e3).toISOString();
const l = (stage: Stage, o: Partial<LeadSummary> = {}) => ({ id: "a", email: "a@example.com", name: "Ana", stage, stageAt: ago(1), firstAt: ago(1), lastAt: ago(1), unread: false, ...o }) as LeadSummary;

describe("stage colors", () => {
  it("puts every stage but Lost in one of the five", () => {
    for (const s of STAGES) expect(!!stageGroup(s), s).toBe(s !== "Lost");
    expect(new Set(STAGES.map(stageColor)).size).toBe(6);
  });
  it("turns red once late, by the reply or by a bill", () => {
    const fine = leadColor(l("Inquiry"), NOW);
    expect(fine).toBe(stageColor("Inquiry"));
    expect(leadColor(l("Inquiry", { stageAt: ago(400) }), NOW)).not.toBe(fine);
    expect(leadColor(l("Shot"), NOW, true)).not.toBe(stageColor("Shot"));
  });
  it("counts an unpaid bill or a task past its day as late, not one due today or done", () => {
    const task = (lead: string, due?: string, doneAt?: string) => ({ lead, due, doneAt });
    const late = lateLeads([{ lead: "bill" }], [task("old", "2026-12-24"), task("today", "2026-12-25"), task("done", "2026-12-01", "2026-12-02"), task("open")], "2026-12-25");
    expect([...late].sort()).toEqual(["bill", "old"]);
  });
  it("gives no card to a lead that is lost, put aside, or delivered a month ago", () => {
    expect(carded(l("Delivered"), NOW)).toBe(true);
    expect(carded(l("Delivered", { stageAt: ago(31 * 24) }), NOW)).toBe(false);
    expect(carded(l("Quoted", { outcome: "lost" } as Partial<LeadSummary>), NOW)).toBe(false);
    expect(carded(l("Quoted", { archivedAt: ago(1) }), NOW)).toBe(false);
  });
});
