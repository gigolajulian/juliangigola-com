import { describe, expect, it } from "vitest";
import { sendWords } from "@/components/leads/compose";
import { lineOf, markOf, type MailState } from "@/components/leads/mail-state";

describe("the send answer, in his words", () => {
  it("only a 200 with status sent counts as sent", () => {
    expect(sendWords(200, { status: "sent" }).sent).toBe(true);
    expect(sendWords(200, {}).sent).toBe(false);
  });
  it("unknown, edited, gone and refused never read as sent", () => {
    expect(sendWords(202, { status: "unknown" })).toMatchObject({ sent: false, say: expect.stringContaining("Nothing is sent twice") });
    expect(sendWords(409, { status: "edited" }).say).toContain("Changed in Gmail");
    expect(sendWords(409, { status: "gone" }).say).toContain("gone from Gmail");
    expect(sendWords(403, { error: "Only Julian's own sign-in can send." }).say).toContain("Only Julian");
  });
});

describe("the mark and the line", () => {
  const base: MailState = { track: "a".repeat(24), state: "delivered", at: "2026-12-04T05:30:00Z" };
  it("bounced beats clicked beats opened; nothing yet draws nothing", () => {
    expect(markOf(undefined)).toBe(null);
    expect(markOf(base)).toBe(null);
    expect(markOf({ ...base, opened: base.at })).toBe("opened");
    expect(markOf({ ...base, opened: base.at, clicked: base.at })).toBe("clicked");
    expect(markOf({ ...base, state: "bounced", clicked: base.at })).toBe("bounced");
  });
  it("an open always says likely", () => {
    expect(lineOf({ ...base, opened: base.at })).toMatch(/^Opened .* · likely$/);
    expect(lineOf({ ...base, state: "bounced" })).toContain("Bounced");
    expect(lineOf(base)).toMatch(/^Delivered /);
  });
});
