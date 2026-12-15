import type { Metadata, Viewport } from "next";
import { LeadsDesk } from "@/components/leads/desk";
import type { SiteLink } from "@/components/leads/desk";
import { LINKABLE } from "@/lib/work/work";
import { projectHref } from "@/lib/work/project-href";
import { BOOKING_PAGES, bookingHref } from "@/lib/booking/service-pages";
import { startupImages } from "@/lib/leads/leads-startup";
import { DESK_PAGES } from "@/lib/flags/deskpages";
import { pagesWorkList } from "@/lib/admin/pages-work";

/* ── the lead desk, on its own ────────────────────────────────────
 * A section of its own, hidden from search. The
 * same desk as the Leads tab in /admin, with no editor around it, so it
 * opens straight to the list and is what the installed app starts on.
 * Installable on its own (desktop Chrome, iPhone "Add to Home Screen"):
 * the manifest and icons in public/leads-app are linked from here only.
 * Out of the index three ways: this meta, the X-Robots-Tag header
 * (next.config.ts) and robots.txt's /admin rule. Nothing links here.
 * ─────────────────────────────────────────────────────────────── */

export const metadata: Metadata = {
  title: "LEADS",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
  manifest: "/admin/leads/manifest.webmanifest",
  // The app's own tile, not the site's black JG, in the desktop window and tab.
  icons: {
    icon: [{ url: "/leads-app/icon-192.png?v=2", sizes: "192x192", type: "image/png" }],
    apple: "/leads-app/apple-touch-icon.png?v=2",
  },
  appleWebApp: { capable: true, title: "LEADS", statusBarStyle: "black-translucent", startupImage: startupImages },
  // Next writes only `mobile-web-app-capable`; older iOS reads the Apple name.
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

// What the Ctrl K palette finds besides leads: every public project and page.
const SITE: SiteLink[] = [
  ...LINKABLE.map((p): SiteLink => ({ href: projectHref(p.slug), label: p.name, group: "Projects" })),
  ...[
    ["/", "Home"],
    ["/portfolio", "Portfolio"],
    ["/book", "Book a session"],
    ["/about", "About"],
    ["/contact", "Contact"],
    ...BOOKING_PAGES.map((p): [string, string] => [bookingHref(p), p.name]),
  ].map(([href, label]): SiteLink => ({ href, label, group: "Pages" })),
];

// The Astryx desk (components/leads/desk.tsx) since the original desk retired.
export default async function LeadsPage() {
  // Pages and work (flag off by default): the editor's data and the editor itself load only when it is on.
  let pagesWork;
  if (DESK_PAGES) {
    const [{ adminEditorProps }, { AdminEditor }] = await Promise.all([import("@/lib/admin/editor-props"), import("@/components/admin/editor")]);
    const props = adminEditorProps();
    pagesWork = { ...pagesWorkList(props), editor: <AdminEditor {...props} /> };
  }
  return (
    // `data-workbench`: no site footer; `data-lead-app`: no site header. Edge to edge: the Astryx shell lays out
    // its own header, nav and tab bar; only the iPhone notch is kept clear here (the tab bar pads the home bar itself).
    <div data-workbench data-lead-app className="w-full pt-[env(safe-area-inset-top)]">
      <LeadsDesk site={SITE} pagesWork={pagesWork} />
    </div>
  );
}
