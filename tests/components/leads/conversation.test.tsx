import { afterEach, describe, expect, it, vi } from "vitest";
import { foldLines, threadOf, turnOf } from "@/components/leads/conversation";
import type { LeadEvent } from "@/lib/leads/leads";
import type { Enquiry } from "@/lib/leads/enquiry";

afterEach(() => vi.useRealTimers());

const ev = (at: string, kind: LeadEvent["kind"], extra: Partial<LeadEvent> = {}): LeadEvent => ({ at, kind, ...extra });

describe("threadOf", () => {
  const events = [
    ev("2026-12-09T08:03:00Z", "inquiry", { ref: "msg:1" }),
    ev("2026-12-09T08:04:00Z", "mail", { note: "New inquiry", mail: { to: "hello@", kind: "alert" } }),
    ev("2026-12-09T16:40:00Z", "replied", { ref: "g2", note: "Your wedding on September 25" }),
    ev("2026-12-10T13:12:00Z", "wrote", { ref: "g3", note: "Re: Your wedding" }),
    ev("2026-12-10T14:00:00Z", "stage", { note: "Replied" }),
  ];
  const message = { at: "2026-12-09T08:03:00Z", type: "Weddings", message: "We are getting married Sep 25, 2027." } as Enquiry;

  it("puts both sides in order, the words where the desk has them, the subject where not, and leaves the hello@ alert out", () => {
    const lines = threadOf("Anayeli Ruiz", events, [{ id: "g3", side: "them", at: Date.parse("2026-12-10T13:12:00Z"), text: "Does 8 hours include the rehearsal?" }], message);
    expect(lines.map((x) => [x.side, x.head, x.text, !!x.subjectOnly])).toEqual([
      ["them", "Anayeli · the form, Weddings", "We are getting married Sep 25, 2027.", false],
      ["me", "You", "Your wedding on September 25", true],
      ["them", "Anayeli", "Does 8 hours include the rehearsal?", false],
    ]);
  });

  it("keeps words whose timeline line rolled off", () => {
    const lines = threadOf("Ana", [], [{ id: "old", side: "me", at: 5, text: "Old reply" }]);
    expect(lines).toEqual([{ at: new Date(5).toISOString(), side: "me", head: "You", text: "Old reply" }]);
  });
});

describe("turnOf", () => {
  it("reads whose move it is from the last mail either way", () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-10T15:12:00Z") });
    expect(turnOf([ev("2026-12-10T13:12:00Z", "wrote")])).toEqual({ mine: true, text: "Your move · 2 h" });
    expect(turnOf([ev("2026-12-07T15:12:00Z", "replied"), ev("2026-12-08T15:12:00Z", "stage")])).toEqual({ mine: false, text: "Waiting on them · 3 d" });
    expect(turnOf([ev("2026-12-10T15:00:00Z", "stage")])).toBeNull();
  });
});

describe("foldLines", () => {
  const sub = (at: string, text: string, side: "them" | "me" = "me") => ({ at, side, head: "x", text, subjectOnly: true });
  it("folds back-to-back subject-only lines with the same subject, never lines with text", () => {
    const lines = [
      sub("2026-11-06T10:00:00Z", "Your wedding"),
      sub("2026-11-07T10:00:00Z", "Re: Your wedding", "them"),
      sub("2026-11-08T10:00:00Z", "Fwd: Your wedding"),
      { at: "2026-11-09T10:00:00Z", side: "them" as const, head: "x", text: "Your wedding" },
    ];
    expect(foldLines(lines).map((r) => r.length)).toEqual([3, 1]);
  });
  it("keeps different subjects apart", () => {
    expect(foldLines([sub("2026-11-06T10:00:00Z", "A"), sub("2026-11-07T10:00:00Z", "B")]).map((r) => r.length)).toEqual([1, 1]);
  });
});
