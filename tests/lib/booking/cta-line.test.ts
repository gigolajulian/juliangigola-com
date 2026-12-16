import { expect, test } from "vitest";
import { SESSIONS } from "@/lib/booking/catalog";
import { depositFor } from "@/lib/leads/deposit-terms";
import { ctaLine } from "@/lib/booking/cta-line";

test("the portfolio bar's line is the cheapest priced session and its deposit", () => {
  const priced = Object.values(SESSIONS).filter((s) => s.slug !== "consultation" && s.from);
  const min = Math.min(...priced.map((s) => s.from!));
  const s = priced.find((x) => x.from === min)!;
  expect(ctaLine()).toBe(`From $${min.toLocaleString("en-US")}, $${depositFor(s.cal!.split("/")[1])} deposit`);
  expect(ctaLine()).toBe("From $300, $150 deposit");
});
