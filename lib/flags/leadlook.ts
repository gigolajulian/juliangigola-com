/* The Leads desk's new look: on a lead's page, where they came from and when they last wrote under the name, and where it stands
   over the page; one hover, pressed and selected fill for rows, cards and menus; skeletons that wait 150 ms, then fade in.
   Off by default: NEXT_PUBLIC_LEAD_LOOK=1 at build time turns it on.
   Local test: NEXT_PUBLIC_LEAD_LOOK=1 in .env.local, then restart `next dev`. Tests flip it with vi.mock. */
export const LEAD_LOOK = process.env.NEXT_PUBLIC_LEAD_LOOK === "1";
