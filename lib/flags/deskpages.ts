/* "Pages and work" in the Leads desk: the site editor beside a list of projects and pages (components/leads/pages-work.tsx).
   Off until Julian has looked: with it off, More > Pages and work still links to /admin and the desk draws no new nav entry.
   Local test: NEXT_PUBLIC_DESK_PAGES=1 in .env.local, then restart `next dev`. Tests flip it with vi.mock. */
export const DESK_PAGES = process.env.NEXT_PUBLIC_DESK_PAGES === "1";
