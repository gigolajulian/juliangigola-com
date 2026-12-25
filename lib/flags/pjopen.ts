/* The project page's opening (Julian, 2026-12-22, "Build it, all seven"): the photo pulls into focus as the page opens, and
   the projects in lib/work/openers.ts open on a horizontal photo that fills the first screen, the title on it.
   Off by default: with it off the pages render as live. On for everyone where the build sets NEXT_PUBLIC_PJ_OPEN=1.
   A build flag and not a query: the opening is in the server's markup, so a tab cannot switch it before the first paint.
   To look at it on the site while it is off: /portfolio/<slug>/preview (noindex). */
export const PJ_OPEN = process.env.NEXT_PUBLIC_PJ_OPEN === "1";
