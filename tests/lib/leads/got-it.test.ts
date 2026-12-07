import { describe, expect, it } from "vitest";
import { gotItMail, sendGotIt } from "@/lib/leads/got-it";

/* The "got it" mail goes to whatever address the form was given, so it carries fixed text only: nothing the
   visitor typed, or the form would mail a stranger words of a spammer's choosing (audit 8, 2026-12-07). */

const SPAM = { name: "Win $500 at spam.example", email: "victim@example.com", detail: "Click spam.example", message: "Free money at spam.example now." };

describe("got-it mail", () => {
  it("opens on the label, is fixed text, and leaves out any reply time", () => {
    const m = gotItMail();
    expect(m.subject).toBe("Got your note");
    expect(m.html).not.toContain("cid:");
    expect(m.html.indexOf(">Got it<")).toBeGreaterThan(-1);
    expect(m.text).not.toMatch(/24 hours|within a day/);
    expect(m.text).toContain("Questions? Reply to this email.\n\nJulian Gigola");
  });

  it("never carries the typed name, details or note, in the subject, body or To name", async () => {
    const sent: { to: unknown; subject: string; html: string; text: string }[] = [];
    await sendGotIt({ send: async (m: never) => void sent.push(m) } as never, SPAM);
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent[0])).not.toContain("spam.example");
    expect(sent[0].to).toEqual({ email: "victim@example.com" });
  });
});
