import { describe, expect, it } from "vitest";
import { parseBooking } from "@/lib/booking/engine";

const start = new Date(Date.now() + 7 * 864e5).toISOString();
const call = (over: Record<string, unknown>) =>
  parseBooking({ slug: "editorial", start, timeZone: "America/Los_Angeles", name: "QA Test", email: "qa@example.com", ...over }, true);

describe("parseBooking", () => {
  it("keeps a typed newline out of the name and phone, which reach mail headers", () => {
    const r = call({ name: "QA\r\nBcc: x@example.com", phone: "+1408\n555" });
    expect(r.ok && r.booking.name).toBe("QA Bcc: x@example.com");
    expect(r.ok && r.booking.phone).toBe("+1408 555");
  });

  it("refuses a name that is only control characters", () => {
    expect(call({ name: "\r\n\t" })).toEqual({ ok: false, reason: "Add your name." });
  });
});
