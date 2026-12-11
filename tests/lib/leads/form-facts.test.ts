import { describe, expect, it } from "vitest";
import { formDateLabel, formFacts, writtenDate } from "@/lib/leads/form-facts";
import { lastMail, type LeadEvent } from "@/lib/leads/leads";

describe("formFacts", () => {
  it("reads the shoot a service page named, the date and the phone from Anayeli's form", () => {
    const f = formFacts({
      type: "session",
      detail: "Weddings",
      message: "Hi! We are getting married on September 25, 2027 in Hollister. You can text me at (831) 555-0142.",
    });
    expect(f).toEqual({ shoot: "Weddings", date: "2027-09-25", phone: "(831) 555-0142" });
    expect(formDateLabel(f.date!)).toBe("Sat, Sep 25, 2027");
  });

  it("names no shoot for the general form, and reads other date shapes or none", () => {
    expect(formFacts({ type: "portrait", detail: "", message: "Hello" })).toEqual({ shoot: undefined, date: undefined, phone: undefined });
    expect(writtenDate("Sep. 3rd 2027")).toBe("2027-09-03");
    expect(writtenDate("on 6/14/2027")).toBe("2027-06-14");
    expect(writtenDate("13/40/2027")).toBeUndefined();
  });
});

describe("lastMail", () => {
  const e = (kind: LeadEvent["kind"], at: string, note?: string): LeadEvent => ({ kind, at, note });
  it("is theirs after their form or mail, his with the subject after his reply", () => {
    expect(lastMail([e("inquiry", "1"), e("stage", "2")])).toEqual({ in: true, at: "1" });
    expect(lastMail([e("inquiry", "1"), e("replied", "2", "Your wedding")])).toEqual({ in: false, at: "2", note: "Your wedding" });
    expect(lastMail([e("replied", "2"), e("wrote", "3", "Re")])).toEqual({ in: true, at: "3" });
    expect(lastMail([e("stage", "1")])).toBeUndefined();
  });
});
