import { describe, expect, it } from "vitest";
import { QUOTE_MAX, gotItMail, quote } from "@/lib/leads/got-it";

const Q = { name: "Maya Rossi", email: "m@example.com", detail: "March 2027 · Studio", message: "A spring lookbook." };

describe("got-it mail", () => {
  it("opens on the label, greets by first name, quotes the note and leaves out any reply time", () => {
    const m = gotItMail(Q);
    expect(m.subject).toBe("Got your note, Maya");
    expect(m.html).not.toContain("cid:");
    expect(m.html.indexOf(">Got it<")).toBeGreaterThan(-1);
    expect(m.text).toContain("Details: March 2027 · Studio\nYour note: A spring lookbook.");
    expect(m.text).not.toMatch(/24 hours|within a day/);
    expect(m.text).toContain("Questions? Reply to this email.\n\nJulian Gigola");
  });

  it("escapes what the visitor typed", () => {
    expect(gotItMail({ ...Q, message: "<b>hi</b>" }).html).not.toContain("<b>hi</b>");
  });

  it("cuts a long note near 300 characters, on a word", () => {
    const q = quote("word ".repeat(200));
    expect(q.length).toBeLessThanOrEqual(QUOTE_MAX + 1);
    expect(q.endsWith("word…")).toBe(true);
    expect(quote("short")).toBe("short");
  });
});
