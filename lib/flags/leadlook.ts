/* The Leads desk's new look: an icon rail, Today as one list by time with the picked lead beside it, the lead as a summary, the deal
   and the conversation with the rest folded under them, a contract that is sent only after their yes (the server refuses too), and a
   plainer board. One hover, pressed and selected fill for rows, cards and menus; skeletons that wait 150 ms, then fade in.
   Off by default: NEXT_PUBLIC_LEAD_LOOK=1 at build time turns it on.
   Local test: NEXT_PUBLIC_LEAD_LOOK=1 in .env.local, then restart `next dev`. Tests flip it with vi.mock. */
export const LEAD_LOOK = process.env.NEXT_PUBLIC_LEAD_LOOK === "1";
