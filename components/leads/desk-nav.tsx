import * as React from "react";
import type { SearchableItem } from "@astryxdesign/core/Typeahead";
import { Layout, LayoutContent, LayoutHeader, VStack } from "@astryxdesign/core/Layout";
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { ExportDialog } from "@/components/desk/export-dialog";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Badge } from "@astryxdesign/core/Badge";
import { glyph } from "@/components/desk/chrome";
import { frostBar } from "@/components/leads/shared";
import { IconButton } from "@astryxdesign/core/IconButton";
import { DESK_PAGES } from "@/lib/flags/deskpages";
import { LEADS_IOS } from "@/lib/flags/leadsios";

/** Every page of the desk. */
const VIEWS = [
  "today",
  "todo",
  "leads",
  "new",
  "touch",
  "pitches",
  "calendar",
  "shoot",
  "money",
  "costs",
  "rates",
  "contracts",
  "invoices",
  "deposits",
  "licences",
  "aside",
  "mail",
  "contacts",
  "stats",
  "traffic",
  "seo",
  "hours",
  "templates",
  "gear",
  "device",
  "more",
  "proofs",
  "editing",
  "pages",
] as const;
export type View = (typeof VIEWS)[number];
/** A tab or command id that names a page of the desk. */
export const isView = (v: unknown): v is View => (VIEWS as readonly unknown[]).includes(v);
/** One nav item per group, each with an icon; a group with more than one page gets a tab row on top. */
export const SECTIONS: [View, string, [string, View][]][] = [
  ["todo", "To do", [["To do", "todo"]]],
  [
    "leads",
    "Leads",
    [
      ["Open", "leads"],
      ["Put aside", "aside"],
      ["Mail", "mail"],
      ["Contacts", "contacts"],
      ["Keep in touch", "touch"],
      ["Pitches", "pitches"],
    ],
  ],
  [
    "calendar",
    "Calendar",
    [
      ["Calendar", "calendar"],
      ["Hours", "hours"],
      ["Shoot day", "shoot"],
    ],
  ],
  [
    "money",
    "Money",
    [
      ["Stripe", "money"],
      ["Invoices", "invoices"],
      ["Deposits", "deposits"],
      ["Costs", "costs"],
      ["Licences", "licences"],
    ],
  ],
  [
    "rates",
    "Rates and contracts",
    [
      ["Rates", "rates"],
      ["Contracts", "contracts"],
    ],
  ],
  [
    "stats",
    "Numbers",
    [
      ["Stats", "stats"],
      ["Traffic", "traffic"],
      ["SEO", "seo"],
    ],
  ],
  [
    "templates",
    "Settings",
    [
      ["Templates", "templates"],
      ["Gear", "gear"],
      ["This device", "device"],
    ],
  ],
  ["proofs", "Proofs", [
      ["Galleries", "proofs"],
      ["Editing", "editing"],
    ]],
  // Only with lib/flags/deskpages.ts on (`sections()`).
  ["pages", "Pages and work", [["Pages and work", "pages"]]],
];
/** SECTIONS as the desk shows them: Pages and work only with its flag on. Read at render, so a test can flip the flag. */
const sections = () => SECTIONS.filter(([to]) => to !== "pages" || DESK_PAGES);
export const sectionOf = (v: View) => SECTIONS.find(([, , pages]) => pages.some(([, p]) => p === v));

export const HomeGlyph = glyph(<path d="M4 11l8-7 8 7v9h-5v-6h-6v6H4z" />);
export const InboxGlyph = glyph(
  <>
    <path d="M4 13l3-8h10l3 8v6H4z" />
    <path d="M4 13h5l1 2h4l1-2h5" />
  </>,
);
export const CalendarGlyph = glyph(
  <>
    <rect x="4" y="5" width="16" height="15" rx="2" />
    <path d="M4 10h16M9 3v4M15 3v4" />
  </>,
);
export const MoreGlyph = glyph(
  <>
    <circle cx="6" cy="12" r="1.2" />
    <circle cx="12" cy="12" r="1.2" />
    <circle cx="18" cy="12" r="1.2" />
  </>,
);
export const MoneyGlyph = glyph(
  <>
    <rect x="3" y="6" width="18" height="12" rx="2" />
    <circle cx="12" cy="12" r="2.5" />
  </>,
);
const TagGlyph = glyph(
  <>
    <path d="M4 4h8l8 8-8 8-8-8z" />
    <circle cx="8.5" cy="8.5" r="1.2" />
  </>,
);
export const PlusGlyph = glyph(<path d="M12 5v14M5 12h14" />);
const ChartGlyph = glyph(<path d="M4 20h16M7 16v-5M12 16V7M17 16v-8" />);
const DownloadGlyph = glyph(<path d="M12 4v11M7 10l5 5 5-5M5 20h14" />);
const GearGlyph = glyph(
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
  </>,
);
const PhotoGlyph = glyph(
  <>
    <rect x="4" y="5" width="16" height="14" rx="2" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="M20 16l-5-5-8 8" />
  </>,
);
const CameraGlyph = glyph(
  <>
    <path d="M4 8h3.5l1.5-2.5h6L16.5 8H20v11H4z" />
    <circle cx="12" cy="13" r="3.2" />
  </>,
);
export const FindGlyph = glyph(
  <>
    <circle cx="11" cy="11" r="6" />
    <path d="M20 20l-4.5-4.5" />
  </>,
);
const TickGlyph = glyph(
  <>
    <rect x="4" y="4" width="16" height="16" rx="4" />
    <path d="M8.5 12l2.5 2.5 4.5-5" />
  </>,
);
const SiteGlyph = glyph(
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 9h18M9 9v11" />
  </>,
);
const GLYPH: Partial<Record<View, React.ComponentType<React.SVGProps<SVGSVGElement>>>> = {
  proofs: PhotoGlyph,
  todo: TickGlyph,
  leads: InboxGlyph,
  calendar: CalendarGlyph,
  money: MoneyGlyph,
  rates: TagGlyph,
  stats: ChartGlyph,
  templates: GearGlyph,
  pages: SiteGlyph,
};
/** Out of the desk: the site editor. With the Pages and work flag on, the editor is a page of the desk instead. */
const LINKS: [string, string, React.ComponentType<React.SVGProps<SVGSVGElement>>][] = [["Pages and work", "/admin", SiteGlyph]];
const links = () => (DESK_PAGES ? [] : LINKS);

const shell = () => (window as { leadsShell?: { openDarkroom?: () => void } }).leadsShell;
// The app's preload sets the bridge before any page script runs and never changes it: nothing to subscribe to.
const noSubscribe = () => () => {};
/** Whether Photos shows: only inside the LEADS desktop app. False on the server and in the hydrating render, so they match. */
export const usePhotos = () =>
  React.useSyncExternalStore(
    noSubscribe,
    () => typeof shell()?.openDarkroom === "function",
    () => false,
  );
/** Photos is an action, not a page of the desk: it opens DARKROOM, and the page stays as it is. */
export const openPhotos = () => shell()?.openDarkroom?.();

export function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <Text type="code" size="xsm" color="secondary" weight="medium">
      {children}
    </Text>
  );
}

/* The side nav in the order of the work: what to do, what it earns, how it is set up. */
const NAV: [string, View[]][] = [
  ["Work", ["todo", "leads", "calendar", "proofs"]],
  ["Business", ["money", "rates", "stats"]],
  ["Setup", ["templates"]],
];
export const FIND_KEY = () => (/Mac|iPhone|iPad/.test(navigator.userAgent) ? "\u2318K" : "Ctrl K");
export type Found = SearchableItem<{ group: string; words?: string[]; note?: string }>;
export const PHOTOS_ID = "app:photos";
export const goItems = (photos = false): Found[] =>
  [["go:today", "Today"], ...sections().flatMap(([to, label]) => [[`go:${to}`, label], ...(photos && to === "proofs" ? [[PHOTOS_ID, "Photos"]] : [])])].map(
    ([id, label]) => ({ id, label, auxiliaryData: { group: "Go to" } }),
  );

export function Nav({ needs, view, go, find }: { needs: number | null; view: View; go: (v: View) => void; find: () => void }) {
  const [exporting, setExporting] = React.useState(false);
  const photos = usePhotos();
  return (
    <SideNav header={<SideNavHeading heading="Desk" subheading="juliangigola.com" />}>
      {exporting ? <ExportDialog isOpen onOpenChange={setExporting} /> : null}
      <SideNavSection title="Desk" isHeaderHidden>
        <SideNavItem label="New lead" icon={PlusGlyph} isSelected={view === "new"} onClick={() => go("new")} />
        <SideNavItem
          label="Search"
          icon={FindGlyph}
          onClick={find}
          endContent={
            <Text type="code" size="xsm" color="secondary">
              {FIND_KEY()}
            </Text>
          }
        />
      </SideNavSection>
      {NAV.map(([title, tos]) => (
        <SideNavSection key={title} title={title}>
          {title === "Work" ? (
            <SideNavItem label="Today" icon={HomeGlyph} isSelected={view === "today"} onClick={() => go("today")} />
          ) : null}
          {sections().filter(([to]) => tos.includes(to)).map(([to, label]) => (
            <SideNavItem
              key={to}
              label={label}
              icon={GLYPH[to]}
              isSelected={sectionOf(view)?.[0] === to}
              onClick={() => go(to)}
              endContent={
                to === "leads" ? (
                  <Text type="code" size="xsm">
                    {needs ?? "–"}
                  </Text>
                ) : undefined
              }
            />
          ))}
          {title === "Work" && photos ? <SideNavItem label="Photos" icon={CameraGlyph} onClick={() => openPhotos()} /> : null}
          {title === "Setup" ? <SideNavItem label="Export CSV" icon={DownloadGlyph} onClick={() => setExporting(true)} /> : null}
          {title === "Setup" && DESK_PAGES ? (
            <SideNavItem label="Pages and work" icon={SiteGlyph} isSelected={view === "pages"} onClick={() => go("pages")} />
          ) : null}
          {title === "Setup"
            ? links().map(([label, href, glyph]) => <SideNavItem key={label} label={label} icon={glyph} href={href} />)
            : null}
        </SideNavSection>
      ))}
    </SideNav>
  );
}

/** The phone's More tab: everything the side nav holds below the four tabs. */
export function More({ go, find, calendar }: { go: (v: View) => void; find: () => void; /** It has no tab of its own (the desk in color, with Mail on). */ calendar?: boolean }) {
  const [exporting, setExporting] = React.useState(false);
  const photos = usePhotos();
  return (
    <>
      {exporting ? <ExportDialog isOpen onOpenChange={setExporting} /> : null}
      <Layout
        height="fill"
        header={
          <LayoutHeader>
            <Heading level={1} weight="bold">
              More
            </Heading>
          </LayoutHeader>
        }
        content={
          <LayoutContent role="main" label="More" padding={4}>
            <VStack gap={5}>
              <List hasDividers>
                <ListItem
                  label="Jump or do"
                  description="Find a lead or page, add a task, start an invoice"
                  startContent={<Icon icon={FindGlyph} color="secondary" />}
                  onClick={find}
                />
                <ListItem label="New lead" startContent={<Icon icon={PlusGlyph} color="secondary" />} onClick={() => go("new")} />
                {SECTIONS.filter(([to]) => to !== "leads" && (calendar || to !== "calendar") && to !== "pages" && !(LEADS_IOS && to === "money")).map(([to, label]) => (
                  <ListItem key={to} label={label} startContent={<Icon icon={GLYPH[to]!} color="secondary" />} onClick={() => go(to)} />
                ))}
                {photos ? <ListItem label="Photos" startContent={<Icon icon={CameraGlyph} color="secondary" />} onClick={() => openPhotos()} /> : null}
                <ListItem label="Put aside" startContent={<Icon icon={InboxGlyph} color="secondary" />} onClick={() => go("aside")} />
                <ListItem
                  label="Export CSV"
                  description="Leads, payments, galleries and more"
                  startContent={<Icon icon={DownloadGlyph} color="secondary" />}
                  onClick={() => setExporting(true)}
                />
                {DESK_PAGES ? (
                  <ListItem label="Pages and work" startContent={<Icon icon={SiteGlyph} color="secondary" />} onClick={() => go("pages")} />
                ) : null}
              </List>
              {links().length ? (
                <VStack gap={1}>
                  <Eyebrow>ELSEWHERE</Eyebrow>
                  <List hasDividers>
                    {links().map(([label, href, glyph]) => (
                      <ListItem key={label} label={label} startContent={<Icon icon={glyph} color="secondary" />} href={href} />
                    ))}
                  </List>
                </VStack>
              ) : null}
            </VStack>
          </LayoutContent>
        }
      />
    </>
  );
}

/* The phone's tab bar. Astryx has no bottom bar, so each tab is a plain button: the whole cell is the
 * target (56px tall), a pill marks the tab that is on (not color alone), and Leads carries the count. */
const tabCell: React.CSSProperties = {
  flex: 1,
  minHeight: 56,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 2,
  background: "none",
  border: 0,
  padding: 0,
  cursor: "pointer",
  touchAction: "manipulation",
};
const tabPill = (on: boolean): React.CSSProperties => ({
  position: "relative",
  width: 60,
  height: 30,
  borderRadius: 15,
  display: "grid",
  placeItems: "center",
  background: on ? "color-mix(in oklch, var(--color-accent) 20%, transparent)" : "transparent",
});
const tabCount: React.CSSProperties = { position: "absolute", top: -4, insetInlineEnd: 2 };

export function TabBar({ view, go, needs, mail }: { view: View; go: (v: View) => void; needs: number | null; /** Mail in Calendar's place (the desk in color). */ mail?: boolean }) {
  const tabs: [string, React.ComponentType<React.SVGProps<SVGSVGElement>>, View][] = [
    ["Today", HomeGlyph, "today"],
    ["Leads", InboxGlyph, "leads"],
    mail ? ["Mail", MailGlyph, "mail"] : ["Calendar", CalendarGlyph, "calendar"],
    ...(LEADS_IOS ? [["Money", MoneyGlyph, "money"] as [string, React.ComponentType<React.SVGProps<SVGSVGElement>>, View]] : []),
    ["More", MoreGlyph, "more"],
  ];
  // The Leads tab stays on for its pages (Put aside, Mail, Contacts), Money for its own; More for all it opens.
  const has = (to: View) => tabs.some(([, , t]) => t === to);
  const section = sectionOf(view)?.[0];
  const lit = has(view) ? view : section && has(section) ? section : "more";
  return (
    <nav aria-label="Desk" style={{ display: "flex", paddingInline: 8, paddingBlockStart: 4 }}>
      {tabs.map(([label, glyph, to]) => {
        const on = to === lit;
        return (
          <button key={label} type="button" style={tabCell} aria-current={on ? "page" : undefined} onClick={() => go(to)}>
            <span style={tabPill(on)}>
              <Icon icon={glyph} size="md" color={on ? "accent" : "secondary"} />
              {to === "leads" && needs ? (
                <span style={tabCount}>
                  <Badge label={needs} variant="teal" />
                </span>
              ) : null}
            </span>
            <Text type="supporting" size="xsm" weight="medium" color={on ? "primary" : "secondary"}>
              {label}
            </Text>
          </button>
        );
      })}
    </nav>
  );
}

const MailGlyph = glyph(
  <>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M3 7l9 6 9-6" />
  </>,
);

/** The new look's menu (lib/flags/leadlook.ts), at every size but a phone: all that `Nav` reaches, as icons with their names in a tooltip. */
export function IconRail({
  needs,
  view,
  go,
  find,
  mail,
}: {
  needs: number | null;
  view: View;
  go: (v: View) => void;
  find: () => void;
  /** The reply desk is on. */
  mail: boolean;
}) {
  const [exporting, setExporting] = React.useState(false);
  const photos = usePhotos();
  const cell = (label: string, icon: React.ComponentType<React.SVGProps<SVGSVGElement>>, to: (() => void) | string, on = false, count?: number | null) => (
    <span key={label}>
      <IconButton
        label={count ? `${label}, ${count} on you` : label}
        tooltip={label}
        variant="ghost"
        icon={<Icon icon={icon} />}
        aria-current={on ? "page" : undefined}
        {...(typeof to === "string" ? { href: to } : { onClick: to })}
      />
      {count ? <b aria-hidden>{count}</b> : null}
    </span>
  );
  return (
    <nav aria-label="Desk" className="jgl-rail">
      {exporting ? <ExportDialog isOpen onOpenChange={setExporting} /> : null}
      {cell("New lead", PlusGlyph, () => go("new"), view === "new")}
      {cell("Search", FindGlyph, find)}
      {cell("Today", HomeGlyph, () => go("today"), view === "today")}
      {sections().map(([to, label]) => (
        <React.Fragment key={to}>
          {cell(label, GLYPH[to]!, () => go(to), sectionOf(view)?.[0] === to && view !== "mail", to === "leads" ? needs : undefined)}
          {to === "proofs" && photos ? cell("Photos", CameraGlyph, () => openPhotos()) : null}
          {to === "leads" && mail ? cell("Mail", MailGlyph, () => go("mail"), view === "mail") : null}
        </React.Fragment>
      ))}
      {cell("Export CSV", DownloadGlyph, () => setExporting(true))}
      {links().map(([label, href, icon]) => cell(label, icon, href))}
    </nav>
  );
}

/* The iPad's nav: the tab bar's cells stood on end, 84 wide, so the page keeps the width. */
const railCell: React.CSSProperties = { ...tabCell, flex: "none", width: 76, minHeight: 58, textDecoration: "none" };

export function Rail({ needs, view, go }: { needs: number | null; view: View; go: (v: View) => void }) {
  const photos = usePhotos();
  const face = (label: string, glyph: React.ComponentType<React.SVGProps<SVGSVGElement>>, on: boolean, count?: number) => (
    <>
      <span style={tabPill(on)}>
        <Icon icon={glyph} size="md" color={on ? "accent" : "secondary"} />
        {count ? (
          <span style={tabCount}>
            <Badge label={count} variant="teal" />
          </span>
        ) : null}
      </span>
      <Text type="supporting" size="xsm" weight="medium" color={on ? "primary" : "secondary"}>
        {label}
      </Text>
    </>
  );
  const items: [string, React.ComponentType<React.SVGProps<SVGSVGElement>>, View, boolean][] = [
    ["New", PlusGlyph, "new", view === "new"],
    ["Today", HomeGlyph, "today", view === "today"],
    ...sections().map(([to, label]): [string, React.ComponentType<React.SVGProps<SVGSVGElement>>, View, boolean] => [
      label,
      GLYPH[to]!,
      to,
      sectionOf(view)?.[0] === to,
    ]),
  ];
  return (
    <nav
      aria-label="Desk"
      style={{
        height: "100%",
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 4,
        paddingBlock: 12,
        /* the same panel as the phone bars and the desktop nav */ background: frostBar.background,
        backdropFilter: frostBar.backdropFilter,
        WebkitBackdropFilter: frostBar.WebkitBackdropFilter,
      }}
    >
      {items.map(([label, glyph, to, on]) => (
        <React.Fragment key={to}>
          <button type="button" style={railCell} aria-current={on ? "page" : undefined} onClick={() => go(to)}>
            {face(label, glyph, on, to === "leads" ? (needs ?? undefined) : undefined)}
          </button>
          {to === "proofs" && photos ? (
            <button type="button" style={railCell} onClick={() => openPhotos()}>
              {face("Photos", CameraGlyph, false)}
            </button>
          ) : null}
        </React.Fragment>
      ))}
      <span style={{ flex: 1 }} />
      {links().map(([label, href, glyph]) => (
        <a key={label} href={href} style={railCell} aria-label={label}>
          {face("Site", glyph, false)}
        </a>
      ))}
    </nav>
  );
}
