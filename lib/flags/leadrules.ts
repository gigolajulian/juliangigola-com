/* The Leads desk's rules: a move to Confirmed asks for a shoot date and a paid deposit, a contract waits for a yes to the quote,
   a quote snoozed "until they reply" comes back when they have not, and a lead ends with who said no, at the stage it stalled.
   Off by default: NEXT_PUBLIC_LEAD_RULES=1 at build time turns on the new controls and refusals. A yes or an outcome already
   stored is read either way, so turning it off never brings a closed lead back.
   Local test: NEXT_PUBLIC_LEAD_RULES=1 in .env.local, then restart `next dev`. Tests flip it with vi.mock. */
export const LEAD_RULES = process.env.NEXT_PUBLIC_LEAD_RULES === "1";
