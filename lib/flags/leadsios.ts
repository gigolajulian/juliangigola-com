/* The Leads desk on iPhone (components/leads/lead-row.tsx, sheets.tsx): one row style, bottom sheets, Money as a tab, and with it the peek and swipes.
   On by default; building with NEXT_PUBLIC_LEADS_IOS=0 restores the earlier phone layout. The desktop layout never reads it.
   Local test: NEXT_PUBLIC_LEADS_IOS=0 in .env.local, then restart `next dev`. Tests flip it with vi.mock. */
export const LEADS_IOS = process.env.NEXT_PUBLIC_LEADS_IOS !== "0";
