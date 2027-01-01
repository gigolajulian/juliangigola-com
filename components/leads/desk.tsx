"use client";

/* ── the lead desk on Astryx ─────────────────────────────────────
 * Served at /admin/leads only, so Astryx's CSS never reaches the site.
 *
 * Home is the table-filter shape: Your move, This week, Waiting on them,
 * with the open lead beside the list when wide. Phone (≤760) gets a tab
 * bar, mid (<1180) a stacked header; under 1280 the side nav is an icon rail. The lead page is
 * its own Astryx layout (components/leads/lead.tsx).
 * ─────────────────────────────────────────────────────────────── */

import "@astryxdesign/core/astryx.css";
import { createSwipe } from "@astryxdesign/core/Swipe";
import "@astryxdesign/theme-neutral/theme.css";
import * as React from "react";
import { defineTheme, Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { CommandPalette } from "@astryxdesign/core/CommandPalette";
import { createStaticSource } from "@astryxdesign/core/Typeahead";
import { Layout, LayoutContent, LayoutPanel, HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Daylit, Meta, PageHead, SectionTabs } from "@/components/leads/page-head";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { LEADS_IOS } from "@/lib/flags/leadsios";
import { deskCalOn } from "@/lib/flags/deskcal";
import { LockedGate } from "@/components/desk/sign-in";
import { MailDot } from "@/components/leads/mail-state";
import { LeadDesk, type LeadAsk } from "@/components/leads/lead";
import { FROST_ROOM, frostBar, GLASS, setUnreadBadge, WIN_CSS } from "@/components/leads/shared";
import { deskCall, groupAt, inFilter, type Group, isSetAside, isSnoozed, matches, nextDate, now, sendLeadPatch, stageLabel, stageWord, ymdPT, type Size } from "@/lib/leads/lead-desk";
import { loadErrorText, LOCKED } from "@/lib/admin/admin-call";
import { errorText } from "@/lib/utils";
import { useSiteThemeRead } from "@/lib/site-theme";
import type { Template } from "@/lib/leads/lead-crm";
import { localGet, localSet, sessionSet } from "@/lib/storage";
import { dealOf, isClosed, isStage, leadIdOf, leadStoreKey, leadSummary, listStage, shootTag, type Lead, type LeadPatch, type LeadSummary, type Stage } from "@/lib/leads/leads";
import { TodayDesk, useDue } from "@/components/leads/today";
import { useWaiting } from "@/components/leads/waiting";
import { DeskToast, DONE_DAYS, KEYS_CSS, saidLine, usePutOff, type Sel } from "@/components/leads/triage";
import { FindInput, useFinder } from "@/components/leads/finder";
import { LEAD_KEYS } from "@/lib/flags/leadkeys";
import { LEAD_LOOK } from "@/lib/flags/leadlook";
import { keyTaken } from "@/lib/leads/lead-keys";
import { EdgeBack, isStandalone, STILL_CSS, swipeBackOn, useLeadHistory } from "@/components/leads/swipe-back";
import { PullRefresh, RefreshButton, RefreshContext, RefreshNote, refreshLine, type Refresh } from "@/components/leads/pull-refresh";
import { SkeletonText, WAIT_CSS } from "@/components/leads/skeletons";
import { EmptyLine, FailedRetry, LoadingRows } from "@/components/leads/states";
import { NewLeadDesk } from "@/components/leads/new-lead";
import { BoardDesk, BoardLook } from "@/components/leads/board";
import { LOOK_CSS, Pill } from "@/components/leads/look";
import { COLOR_CSS, ColorBoard, CoversDesk, shrink, tabColor, useColorMotion } from "@/components/leads/color";
import { carded, lateLeads, type StageGroup } from "@/lib/leads/stage-color";
import { deskColorOn, setDeskColor } from "@/lib/flags/deskcolor";
import { daylightOn, setDaylight } from "@/lib/flags/daylight";
import { DAYLIGHT_CSS, DayNav, useFeed } from "@/components/leads/daylight";
import { DayLeads } from "@/components/leads/daylight-leads";
import { LEFT } from "@/components/leads/desk-calendar/page";
import { UnsavedProvider, useHeld, useUnsavedDesk } from "@/components/leads/unsaved";
import { YourMove } from "@/components/leads/your-move";
import { StageRulesCtx } from "@/components/leads/stage-box";
import { StageRulesPanel, useStageRules } from "@/components/leads/stage-rules";
import { ALL_RULES, stageRulesOn } from "@/lib/leads/deal-rules";
import { CalendarDesk } from "@/components/leads/calendar";
import { MoneyDesk } from "@/components/leads/money";
import { ASIDE, AsideDesk, LicencesDesk } from "@/components/leads/lists";
import { About, joinParts, Age, Next } from "@/components/leads/row";
import { iosPhone, LeadRow, SwipeCtx } from "@/components/leads/lead-row";
import { LeadSheets, type SheetReq } from "@/components/leads/sheets";
import { PeekCtx, type PeekAct } from "@/components/leads/peek";
import { InvoicesDesk } from "@/components/leads/invoices";
import { AsksDesk } from "@/components/leads/asks-desk";
import { ContactsDesk } from "@/components/leads/contacts";
import { LINE_CSS, OwnToast } from "@/components/leads/own";
import { TodoDesk } from "@/components/leads/todo";
import { PitchesDesk, TouchDesk } from "@/components/leads/outreach";
import { EditingDesk, ShootDesk } from "@/components/leads/shoot";
import { ContractsDesk } from "@/components/leads/contracts";
import { CostsDesk, GearDesk } from "@/components/leads/paperwork";
import { RatesDesk } from "@/components/leads/rates";
import type { Contact } from "@/lib/leads/reply/contacts";
import { draftFor, MailDesk, waiting, type DeskMail } from "@/components/leads/reply";
import { PanelDesk, StatsDesk } from "@/components/leads/numbers";
import { DeviceDesk, HoursDesk, TemplatesDesk } from "@/components/leads/setup-panels";
import { DmSuggestions } from "@/components/leads/dm-suggestions";
import { type Filter } from "@/lib/leads/lead-desk";
import { ProofsDesk } from "@/components/proofs/desk";
import { PagesDesk, type PagesWorkData } from "@/components/leads/pages-work";
import {
  FIND_KEY,
  FindGlyph,
  goItems,
  IconRail,
  isView,
  Nav,
  openPhotos,
  PHOTOS_ID,
  More,
  PlusGlyph,
  Rail,
  sectionOf,
  TabBar,
  usePhotos,
  type Found,
  type View,
} from "@/components/leads/desk-nav";
import { sessionIso, sessionLabel } from "@/lib/leads/shoot-day";
import { OpenLeadPanel } from "@/components/leads/lead-panel";
import { DAY_MS, pacificFormat } from "@/lib/time-zone";


/* One fill per state, for rows, cards and menus (lib/flags/leadlook.ts): color only, 120 ms. KEYS_CSS (triage.tsx) has the same three.
   Set on those parts and not on the theme, so a button, a switch and a pressed toggle keep theirs. */
const ink = (pct: number, on = "transparent") => `color-mix(in oklab, var(--color-text-primary) ${pct}%, ${on})`;
const STATES = {
  "--color-overlay-hover": ink(3),
  "--color-overlay-pressed": ink(6),
  "--duration-fast-min": "120ms",
  "--duration-fast": "120ms",
  "--duration-exit": "120ms",
};
const FADE = { transitionProperty: "background-color", transitionDuration: "120ms" };
const SELECTED = { backgroundColor: "color-mix(in oklab, var(--color-accent) 8%, transparent)" };
const LOOK = {
  // A row's teal and red words are a step darker in light: at the theme's own, a hovered, pressed or selected row took them under 4.5:1.
  item: {
    base: {
      ...STATES,
      "--color-text-accent": "light-dark(oklch(0.45 0.09 195), oklch(0.72 0.095 195))",
      "--color-text-error": "light-dark(#a82127, #ffaea7)",
    },
    selected: SELECTED,
  },
  "clickable-card": { base: STATES },
  "side-nav-item": { base: STATES },
  "dropdown-menu-item": { base: { ...STATES, ...FADE } },
  "command-palette-item": { base: { ...STATES, ...FADE }, selected: SELECTED },
  "selector-option-row": { base: { ...STATES, ...FADE, ":active": { backgroundColor: ink(6) } }, selected: SELECTED },
};
/* A board card is dragged, not pressed, so Astryx gives it no states of its own. */
const CARD_CSS = `[data-lead-card]{transition:background-color 120ms}@media (hover:hover){[data-lead-card]:hover{background-color:${ink(3, "var(--color-background-card)")}}}[data-lead-card]:active{background-color:${ink(6, "var(--color-background-card)")}}`;

/* The site's tokens (app/styles/tokens.css): warm near-black, one teal accent; the site's own Inter Tight and Plex Mono. */
const leadsTheme = defineTheme({
  name: "leads",
  extends: neutralTheme,
  tokens: {
    "--color-accent": ["oklch(0.5 0.09 195)", "oklch(0.72 0.095 195)"],
    "--color-background-body": ["oklch(0.945 0.003 250)", "oklch(0.145 0.003 70)"],
    "--color-background-card": ["#ffffff", "oklch(0.185 0.003 70)"],
    "--color-background-surface": ["#ffffff", "oklch(0.185 0.003 70)"],
    "--color-background-muted": ["oklch(0.92 0.003 250)", "oklch(0.21 0.003 70)"],
    "--color-text-accent": ["oklch(0.5 0.09 195)", "oklch(0.72 0.095 195)"],
    // Astryx 0.7.35 ties this to the divider color, which leaves a field or an empty checkbox under 3:1.
    "--color-border-control": ["#848484", "#777777"],
    "--font-family-body": 'var(--font-display), "Inter Tight", system-ui, sans-serif',
    "--font-family-heading": 'var(--font-display), "Inter Tight", system-ui, sans-serif',
    "--font-family-code": 'var(--font-mono), "IBM Plex Mono", ui-monospace, monospace',
  },
  ...(LEAD_LOOK ? { components: LOOK } : {}),
});

const GROUPS: [Group, string][] = [
  ["now", "Your move"],
  ["week", "This week"],
  ["waiting", "Waiting on them"],
];
/** A day from the moment of the swipe or press. */
const dayOn = () => new Date(Date.now() + DAY_MS).toISOString();
const BOARD_STORE = "jg-leads-board";
/** The desk in color has a third way to see Leads, so it keeps its own. */
const VIEW_STORE = "jg-leads-view";
const MAIL_STORE = "jg-leads-mail";
type LeadsView = "covers" | "board" | "list";

/* A phone held sideways: the app is portrait only (the manifest says so; Safari tabs ignore that), so a line over the desk asks for the phone upright. */
const TURN_CSS =
  "[data-turn]{display:none}@media (pointer:coarse) and (orientation:landscape) and (max-height:500px){[data-astryx-desk]{visibility:hidden}[data-turn]{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:var(--color-background-body);color:var(--color-text-primary);font:400 16px/1.4 var(--font-family-body)}}";

/* The palette on a phone: the whole screen, as a sheet, with the list taking what the field leaves. */
const SHEET_CSS =
  "dialog[data-jg-sheet]{inset:0;margin:0;width:100vw!important;max-width:none!important;height:100dvh!important;max-height:none!important;border:0;border-radius:0;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}dialog[data-jg-sheet]>*{height:100%;max-height:none!important}";

/** A yes or no kept on this device under `key`. Read on first render, so only for a component that draws nothing on the server. */
function useStoredFlag(key: string): [boolean, (on: boolean) => void] {
  const [on, setOn] = React.useState(() => typeof window !== "undefined" && localGet(key) === "1");
  const set = React.useCallback((next: boolean) => {
    setOn(next);
    localSet(key, next ? "1" : "0");
  }, [key]);
  return [on, set];
}

/** A public project or page the palette can open: `group` is "Projects" or "Pages". */
export type SiteLink = { href: string; label: string; group: "Projects" | "Pages" };

/** What the Ctrl or Cmd K palette offers: every lead by name, email, shoot or stage, actions on the open lead, then every page. */
function finderItems(leads: LeadSummary[] | null, openName: string | undefined, site: SiteLink[] = [], photos = false): Found[] {
  return [
    ...(leads ?? [])
      .filter((l) => !l.trashedAt && l.id)
      .map((l) => ({
        id: leadStoreKey(l.id!),
        label: l.name || l.email,
        auxiliaryData: {
          group: "Leads",
          words: [l.email, l.kind ?? "", stageLabel(l)],
          note: [stageLabel(l), sessionIso(l) ? pacificFormat({ month: "short", day: "numeric" }).format(new Date(sessionIso(l)!)) : null]
            .filter(Boolean)
            .join(" · "),
        },
      })),
    // Actions on the lead that is open, then the ones that need none.
    ...(openName
      ? [
          { id: "do:task", label: `Add a task to ${openName}`, auxiliaryData: { group: "Do", words: ["task", "todo"] } },
          { id: "do:invoice", label: `New invoice for ${openName}`, auxiliaryData: { group: "Do", words: ["invoice", "bill"] } },
        ]
      : []),
    { id: "go:new", label: "New lead", auxiliaryData: { group: "Do", words: ["add", "lead"] } },
    ...goItems(photos),
    // Public projects and pages: picking one opens it in a new tab.
    ...site.map((l) => ({ id: `site:${l.href}`, label: l.label, auxiliaryData: { group: l.group, words: [l.href] } })),
  ];
}

/** A phone's tab roots, and the pages beside them; anything else on a phone is opened from More and pushes over it. */
const ROOTS: readonly View[] = ["today", "leads", "calendar", "more", "aside", "mail", "contacts", "touch", "pitches", "new"];
/** With lib/flags/leadsios.ts on, Money is a tab of its own, and its Invoices and Licences are its tab row: not pushed over More. */
const roots = () => (LEADS_IOS ? [...ROOTS, "money", "invoices", "deposits", "costs", "licences"] : ROOTS);

/** A row of tabs wider than the screen opens with the one that is on in view. */
const onTab = (row: HTMLElement | null) => {
  const on = row?.querySelector<HTMLElement>("[aria-current],[aria-selected=true],[aria-checked=true]");
  if (row && on) row.scrollLeft += on.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - on.offsetWidth) / 2;
};

/** How long a KV list can miss a lead just written. */
const LAG_MS = 60_000;

/** Covers or the board in color. A lead with an unpaid bill or a task past its day is late here too, as on Today. */
function ColorLeads({ as, none, ...props }: { as: LeadsView; none: string } & Omit<React.ComponentProps<typeof CoversDesk>, "lateIds" | "none">) {
  const today = ymdPT(now());
  const { pastDue, taskRows } = useDue(today);
  const lateIds = React.useMemo(() => lateLeads(Array.isArray(pastDue) ? pastDue : [], Array.isArray(taskRows) ? taskRows : [], today), [pastDue, taskRows, today]);
  return as === "board" ? <ColorBoard {...props} lateIds={lateIds} /> : <CoversDesk {...props} lateIds={lateIds} none={none} />;
}

/** `pagesWork`: the Pages and work page, sent by app/admin/leads/page.tsx only with lib/flags/deskpages.ts on. */
export function LeadsDesk({ site = [], pagesWork }: { site?: SiteLink[]; pagesWork?: PagesWorkData }) {
  const [leads, setLeads] = React.useState<LeadSummary[] | null>(null);
  // Which leads the Leads list and board show: the ones from the site, the ones from DMs, or both. Every other page has them all. Every load starts on the site's; never kept.
  const [from, setFrom] = React.useState<"website" | "instagram" | "all">("website");
  // Paid work, collabs (trade and test shoots) or both: only the Leads list and board are cut by it, so a collab still shows
  // in Today, Calendar, Invoices and Licences. Collabs sit apart by default; never kept.
  const [deal, setDeal] = React.useState<"paid" | "collab" | "all">("paid");
  // Daylight's filter by stage; never kept either.
  const [stageIn, setStageIn] = React.useState<StageGroup | "All">("All");
  const [error, setError] = React.useState<string | null>(null);
  // One line under the title: what the last check found, or why a tapped notification opened nothing.
  const [note, setNote] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [pick, setPick] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  // The row the keys are on, or the lead beside Your move.
  /** The list the open lead was picked from, for its arrows. */
  const [around, setAround] = React.useState<string[]>([]);
  const [keySel, setKeySel] = React.useState<Sel>(null);
  // The desk opens on Today.
  const [screen, setScreen] = React.useState<View>("today");
  const [fresh, setFresh] = React.useState<Lead | null>(null);
  const [calTab, setCalTab] = React.useState<"bookings" | "availability">("bookings");
  const [asideTab, setAsideTab] = React.useState<Filter | null>(null);
  // List or Board, kept on this device. The desk draws nothing until mounted (see `mode`), so no hydration gap.
  const [board, setBoard] = useStoredFlag(BOARD_STORE);
  // The desk in color, on this device (lib/flags/deskcolor.ts). The other new look is a layout of its own and wins.
  const [colorOn, setColorOn] = React.useState(deskColorOn);
  const color = colorOn && !LEAD_LOOK;
  // Daylight (lib/flags/daylight.ts) is laid over it, page by page.
  const [dayLook, setDayLook] = React.useState(daylightOn);
  const daylight = color && dayLook;
  // A day pressed in the menu opens the calendar on it, drawn again when it is already open.
  const [calJump, setCalJump] = React.useState(0);
  const [seeAs, setSeeAs] = React.useState<LeadsView>(() => {
    const v = typeof window === "undefined" ? null : localGet(VIEW_STORE);
    return v === "board" || v === "list" ? v : "covers";
  });
  // The gallery a lead's Galleries section opened the Proofs desk on; the side nav opens it on the list.
  const [proofPick, setProofPick] = React.useState<string | null>(null);
  // Pages and work on a phone: the editor is pushed over the list.
  const [pagesEditing, setPagesEditing] = React.useState(false);
  // The editor there holds edits that are only in memory until published; leaving the page asks first.
  const pagesDirty = React.useRef(false);
  // A cancelled Back has used up its history step: a new key puts one back (useLeadHistory)
  const [rearm, setRearm] = React.useState(0);
  const [mailPick, setMailPick] = React.useState<string | null>(null);
  const [templates, setTemplates] = React.useState<Template[]>([]);
  const [templatesReady, setTemplatesReady] = React.useState(false);
  const [templatesError, setTemplatesError] = React.useState<string | null>(null);
  // When the list was loaded: groups by date without reading the clock during render.
  const [at, setAt] = React.useState(0);
  // Search and quick actions, on Ctrl or Cmd K.
  const [finding, setFinding] = React.useState(false);
  // What the palette asked the open lead to do (add a task, start an invoice).
  const [ask, setAsk] = React.useState<LeadAsk | null>(null);
  // The phone's bottom sheets (lib/flags/leadsios.ts): Move stage, Reply, Call, New lead.
  const [sheet, setSheet] = React.useState<SheetReq>(null);
  const [undo, setUndo] = React.useState<{ id: string; name: string; prev: string; ifNoReply?: true; unread: boolean } | null>(null);
  React.useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);
  // Text typed on a lead and not saved: what would close the lead asks, and the layout waits (components/leads/unsaved.tsx).
  const unsaved = useUnsavedDesk();
  const isPhone = useHeld(useMediaQuery("(max-width: 760px)"), unsaved.any);
  // Wide from 1180, an iPad on its side: the rail below is what leaves room for the open lead.
  const isMid = useMediaQuery("(max-width: 1179px)");
  const railed = useMediaQuery("(max-width: 1279px)");
  // The new look: under 960 there is no room for the lead beside Your move, so the list is the page.
  const noRoom = useMediaQuery("(max-width: 959px)");
  const narrow = useHeld(noRoom, unsaved.any);
  const beside = LEAD_LOOK && !narrow;
  // The rest of Today, behind the list's Day button: beside the list, or a page over it.
  const [day, setDay] = React.useState(false);
  const dayPage = LEAD_LOOK && day && screen === "today" && !beside;
  const moveScroll = React.useRef(0);
  const [filtering, setFiltering] = React.useState(false);
  const stageRules = useStageRules();
  // The text is saved or let go, and there is no longer room beside the list: the lead he was on takes the page.
  const [waited, setWaited] = React.useState(false);
  if (waited !== (noRoom && beside)) {
    setWaited(!waited);
    if (waited && noRoom && !color && screen === "today" && !day && !open && keySel) setOpen(keySel.id);
  }
  // desk motion (off with ?swipeback=0): a lead, or a page opened from More on a phone, pushes in over the page below and is a history entry;
  // in the installed app it drags off from the left edge (components/leads/swipe-back.tsx)
  const swipe = swipeBackOn();
  // In color the phone's bar has Mail where Calendar was, once Mail is on: Calendar is then opened from More.
  const [mail, setMail] = React.useState<DeskMail[] | null>(null);
  // Remembered, so the bar opens as it was left and does not change under his thumb once the mail answers.
  const [mailOn, setMailOn] = useStoredFlag(MAIL_STORE);
  const mailTab = color && mailOn;
  const sub = isPhone && (!roots().includes(screen) || (mailTab && screen === "calendar"));
  const closeLead = React.useCallback(() => setOpen(null), []);
  /** Leaving Pages and work: true when nothing unpublished is there, or when asked and told to go. */
  const leavePages = React.useCallback(() => {
    if (pagesDirty.current && !window.confirm("Leave without publishing? Edits on Pages and work are not saved and will be lost.")) return false;
    pagesDirty.current = false;
    return true;
  }, []);
  const stepBack = React.useCallback(() => {
    if (open) setOpen(null);
    else if (dayPage) setDay(false);
    else if (pagesEditing) setPagesEditing(false);
    else if (screen === "pages" && !leavePages()) setRearm((n) => n + 1);
    else {
      setScreen("more");
      setProofPick(null);
    }
  }, [open, dayPage, pagesEditing, screen, leavePages]);
  // the editor on Pages and work is a step of its own, so Back returns to the list, then to More
  useLeadHistory(swipe, open ?? (sub ? (screen === "pages" ? `pages${pagesEditing ? ":edit" : ""}:${rearm}` : screen) : dayPage ? "day" : null), stepBack);
  // the animated back a lead's own back button runs, set by EdgeBack
  const edgePop = React.useRef<(() => void) | null>(null);
  const size: Size = isPhone ? "phone" : isMid ? "mid" : "wide";

  const kept = React.useRef<{ id?: string; until: number }>({ until: 0 });
  /** A lead the list does not have yet, in front of it. */
  const putIn = React.useCallback((id: string, l: Lead) => {
    kept.current = { id, until: Date.now() + LAG_MS };
    setFresh(l);
    setLeads((rs) => [{ ...leadSummary(l), id }, ...(rs ?? []).filter((r) => r.id !== id)]);
  }, []);
  const load = React.useCallback(
    () =>
      deskCall<{ leads: LeadSummary[] }>()
        .then((o) => {
          // KV lists lag a fresh write: a lead just put in by hand stays until the list has it.
          setLeads((rs) => {
            const { id, until } = kept.current;
            const row = Date.now() < until && !o.leads.some((l) => l.id === id) ? rs?.find((l) => l.id === id) : undefined;
            return row ? [row, ...o.leads] : o.leads;
          });
          setAt(Date.now());
          setError(null);
          return o.leads;
        })
        .catch((e: unknown) => {
          setError(loadErrorText(e));
          return null;
        }),
    [],
  );
  // A tapped notification (app/admin/leads/sw.js) opens its lead: `?lead=` when it started the desk, a message when the desk was open.
  const asked = React.useRef<string | null>(null);
  const mayLeave = React.useRef<(id: string) => boolean>(() => true);
  // Layout, not passive: a notification can land right after a lead opens, before passive effects run.
  React.useLayoutEffect(() => {
    // The page he is on may hold typing: another lead, or a new one half filled in.
    mayLeave.current = (id) =>
      open === id ||
      // One it asks about itself is not asked about twice.
      ((unsaved.any ? unsaved.leave() : !(open || sheet || screen === "new") || window.confirm("Open the lead from the notification? Anything typed here and not saved is lost.")) &&
        (screen !== "pages" || leavePages()));
  }, [open, sheet, screen, leavePages, unsaved]);
  const openAsked = React.useCallback(
    async (rows: LeadSummary[] | null) => {
      const id = asked.current;
      // After a failed load it stays asked for, and Retry opens it.
      if (!id || !rows) return;
      asked.current = null;
      if (!mayLeave.current(id)) return;
      setSheet(null);
      if (rows.some((r) => r.id === id && !r.trashedAt)) return setOpen(id);
      // KV lists lag a fresh write, and a new inquiry is tapped within seconds: read the lead itself.
      const lead = rows.some((r) => r.id === id)
        ? null
        : await deskCall<{ lead: Lead }>({ path: `?id=${encodeURIComponent(id)}` }).then(
            (o) => o.lead,
            () => null,
          );
      if (!lead || lead.trashedAt) {
        // The note shows under Today's title.
        setOpen(null);
        setScreen("today");
        return setNote("That lead did not open. It may be in the trash.");
      }
      putIn(id, lead);
      setOpen(id);
    },
    [putIn],
  );
  React.useEffect(() => {
    const id = new URLSearchParams(location.search).get("lead");
    // Off the address, so a reload or Back does not open it again.
    if (id) history.replaceState(null, "", location.pathname);
    asked.current = id;
    void load().then(openAsked);
    const on = (e: MessageEvent) => {
      const lead = (e.data as { lead?: unknown } | null)?.lead;
      if (typeof lead !== "string") return;
      asked.current = lead;
      void load().then(openAsked);
    };
    const sw = navigator.serviceWorker;
    sw?.addEventListener("message", on);
    return () => sw?.removeEventListener("message", on);
  }, [load, openAsked]);
  // The LEADS desktop app's right-click Status menu (row.tsx LeadMark) asks with `leads:stage`:
  // the same PATCH as dragging a board card, and the same alert and reload when it fails.
  // Layout, not passive: one asked for the moment the list is in would meet the listener from before it, and be dropped.
  React.useLayoutEffect(() => {
    const on = (e: Event) => {
      const { id, stage } = (e as CustomEvent<{ id?: unknown; stage?: unknown }>).detail ?? {};
      const l = leads?.find((r) => r.id === id);
      if (!l || !isStage(stage) || listStage(l) === stage) return;
      sendLeadPatch(l.id!, { stage }, l.rev)
        .then((n) => setLeads((rs) => rs?.map((r) => (r.email === n.email ? { ...r, ...leadSummary(n), id: r.id } : r)) ?? null))
        .catch((err: unknown) => {
          alert(errorText(err));
          load();
        });
    };
    addEventListener("leads:stage", on);
    return () => removeEventListener("leads:stage", on);
  }, [leads, load]);
  // What the Leads list and board show. Everything else keeps the whole `leads`.
  const listed = React.useMemo(
    () => leads && (from === "all" ? leads : leads.filter((l) => (from === "instagram") === Boolean(l.dm))),
    [leads, from],
  );
  // The installed app's badge: unread leads not put aside.
  React.useEffect(() => {
    if (leads) setUnreadBadge(leads.filter((l) => l.unread && !isSetAside(l)).length);
  }, [leads]);
  // The reply desk's mail (`mail`); null while it is off (the route answers 404), and then Mail is not offered.
  const loadMail = React.useCallback(() => {
    deskCall<{ mail: DeskMail[] }>({ path: "/desk" }).then(
      (o) => (setMail(o.mail), setMailOn(true)),
      () => (setMail(null), setMailOn(false)),
    );
  }, [setMailOn]);
  React.useEffect(loadMail, [loadMail]);
  // The contacts the reply desk keeps; null while it is off (404), and then Contacts is not offered.
  const [contacts, setContacts] = React.useState<Contact[] | null>(null);
  React.useEffect(() => {
    deskCall<{ contacts: Contact[] }>({ path: "/contacts" }).then(
      (o) => setContacts(o.contacts),
      () => setContacts(null),
    );
  }, []);
  const loadTemplates = React.useCallback(() => {
    deskCall<{ templates: Template[] }>({ path: "/templates" })
      .then((o) => {
        setTemplates(o.templates);
        setTemplatesError(null);
        setTemplatesReady(true);
      })
      .catch(() => setTemplatesError("Saved replies did not load."));
  }, []);
  React.useEffect(loadTemplates, [loadTemplates]);
  React.useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const slash = LEAD_KEYS && e.key === "/" && !(e.metaKey || e.ctrlKey || e.altKey || e.repeat) && !keyTaken(e);
      if (!slash && (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k")) return;
      e.preventDefault();
      setFinding((v) => !v);
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);
  const openName = leads?.find((l) => l.id === open)?.name;
  const photos = usePhotos();
  const items = React.useMemo(() => finderItems(leads, openName, site, photos), [leads, openName, site, photos]);
  const plainFinder = React.useMemo(() => createStaticSource<Found>(items, { keywords: (i) => i.auxiliaryData?.words ?? [] }), [items]);
  const wide = useFinder({ on: LEAD_KEYS, isOpen: finding, items, leads, mail });
  // Astryx follows the site's own light/dark (html[data-theme], dark when unset), so the ink matches the page behind it.
  // Unknown until read: Astryx's root Theme writes data-theme onto <html> itself, so mounting it with a guess would lock that guess in.
  const mode = useSiteThemeRead();

  // Pull down to refresh (iPhone and iPad), never with a lead open, which may hold typing. `tick` remounts the page,
  // so its own fetches (money, visits, galleries) run again.
  const pullOk = React.useRef(false);
  const [tick, setTick] = React.useState(0);
  const holds = React.useRef(false);
  const bump = React.useCallback(() => setTick((t) => t + 1), []);
  // The check the pull and the ↻ share: reload, remount the page (money, visits, galleries), and say by name
  // which rows were not there before. New rows get a teal edge that fades (`fresh`).
  const [checking, setChecking] = React.useState(false);
  const [newRows, setNewRows] = React.useState<string[]>([]);
  const seen = React.useRef<{ ids: Set<string>; at: number | null }>({ ids: new Set(), at: null });
  React.useLayoutEffect(() => {
    if (leads) seen.current = { ids: new Set(leads.map((l) => l.id!)), at };
  }, [leads, at]);
  const run = React.useCallback(async (say = true) => {
    const before = seen.current;
    setChecking(say); // the ↻ turns and its note shows only for its own check
    const after = await load();
    void openAsked(after);
    // A page drawn again would drop what he is typing.
    if (!holds.current) bump();
    setChecking(false);
    const line = after
      ? refreshLine(
          after.filter((l) => !before.ids.has(l.id!) && !l.trashedAt),
          before.at,
        )
      : "Did not load. Try again.";
    if (after) setNewRows(after.filter((l) => !before.ids.has(l.id!)).map((l) => l.id!));
    // the pull says it in its own line; the ↻ says it under the title
    if (say) setNote(line);
    return line;
  }, [load, bump, openAsked]);
  React.useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(t);
  }, [note]);
  React.useEffect(() => {
    if (!newRows.length) return;
    const t = setTimeout(() => setNewRows([]), 2000);
    return () => clearTimeout(t);
  }, [newRows]);
  // Cards come in when a page is opened and its leads are in, never when it is refreshed or a lead is closed.
  const rootRef = useColorMotion(color && !!mode, leads ? screen : "");
  const feed = useFeed(daylight && !!leads, `${tick} ${screen === "today"}`);
  const refresh: Refresh = React.useMemo(() => ({ run, checking, note }), [run, checking, note]);

  const words = query.trim().toLowerCase();
  // The home list once per change: open leads that match, each with its group, and each group in its own order.
  const { allLive, live, groupOf, rows, grouped, inDeal } = React.useMemo(() => {
    // `allLive` is for lookups and every other page, `live` for the Leads list and board.
    const allLive = (leads ?? []).filter((l) => !l.trashedAt);
    const live = (listed ?? []).filter((l) => !l.trashedAt);
    const base = groupAt(at);
    // iPhone (LEADS_IOS): a snoozed or Done lead leaves the list for Put aside, so its swipe's slide-out ends with the row gone and Undo brings it back.
    const groupOf = (l: LeadSummary): Group | null => {
      const g = base(l);
      return iosPhone(size) && g === "waiting" && isSnoozed(l) ? null : g;
    };
    const inDeal = (l: LeadSummary) => deal === "all" || deal === dealOf(l);
    const rows = live
      .filter((l) => matches(l, words))
      .map((l) => [l, groupOf(l)] as const)
      .filter((r): r is readonly [LeadSummary, Group] => r[1] !== null);
    const grouped = GROUPS.map(
      ([g, name]) =>
        [
          g,
          name,
          rows
            .filter(([l, gg]) => gg === g && inDeal(l))
            .map(([l]) => l)
            .sort((a, b) => (g === "week" ? nextDate(a)!.localeCompare(nextDate(b)!) : b.lastAt.localeCompare(a.lastAt))),
        ] as const,
    );
    return { allLive, live, groupOf, rows, grouped, inDeal };
  }, [leads, listed, at, words, size, deal]);

  const show = (v: View) => {
    if (!unsaved.leave()) return;
    // New lead is a sheet over the page you are on, not a page of its own
    if (v === "new" && iosPhone(size)) return setSheet({ kind: "new" });
    if (screen === "pages" && v !== "pages" && !leavePages()) return;
    setScreen(v);
    setPagesEditing(false);
    setOpen(null);
    setDay(false);
    setProofPick(null);
    setMailPick(null);
  };

  // The row becomes the lead's summary, as the list's own rows are: a merge kept a field the write cleared (the server drops an
  // emptied snoozeUntil), so Undo after Done left the lead snoozed here.
  const changed = React.useCallback(
    (l: Lead) => setLeads((rs) => rs?.map((r) => (r.email === l.email ? { ...leadSummary(l), id: r.id } : r)) ?? null),
    [],
  );
  // Done and Snooze by key on Today.
  const putOff = usePutOff({ leads, changed, reload: load });
  const keyed = LEAD_KEYS && size !== "phone";
  const clearing = useWaiting(putOff);
  const writing = clearing.write !== null;
  React.useLayoutEffect(() => void (holds.current = unsaved.any || writing), [unsaved.any, writing]);

  if (error === LOCKED) return <LockedGate desk="Leads" />;

  const needs = leads ? allLive.filter((l) => groupOf(l) === "now").length : null;
  const sel = live.find((l) => l.id === pick) ?? rows[0]?.[0];
  const current = allLive.find((l) => l.id === open);
  /** A swipe or a button here: the same PATCH the lead's own Snooze, Archive and stage buttons send. */
  const act = (l: LeadSummary, body: LeadPatch) =>
    sendLeadPatch(l.id!, body, l.rev)
      .then(changed)
      .catch((e: unknown) => {
        alert(errorText(e));
        load();
      });
  const tomorrow = (l: LeadSummary) => act(l, { snoozeUntil: dayOn() });
  // Done is my move done: snooze for 30 days, and a new message from them wakes it (applyLeadEvent clears snoozeUntil).
  const done = (l: LeadSummary) => {
    act(l, { snoozeUntil: new Date(Date.now() + DONE_DAYS * DAY_MS).toISOString() });
    setUndo({ id: l.id!, name: l.name || l.email, prev: l.snoozeUntil ?? "", ifNoReply: l.ifNoReply, unread: !!l.unread });
  };
  const rowSwipe = (l: LeadSummary) =>
    createSwipe({
      leading: [{ id: "reply", label: "Reply", variant: "accent", onActivate: () => setSheet({ kind: "reply", lead: l }) }],
      trailing: [
        { id: "snooze", label: "Snooze", variant: "neutral", hasRemoval: true, onActivate: () => tomorrow(l) },
        { id: "done", label: "Done", variant: "accent", hasRemoval: true, onActivate: () => done(l) },
      ],
    });
  /** A card moved on the new board: the toast says so and takes it back. A move the server refuses says why. */
  const moveTo = (l: LeadSummary, stage: Stage) => {
    const name = l.name || l.email;
    const send = (to: Stage, said: string, undo?: () => void) =>
      putOff.send(l.id!, { stage: to }).then(
        () => putOff.say(said, undo),
        (e: unknown) => {
          putOff.say(`${name}: ${errorText(e)}`);
          void load();
        },
      );
    // The move opens a closed lead as a new job, and drops its flags and a left booking: a second move would not bring those back.
    const back = !isClosed(l) && !l.flags?.length && !l.abandoned;
    void send(stage, `${name} moved to ${stage}`, back ? () => void send(l.stage, `${name} is back at ${l.stage}`) : undefined);
  };
  // The board is for a laptop: a phone keeps the list. In the new look its cards have a menu to move them, so a phone has it too.
  const boarding = color ? seeAs !== "list" : board && (LEAD_LOOK || size !== "phone");
  // desk motion: counts read "–" until the list lands, not 0
  const wait = swipe && !leads && !error;
  // No list at all, still loading or failed: a count says "–", never 0.
  const none = !leads;
  const waitingOn = rows.filter(([, g]) => g === "waiting").length;
  const meta = `${none ? "–" : rows.filter(([, g]) => g === "now").length} on you${waitingOn ? ` · ${waitingOn} waiting on them` : ""}`;

  const newLead =
    size === "phone" ? (
      <IconButton label="New lead" variant="secondary" onClick={() => show("new")} icon={<Icon icon={PlusGlyph} />} />
    ) : (
      <Button label="New lead" variant="secondary" size="sm" onClick={() => show("new")} icon={<Icon icon={PlusGlyph} />} />
    );
  const search = (
    <TextInput
      value={query}
      onChange={setQuery}
      label="Find a lead"
      isLabelHidden
      placeholder="Name, email, shoot"
      size={size === "phone" ? "lg" : "sm"}
    />
  );
  // Open or Put aside, under the title and search on both pages (it was a tab row above the title).
  const openCount = live.filter((l) => inDeal(l) && groupOf(l) !== null).length;
  const asideCount = (leads ?? []).filter((l) => ASIDE.some(([f]) => inFilter(l, f))).length;
  const switchRow = (
    <SegmentedControl
      label="Open or put aside"
      value={sectionOf(screen)?.[0] === "leads" ? screen : "leads"}
      onChange={(v) => isView(v) && show(v)}
      layout={size === "wide" || size === "phone" ? "hug" : "fill"}
      size={size === "phone" ? "lg" : "md"}
    >
      <SegmentedControlItem value="leads" label={`Open ${none ? "–" : openCount}`} />
      <SegmentedControlItem value="aside" label={`Put aside ${none ? "–" : asideCount}`} />
      {mail ? <SegmentedControlItem value="mail" label={`Mail ${mail.filter(waiting).length}`} /> : null}
      {contacts ? <SegmentedControlItem value="contacts" label="Contacts" /> : null}
      <SegmentedControlItem value="touch" label="Keep in touch" />
      <SegmentedControlItem value="pitches" label="Pitches" />
    </SegmentedControl>
  );
  // Six names are wider than a phone: the row scrolls sideways, to the one that is on.
  const switcher =
    size === "phone" ? (
      <div key={screen} className="jg-tabscroll" ref={onTab}>
        {switchRow}
      </div>
    ) : (
      switchRow
    );
  const source = (
    <SegmentedControl
      label="Source"
      value={from}
      onChange={(v) => (v === "website" || v === "instagram" || v === "all") && setFrom(v)}
      size={size === "phone" ? "lg" : "sm"}
      layout={size === "phone" ? "fill" : "hug"}
    >
      <SegmentedControlItem value="website" label="Website" />
      <SegmentedControlItem value="instagram" label="Instagram" />
      <SegmentedControlItem value="all" label="All" />
    </SegmentedControl>
  );
  const dealControl = (
    <SegmentedControl
      label="Deal"
      value={deal}
      onChange={(v) => (v === "paid" || v === "collab" || v === "all") && setDeal(v)}
      size={size === "phone" ? "lg" : "sm"}
      layout={size === "phone" ? "fill" : "hug"}
    >
      <SegmentedControlItem value="paid" label="Paid" />
      <SegmentedControlItem value="collab" label="Collab" />
      <SegmentedControlItem value="all" label="All" />
    </SegmentedControl>
  );
  const view = color ? (
    <SegmentedControl
      label="View"
      value={seeAs}
      onChange={(v) => {
        setSeeAs(v as LeadsView);
        localSet(VIEW_STORE, v);
      }}
      size={size === "phone" ? "lg" : "sm"}
      layout={size === "phone" ? "fill" : "hug"}
    >
      <SegmentedControlItem value="covers" label="Covers" />
      <SegmentedControlItem value="board" label="Board" />
      <SegmentedControlItem value="list" label="List" />
    </SegmentedControl>
  ) : (
    <SegmentedControl label="View" value={board ? "board" : "list"} onChange={(v) => setBoard(v === "board")} size="sm">
      <SegmentedControlItem value="list" label="List" />
      <SegmentedControlItem value="board" label="Board" />
    </SegmentedControl>
  );
  const loadFailed = (
    <FailedRetry
      what="leads"
      rows={5}
      onRetry={() => {
        setError(null);
        void load().then(openAsked);
      }}
    />
  );
  const filtered = [from === "all" ? "All sources" : from === "website" ? "Website" : "Instagram", deal === "all" ? "all deals" : deal, words ? "search" : null].filter(Boolean).join(", ");
  // The new look's head: the view, what is filtered, New. The switch, the filters and the search fold out under it.
  const lookHead = (
    <div className="jgl-bd">
      <header>
        <h1>Leads</h1>
        <Pill label="Board" aria-pressed={board} onClick={() => setBoard(true)} />
        <Pill label="List" aria-pressed={!board} onClick={() => setBoard(false)} />
        {/* It holds Put aside, Mail and Contacts too, not only the filters. */}
        <Pill label={`Lists and filters: ${filtered}`} aria-expanded={filtering} onClick={() => setFiltering(!filtering)}>
          {size === "phone" ? "Lists and filters" : undefined}
        </Pill>
        <span className="jgl-grow" />
        {stageRulesOn() ? <StageRulesPanel {...stageRules} /> : null}
        <Pill label="New" aria-label="New lead" onClick={() => show("new")} />
        <RefreshButton />
      </header>
      {filtering ? (
        <div className="jgl-filters">
          {switcher}
          {source}
          {dealControl}
          {search}
        </div>
      ) : null}
      <RefreshNote />
    </div>
  );
  const openLead = (l: LeadSummary, list?: string[]) => {
    if (l.id !== open && !unsaved.leave()) return;
    setOpen(l.id ?? null);
    setAround(list ?? []);
  };
  /** Cards: his move first, then the latest word. */
  const byMove = (a: LeadSummary, b: LeadSummary) => Number(groupOf(b) === "now") - Number(groupOf(a) === "now") || b.lastAt.localeCompare(a.lastAt);
  const home = daylight ? (
    <Layout
      height="fill"
      content={
        <LayoutContent role="main" label="Leads" padding={0}>
          <DayLeads
            ready={!!leads}
            leads={live.map(putOff.mask).filter((l) => inDeal(l) && carded(l, at) && matches(l, words)).sort(byMove)}
            mail={mail}
            w={clearing}
            putOff={putOff}
            pick={pick}
            setPick={setPick}
            open={openLead}
            onMove={moveTo}
            find={() => setFinding(true)}
            add={() => show("new")}
            phone={size === "phone"}
            board={seeAs === "board"}
            lists={[
              ["Put aside", none ? null : asideCount, () => show("aside")],
              ...(mail ? [["Mail", mail.filter(waiting).length, () => show("mail")] as [string, number, () => void]] : []),
              ...(contacts ? [["Contacts", null, () => show("contacts")] as [string, null, () => void]] : []),
              ["Keep in touch", null, () => show("touch")],
              ["Pitches", null, () => show("pitches")],
            ]}
            controls={
              <>
                {search}
                {source}
                {dealControl}
                <SegmentedControl
                  label="View"
                  value={seeAs === "board" ? "board" : "covers"}
                  onChange={(v) => {
                    setSeeAs(v as LeadsView);
                    localSet(VIEW_STORE, v);
                  }}
                  size={size === "phone" ? "lg" : "sm"}
                  layout={size === "phone" ? "fill" : "hug"}
                >
                  <SegmentedControlItem value="covers" label="By date" />
                  <SegmentedControlItem value="board" label="Board" />
                </SegmentedControl>
              </>
            }
            stage={stageIn}
            setStage={setStageIn}
            filtered={filtered}
            all={() => {
              setFrom("all");
              setDeal("all");
              setQuery("");
            }}
            top={
              <>
                <DmSuggestions reload={load} />
                {error ? loadFailed : !leads ? <LoadingRows rows={5} /> : null}
              </>
            }
          />
        </LayoutContent>
      }
    />
  ) : LEAD_LOOK && boarding ? (
    <div className="jgl-board" role="main" aria-label="Leads">
      {lookHead}
      <DmSuggestions reload={load} />
      {leads ? (
        <BoardLook
          leads={live.filter((l) => inDeal(l) && !l.archivedAt && listStage(l) !== "Lost" && matches(l, words))}
          onMove={moveTo}
          open={(l) => setOpen(l.id ?? null)}
        />
      ) : error ? (
        loadFailed
      ) : (
        <LoadingRows rows={5} />
      )}
    </div>
  ) : (
    <Layout
      height="fill"
      defaultHasDividers={!LEAD_LOOK && !color}
      header={LEAD_LOOK ? lookHead : (
        <PageHead
          title="Leads"
          meta={
            <>
              <Meta>{meta}</Meta>
              <RefreshNote />
            </>
          }
          tabs={
            size === "wide" ? (
              switcher
            ) : (
              <VStack gap={3}>
                {switcher}
                {/* In color a phone keeps one row of tabs; the rest is behind Filter, in the head. */}
                {size === "phone" && color && filtering ? view : null}
                {size === "phone" && (!color || filtering) ? source : null}
                {size === "phone" && (!color || filtering) ? dealControl : null}
                {size === "phone" && color && !filtering ? null : search}
              </VStack>
            )
          }
          actions={
            <>
              {color && size === "phone" ? (
                <Button label={filtering ? "Hide filters" : "Filter"} variant="secondary" aria-expanded={filtering} onClick={() => setFiltering(!filtering)} />
              ) : null}
              <RefreshButton />
              {size === "wide" ? (railed ? search : <Button label={`Search ${FIND_KEY()}`} variant="secondary" size="sm" icon={<Icon icon={FindGlyph} />} onClick={() => setFinding(true)} />) : null}
              {size !== "phone" ? source : null}
              {size !== "phone" ? dealControl : null}
              {size !== "phone" ? view : null}
              {newLead}
            </>
          }
        />
      )}
      content={
        <LayoutContent role="main" label="Leads" padding={4}>
          <VStack gap={6}>
            <DmSuggestions reload={load} />
            {error ? loadFailed : null}
            {!leads && !error
              ? [3, 2].map((n, i) => (
                  <VStack key={i} gap={1}>
                    <SkeletonText type="label" weight="semibold" width={i ? 64 : 90} />
                    <LoadingRows rows={n} snippet={size !== "phone"} />
                  </VStack>
                ))
              : null}
            {color && boarding && leads ? (
              <ColorLeads
                key={seeAs}
                as={seeAs}
                leads={live.filter((l) => inDeal(l) && carded(l, at) && matches(l, words)).sort(byMove)}
                onMove={moveTo}
                open={openLead}
                phone={size === "phone"}
                none={words ? "No leads match that." : "No leads here yet."}
              />
            ) : boarding && leads ? (
              <BoardDesk
                leads={live.filter((l) => inDeal(l) && !l.archivedAt && listStage(l) !== "Lost" && matches(l, words))}
                onMove={(l, stage) => act(l, { stage })}
                open={(l) => setOpen(l.id ?? null)}
              />
            ) : (
              grouped.map(([g, name, these]) => {
                if (!these.length) return null;
                return (
                  <VStack key={g} gap={1}>
                    <HStack gap={2} vAlign="center">
                      <Text type="label" weight="semibold">
                        {name}
                      </Text>
                      <Text type="supporting">{these.length}</Text>
                    </HStack>
                    <List hasDividers>
                      {these.map((l) => {
                        // Julian: swipe on the iPhone. Right: later, a day; left: archive.
                        const swipeActions = {
                          leading: [{ id: "later", label: "Tomorrow", variant: "neutral" as const, hasRemoval: true, onActivate: () => tomorrow(l) }],
                          trailing: [
                            {
                              id: "archive",
                              label: "Archived",
                              variant: "accent" as const,
                              hasRemoval: true,
                              onActivate: () => act(l, { archive: true }),
                            },
                          ],
                        };
                        return LEADS_IOS ? (
                          <LeadRow
                            key={l.id}
                            l={l}
                            open={(x) => (size === "wide" ? setPick(x.id ?? null) : setOpen(x.id ?? null))}
                            isSelected={size === "wide" && l.id === sel?.id}
                            waiting={g === "waiting"}
                          />
                        ) : (
                        <ListItem
                          key={l.id}
                          align="first-line"
                          isSelected={size === "wide" && l.id === sel?.id}
                          onClick={() => (size === "wide" ? setPick(l.id ?? null) : setOpen(l.id ?? null))}
                          startContent={<StatusDot variant={l.unread ? "accent" : "neutral"} label={l.unread ? "New" : "Read"} />}
                          label={
                            <HStack gap={2} vAlign="center">
                              <StackItem size="fill">
                                <HStack gap={2} vAlign="center">
                                  <Text type="large" weight="semibold">
                                    {l.name}
                                  </Text>
                                  <MailDot email={l.email} />
                                </HStack>
                              </StackItem>
                              <Age l={l} />
                            </HStack>
                          }
                          description={
                            <VStack gap={1}>
                              <About>{joinParts([l.kind ? shootTag(l.kind) : null, stageWord(l), sessionLabel(l) ?? null])}</About>
                              {/* Their last words stay beside the list on wider screens; a phone row is three lines. */}
                              {/* The last line between them: his subject when he wrote last, else their words. */}
                              {size !== "phone" && (l.snippet || l.mail?.note) ? (
                                <Text type="body" color="secondary" maxLines={1}>
                                  {l.mail && !l.mail.in && l.mail.note ? `You: ${l.mail.note}` : l.snippet}
                                </Text>
                              ) : null}
                              <Next l={l} waiting={g === "waiting"} />
                            </VStack>
                          }
                          swipeActions={swipeActions}
                        />
                        );
                      })}
                    </List>
                  </VStack>
                );
              })
            )}
            {leads && !rows.some(([l]) => inDeal(l)) && !boarding ? <EmptyLine rows={5}>{words ? "No leads match that." : "No leads here yet."}</EmptyLine> : null}
          </VStack>
        </LayoutContent>
      }
      end={
        size !== "wide" || !sel || boarding ? undefined : (
          <OpenLeadPanel sel={sel} waiting={groupOf(sel) === "waiting"} open={() => setOpen(sel.id ?? null)} snooze={() => tomorrow(sel)} />
        )
      }
    />
  );

  const back = color && open ? () => shrink(open, closeLead) : closeLead;
  // The lead page: its own Astryx layout (components/leads/lead.tsx).
  const leadProps = (l: LeadSummary) => ({
    summary: l,
    initial: fresh?.email === l.email ? fresh : null,
    onChange: changed,
    reload: load,
    draft: draftFor(mail, l.email),
    openDraft: (id: string) => {
      show("mail");
      setMailPick(id);
    },
    templates,
    others: allLive.filter((o) => o.id !== l.id),
    putOff: LEAD_KEYS ? putOff : undefined,
    quick: LEAD_LOOK ? putOff : undefined,
    toProofs: (token?: string) => {
      show("proofs");
      setProofPick(token ?? null);
    },
  });
  /** To the lead before or after this one; one that left the list since is passed over. */
  const step = (by: 1 | -1) => {
    const i = around.indexOf(open ?? "");
    for (let k = i + by; i >= 0 && k >= 0 && k < around.length; k += by) {
      const l = allLive.find((x) => x.id === around[k]);
      if (l) return () => openLead(l, around);
    }
  };
  const lead = current ? (
    <LeadDesk
      key={current.id}
      ask={ask}
      {...leadProps(current)}
      color={color}
      day={daylight ? { w: clearing, mail, prev: step(-1), next: step(1) } : undefined}
      onBack={swipe ? () => (edgePop.current ? edgePop.current() : back()) : back}
      backTo={screen === "today" ? (day ? "Day" : "Your move") : "Leads"}
      size={size}
    />
  ) : null;

  // The lead from the POST itself: KV lists lag a fresh write, so it goes in by hand and opens whole.
  const added = (id: string, l: Lead) => {
    putIn(id, l);
    setScreen("leads");
    setOpen(id);
  };
  /** What a held row's menu does: Open is the row's own tap, the rest open a sheet. */
  const peekAct = (a: PeekAct, l: LeadSummary) => (a === "open" ? openLead(l) : setSheet({ kind: a, lead: l }));
  // Cloudflare Access's own sign-out: it drops the CF_Authorization cookie.
  const signOut = () => location.assign(new URL("/cdn-cgi/access/logout", location.origin).href);
  // A page drawn from the leads, before there are any: loading, or did not load with Retry, never an empty page.
  const noList = (title: string, tabs?: React.ReactNode) =>
    !leads ? (
      <Layout
        height="fill"
        header={<PageHead title={title} tabs={tabs} />}
        content={
          <LayoutContent role="main" label={title} padding={4}>
            {error ? loadFailed : <LoadingRows rows={5} />}
          </LayoutContent>
        }
      />
    ) : null;
  const dayDesk = (
    <TodayDesk
      leads={allLive.map(putOff.mask)}
      size={size}
      open={openLead}
      show={() => show("leads")}
      loading={wait}
      day={{ back: beside ? undefined : () => (swipe && edgePop.current ? edgePop.current() : setDay(false)) }}
    />
  );
  const pages: Partial<Record<View, React.ReactNode>> = {
    invoices: noList("Money") ?? <InvoicesDesk leads={allLive} open={openLead} changed={changed} />,
    deposits: noList("Money") ?? <AsksDesk leads={allLive} open={openLead} changed={changed} />,
    licences: noList("Money") ?? <LicencesDesk leads={allLive} open={openLead} />,
    aside: noList("Leads", switcher) ?? (
      <AsideDesk
        leads={leads ?? []}
        open={openLead}
        done={() => {
          setOpen(null);
          load();
        }}
        tab={asideTab}
        setTab={setAsideTab}
        top={switcher}
      />
    ),
    mail: mail ? <MailDesk key={mailPick ?? ""} open={mailPick} mail={mail} title={color ? "Mail" : undefined} reload={loadMail} top={switcher} size={size} /> : undefined,
    contacts: contacts ? <ContactsDesk contacts={contacts} setContacts={setContacts} top={switcher} size={size} open={(id) => unsaved.leave() && setOpen(id)} /> : undefined,
    todo: noList("To do") ?? <TodoDesk leads={allLive} size={size} open={openLead} changed={changed} />,
    touch: noList("Leads", switcher) ?? <TouchDesk leads={leads ?? []} size={size} open={openLead} top={switcher} />,
    pitches: <PitchesDesk size={size} top={switcher} />,
    shoot: noList("Calendar") ?? <ShootDesk leads={allLive} size={size} open={openLead} changed={changed} />,
    editing: noList("Proofs") ?? (
      <EditingDesk
        leads={allLive}
        size={size}
        open={openLead}
        gallery={(token) => {
          show("proofs");
          setProofPick(token);
        }}
      />
    ),
    rates: <RatesDesk size={size} toTemplates={() => show("templates")} />,
    contracts: noList("Rates and contracts") ?? <ContractsDesk leads={leads ?? []} size={size} open={openLead} toRates={() => show("rates")} />,
    costs: noList("Money") ?? <CostsDesk leads={allLive} size={size} />,
    gear: <GearDesk size={size} />,
    stats: <StatsDesk />,
    traffic: <PanelDesk which="traffic" />,
    seo: <PanelDesk which="seo" />,
    // The new Calendar holds the hours itself: a jump to Hours lands on its Availability tab.
    hours: deskCalOn() ? (
      <CalendarDesk
        leads={live.filter((l) => !l.archivedAt)}
        size={size}
        open={openLead}
        tab="availability"
        setTab={(t) => (setCalTab(t), show("calendar"))}
        toShoot={() => show("shoot")}
      />
    ) : (
      <HoursDesk />
    ),
    templates: (
      // Keyed: the page copies the list on mount, so it starts again once the list is in.
      <TemplatesDesk key={String(templatesReady)} templates={templates} saved={setTemplates} ready={templatesReady} error={templatesError} retry={loadTemplates} />
    ),
    device: (
      <DeviceDesk
        reload={load}
        signOut={signOut}
        color={colorOn}
        setColor={
          LEAD_LOOK
            ? undefined
            : (on) => {
                setDeskColor(on);
                setColorOn(on);
              }
        }
        day={dayLook}
        setDay={
          LEAD_LOOK
            ? undefined
            : (on) => {
                setDaylight(on);
                setDayLook(on);
              }
        }
      />
    ),
    more: <More go={show} find={() => setFinding(true)} calendar={mailTab} />,
    proofs: <ProofsDesk embedded key={proofPick ?? ""} initial={proofPick ?? undefined} />,
    pages: pagesWork ? (
      <PagesDesk data={pagesWork} size={size} editing={pagesEditing} setEditing={setPagesEditing} animated={swipe} live={isStandalone()} onDirty={(d) => (pagesDirty.current = d)} />
    ) : undefined,
    money: <MoneyDesk size={size} />,
    calendar: <CalendarDesk key={calJump} failed={!leads && error ? loadFailed : null} leads={allLive.filter((l) => !l.archivedAt)} size={size} open={openLead} tab={calTab} setTab={setCalTab} toShoot={() => show("shoot")} />,
    new: <NewLeadDesk leads={allLive} size={size} done={added} open={openLead} cancel={() => show("leads")} />,
    today:
      LEAD_LOOK && (leads || wait) ? (
        <YourMove
          leads={allLive.map(putOff.mask)}
          loading={wait}
          beside={beside}
          sel={keySel}
          setSel={setKeySel}
          open={openLead}
          pane={(l, picked) => (
            <LeadDesk key={l.id} {...leadProps(l)} beside={{ picked, openPage: () => openLead(l) }} onBack={() => {}} size="mid" />
          )}
          day={beside ? dayDesk : null}
          dayOn={day}
          setDay={setDay}
          add={() => show("new")}
          find={size === "phone" ? () => setFinding(true) : undefined}
          scrollRef={moveScroll}
          keys={keyed ? putOff : undefined}
        />
      ) : leads || wait ? (
        <TodayDesk
          top={color ? { mail, putOff, w: clearing, sel: keySel, setSel: setKeySel, add: () => show("new"), find: () => setFinding(true) } : undefined}
          feed={daylight ? feed : undefined}
          leads={keyed || color ? allLive.map(putOff.mask) : allLive}
          size={size}
          open={openLead}
          keys={keyed && !color ? { sel: keySel, setSel: setKeySel, done: putOff.done, snooze: putOff.snooze, undo: putOff.undo } : undefined}
          find={LEAD_KEYS ? () => setFinding(true) : undefined}
          snoozeWeek={(l) => act(l, { snoozeUntil: new Date(Date.now() + 7 * DAY_MS).toISOString() })}
          show={() => show("leads")}
          loading={wait}
        />
      ) : (
        noList("Today")
      ),
  };
  // Leads carries its own Open / Put aside switch in its head; the other groups put their tab row in the page head (SectionTabs).
  const framed = (v: View) => {
    // The site editor keeps the plain look inside the desk in color.
    const page = color && v === "pages" && pages.pages ? <div data-plain="">{pages.pages}</div> : (pages[v] ?? home);
    const section = sectionOf(v);
    return section && section[2].length > 1 && section[0] !== "leads" ? (
      <SectionTabs.Provider
        value={
          <div key={v} className="jg-tabscroll" ref={onTab}>
          <TabList value={v} onChange={(to) => isView(to) && (to === "calendar" && setCalTab("bookings"), show(to))} hasDivider layout="hug">
            {section[2].map(([label, to]) => (
              // The new Calendar's own names, so the row reads the same on Shoot day.
              <Tab key={to} value={to} label={deskCalOn() ? ({ calendar: "Bookings", hours: "Availability" } as Partial<Record<View, string>>)[to] ?? label : label} />
            ))}
          </TabList>
          </div>
        }
      >
        {page}
      </SectionTabs.Provider>
    ) : (
      page
    );
  };
  const base = framed(screen);
  const over = dayPage ? dayDesk : base;
  const shown = lead ?? over;
  // The editor on Pages and work holds an unpublished draft: a pull would remount it.
  // So may the lead open beside Your move.
  // eslint-disable-next-line react-hooks/refs -- only the touch handlers read it; set after the sign-in return, so no hook can
  pullOk.current = !lead && screen !== "pages" && !(beside && screen === "today" && !day);
  if (!mode) return null;
  // A phone: the page, and the tab bar unless a lead brings its own action bar.
  const phoneShell = (
    <>
      <Layout
        height="fill"
        content={
          <PullRefresh enabled={pullOk}>
            <React.Fragment key={tick}>
              {swipe ? (
                <EdgeBack
                  under={lead ? over : sub ? framed("more") : base}
                  top={lead ?? (sub || dayPage ? over : null)}
                  depth={lead ? 2 : sub || dayPage ? 1 : 0}
                  pop={stepBack}
                  popRef={edgePop}
                  live={isStandalone()}
                />
              ) : (
                shown
              )}
            </React.Fragment>
          </PullRefresh>
        }
      />
      {lead ? null : (
        <div style={frostBar} className={color ? "jgc-tabs" : undefined}>
          <TabBar view={screen} go={show} needs={needs} mail={mailTab} />
        </div>
      )}
    </>
  );
  return (
    <Theme theme={leadsTheme} mode={mode}>
      <UnsavedProvider value={LEAD_LOOK ? unsaved : null}>
      <StageRulesCtx.Provider value={stageRules.rules ?? ALL_RULES}>
      <RefreshContext.Provider value={refresh}>
      <Daylit.Provider value={daylight}>
        {/* New rows from the last check: a teal inside edge that fades. */}
        {newRows.length ? (
          <style>{`${newRows.map((id) => `li:has([data-lead-id="${CSS.escape(id)}"])`).join(",")}{animation:jg-fresh 1.8s ease-out forwards}@keyframes jg-fresh{from{box-shadow:inset 2px 0 0 oklch(.72 .095 195)}to{box-shadow:inset 2px 0 0 transparent}}`}</style>
        ) : null}
        {/* The site sets mono capitals everywhere; Astryx sets its own type inside. */}
        {/* The site's capitals are unlayered element rules, so they beat Astryx's layers; this beats them inside the desk. */}
        <style>{`:root [data-astryx-desk][data-astryx-desk] *,:root [data-astryx-desk][data-astryx-desk] ::placeholder{text-transform:none}${FROST_ROOM}${GLASS}${WIN_CSS}${LINE_CSS}${SHEET_CSS}${TURN_CSS}${swipe ? STILL_CSS : ""}${keyed ? KEYS_CSS : ""}${LEAD_LOOK ? WAIT_CSS + CARD_CSS + LOOK_CSS : ""}${color ? COLOR_CSS : ""}${daylight ? DAYLIGHT_CSS : ""}`}</style>
        <div
          data-astryx-desk=""
          ref={rootRef}
          data-color={color ? mode : undefined}
          data-daylight={daylight ? "" : undefined}
          data-bars={size === "phone" ? "" : undefined}
          data-motion={swipe ? "" : undefined}
          data-glass={mode === "dark" && !LEAD_LOOK && !color ? "" : undefined}
          data-look={LEAD_LOOK ? "" : undefined}
          // Enter takes the first result when none is marked yet: the palette marks one only after an arrow key.
          onKeyDownCapture={(e) => {
            if (e.key !== "Enter" || !finding) return;
            // Enter on a filter chip is the chip's, and one that ends a word in an input method is its own.
            if (LEAD_KEYS && (!(e.target instanceof HTMLInputElement) || e.nativeEvent.isComposing)) return;
            const rows = e.currentTarget.querySelectorAll<HTMLElement>(".astryx-command-palette-item");
            if (rows.length && ![...rows].some((r) => r.hasAttribute("data-highlighted") && r.dataset.highlighted !== "false"))
              rows[0].click();
          }}
          /* the page pads the status bar above the desk (page.tsx), so the desk is the screen less that: at a full 100dvh the phone tab bar sat that far under the screen */ style={{
            position: "relative",
            height: "calc(100dvh - env(safe-area-inset-top))",
            textTransform: "none",
            letterSpacing: "normal",
            ...(color ? { "--c": daylight ? "oklch(.55 0 0)" : tabColor(screen) } : {}),
          } as React.CSSProperties}
        >
          <CommandPalette
            isOpen={finding}
            onOpenChange={setFinding}
            searchSource={LEAD_KEYS ? wide.source : plainFinder}
            label="Jump to a lead or page, or do something"
            {...(LEAD_KEYS ? { input: <FindInput phone={size === "phone"} missed={wide.missed} all={wide.all} />, emptySearchText: wide.empty } : {})}
            // A phone gets the whole screen, as a sheet.
            {...(size === "phone"
              ? {
                  "data-jg-sheet": "",
                  maxHeight: "100dvh",
                  footer: (
                    <HStack padding={3} hAlign="end">
                      <Button label="Close" variant="secondary" onClick={() => setFinding(false)} />
                    </HStack>
                  ),
                }
              : {})}
            renderItem={(i) => (
              // With the papers in, a phone's row is too narrow for both: the note drops under the name.
              <HStack gap={LEAD_KEYS && size === "phone" ? 1 : 3} vAlign="center" wrap={LEAD_KEYS && size === "phone" ? "wrap" : undefined}>
                <Text>{i.label}</Text>
                {i.auxiliaryData?.note ? (
                  <Text type="supporting" color="secondary" maxLines={1}>
                    {i.auxiliaryData.note}
                  </Text>
                ) : null}
              </HStack>
            )}
            onValueChange={(id) => {
              setFinding(false);
              const page = id.slice(3);
              const to = LEAD_KEYS ? wide.to(id) : undefined;
              if (to) {
                if (screen === "pages" && !leavePages()) return;
                if ("lead" in to) {
                  if (to.lead === open || unsaved.leave()) setOpen(to.lead);
                }
                else {
                  show(to.view);
                  if (to.view === "mail") setMailPick(to.pick);
                  if (to.view === "proofs") setProofPick(to.pick);
                }
                return;
              }
              if (id === PHOTOS_ID) openPhotos();
              else if (id.startsWith("site:")) window.open(id.slice(5), "_blank", "noopener");
              else if (id.startsWith("go:")) {
                if (isView(page)) show(page);
              } else if (id.startsWith("do:")) setAsk({ do: id.slice(3) as LeadAsk["do"], n: Date.now() });
              else if ((leadIdOf(id) === open || unsaved.leave()) && (screen !== "pages" || leavePages())) setOpen(leadIdOf(id));
            }}
          />
          {iosPhone(size) ? (
            <LeadSheets
              req={sheet}
              close={() => setSheet(null)}
              leads={allLive}
              templates={templates}
              draftOf={(l) => draftFor(mail, l.email)}
              openDraft={(id) => {
                show("mail");
                setMailPick(id);
              }}
              move={(l, stage) => act(l, { stage })}
              end={(l, outcome) => act(l, { outcome })}
              added={added}
              openLead={openLead}
            />
          ) : null}
          {iosPhone(size) && undo ? (
            <DeskToast
              role="status"
              text={`${undo.name} is done`}
              bottom="calc(80px + env(safe-area-inset-bottom))"
              onUndo={() => {
                const now = leads?.find((r) => r.id === undo.id);
                // Clearing a snooze flags the lead unread; `seen` after it puts the read state back as it was.
                if (now) act(now, { snoozeUntil: undo.prev, ifNoReply: undo.ifNoReply, seen: !undo.unread });
                setUndo(null);
              }}
            />
          ) : null}
          <OwnToast bottom={size === "phone" ? "calc(80px + env(safe-area-inset-bottom))" : "24px"} />
          {/* What a key did, said in one place that is always there, so a screen reader hears it. */}
          {keyed || LEAD_LOOK || color ? (
            <div role="status">
              {putOff.said ? (
                <DeskToast
                  text={saidLine(putOff.said)}
                  // Over the phone's tab bar, and over the reply bar of a lead in the new look.
                  bottom={
                    LEAD_LOOK && (lead || (beside && screen === "today"))
                      ? "calc(92px + env(safe-area-inset-bottom))"
                      : size === "phone"
                        ? "calc(80px + env(safe-area-inset-bottom))"
                        : "24px"
                  }
                  onUndo={
                    putOff.said.undo
                      ? () => {
                          if (typeof putOff.said?.undo === "function") return putOff.said.undo();
                          if (!unsaved.leave()) return;
                          const id = putOff.undo();
                          if (id) setKeySel({ id, at: 0, focus: true });
                        }
                      : undefined
                  }
                />
              ) : null}
            </div>
          ) : null}
          {size === "phone" ? (
            <PeekCtx.Provider value={iosPhone(size) ? peekAct : null}>
              <SwipeCtx.Provider value={iosPhone(size) ? rowSwipe : null}>{phoneShell}</SwipeCtx.Provider>
            </PeekCtx.Provider>
          ) : (
            <Layout
              height="fill"
              start={
                LEAD_LOOK ? (
                  <LayoutPanel width={56} padding={0} label="Desk">
                    <IconRail needs={needs} view={screen} go={show} find={() => setFinding(true)} mail={!!mail} />
                  </LayoutPanel>
                ) : railed ? (
                  <LayoutPanel width={84} padding={0} hasDivider={!daylight} label="Desk">
                    <Rail needs={needs} view={screen} go={show} />
                  </LayoutPanel>
                ) : daylight ? (
                  <LayoutPanel width={272} padding={0} label="Desk">
                    <DayNav
                      view={screen}
                      go={show}
                      needs={needs}
                      feed={feed}
                      leads={allLive}
                      toDay={(d) => {
                        if (!unsaved.leave()) return;
                        sessionSet(LEFT, JSON.stringify({ view: "week", day: d }));
                        setCalTab("bookings");
                        setCalJump((n) => n + 1);
                        show("calendar");
                      }}
                    />
                  </LayoutPanel>
                ) : (
                  <LayoutPanel
                    width={260}
                    padding={0}
                    label="Desk" /* SideNav draws 260 wide by default; a narrower panel clipped the counts. */
                  >
                    <Nav needs={needs} view={screen} go={show} find={() => setFinding(true)} />
                  </LayoutPanel>
                )
              }
              content={
                <PullRefresh enabled={pullOk}>
                  <React.Fragment key={tick}>{shown}</React.Fragment>
                </PullRefresh>
              }
            />
          )}
        </div>
        <div data-turn="" aria-hidden="true">
          Turn your phone upright
        </div>
      </Daylit.Provider>
      </RefreshContext.Provider>
      </StageRulesCtx.Provider>
      </UnsavedProvider>
    </Theme>
  );
}
