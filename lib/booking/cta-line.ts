import { SESSIONS } from "@/lib/booking/catalog";
import { depositFor } from "@/lib/leads/deposit-terms";

/** The price line of the portfolio's book bar, "From $300, $150 deposit": the cheapest priced session in the catalog (the
    call and any session with no price set are out) and its deposit, found the way /book's cards find it (components/booking/packages.tsx). */
export function ctaLine(): string {
  const cheapest = Object.values(SESSIONS)
    .filter((s) => s.slug !== "consultation" && s.from)
    .sort((a, b) => a.from! - b.from!)[0];
  if (!cheapest) return "";
  const deposit = cheapest.paid ? `, $${depositFor(cheapest.cal?.split("/")[1] ?? "")} deposit` : "";
  return `From $${cheapest.from!.toLocaleString("en-US")}${deposit}`;
}
