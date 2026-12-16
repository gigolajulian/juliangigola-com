import { describe, expect, it } from "vitest";
import { parseBooking } from "@/lib/booking/engine";
import { fromMetadata, intentForm } from "@/lib/booking/deposit";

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

  it("keeps the first-touch bucket and drops anything else", () => {
    expect(call({ source: "ig" }).ok && (call({ source: "ig" }) as { booking: { source?: string } }).booking.source).toBe("ig");
    for (const source of ["Instagram", "facebook", "", 3, null]) expect((call({ source }) as { booking: { source?: string } }).booking.source).toBeUndefined();
  });

  it("carries the source through a deposit intent's metadata and back", () => {
    const paid = parseBooking({ slug: "portraits", start, timeZone: "America/Los_Angeles", name: "QA Test", email: "qa@example.com", source: "site" });
    if (!paid.ok) throw new Error(paid.reason);
    const form = intentForm(paid.booking, "h", "t");
    expect(form["metadata[source]"]).toBe("site");
    const meta = Object.fromEntries(Object.entries(form).flatMap(([k, v]) => (k.startsWith("metadata[") ? [[k.slice(9, -1), v]] : [])));
    const back = fromMetadata(meta);
    expect(back.ok && back.booking.source).toBe("site");
    // No source, no metadata key.
    const plain = parseBooking({ slug: "portraits", start, timeZone: "America/Los_Angeles", name: "QA Test", email: "qa@example.com" });
    expect(plain.ok && "metadata[source]" in intentForm(plain.booking)).toBe(false);
  });
});
