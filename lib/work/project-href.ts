/* Galleries that live on their booking page. The one list: next.config.ts makes their
   308s from it and app/sitemap.ts leaves them out. Linked straight there: through the
   redirect, the router's prefetch lost its RSC headers and logged a 404 on every homepage load (audit). */
export const MOVED: Record<string, string> = { headshots: "/headshots#work", graduation: "/graduation-photos#work" };

/** Where a project or gallery opens. */
export const projectHref = (slug?: string) => (slug && MOVED[slug]) || `/portfolio/${slug}`;

/** Galleries that stay up but are the same subject as a service page: canonical there, out of the sitemap. */
export const CANONICAL_TO: Record<string, string> = {
  weddings: "/weddings",
  coverart: "/music-photography/cover-art",
  events: "/event-photography",
};
