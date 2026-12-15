import type { SessionSlug } from "@/lib/booking/catalog";

/** A /book card's own photograph and crop (an object-position) where the calendar's is not the one (Julian's picks, mock B).
    Shared by the package cards and the mini cards, so a mini shows its session's frame. */
export const PK_PHOTO: Partial<Record<SessionSlug, [string, string]>> = {
  portraits: ["/work/channel-orange/05.jpg", "50% 12%"],
  graduation: ["/work/graduation/03.jpg", "50% 25%"],
  "model-test": ["/work/sonder/05.jpg", "72% 50%"],
};
