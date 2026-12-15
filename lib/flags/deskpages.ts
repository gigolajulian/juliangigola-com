/* "Pages and work" in the Leads desk: the site editor beside a list of projects and pages (components/leads/pages-work.tsx).
   On since Julian looked at the mock (2026-12-14, "flip pages"). /admin stays as the fallback.
   To turn it off: NEXT_PUBLIC_DESK_PAGES=0 at build time; then More > Pages and work links to /admin again.
   Tests flip it with vi.mock. */
export const DESK_PAGES = process.env.NEXT_PUBLIC_DESK_PAGES !== "0";
