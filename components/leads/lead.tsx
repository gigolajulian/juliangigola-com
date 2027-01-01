"use client";

/* ── the lead page on Astryx ──────────────────────────────────────
 * One lead with every action on it, laid out as header,
 * sections and a timeline rail. Rendered only
 * inside /admin/leads, so Astryx's CSS stays off the site.
 *
 * Header: back, snooze, lost, the rest under ⋯; the next step as the one
 * filled button beside Reply and the templates. Sections: message,
 * session, money, paperwork, proofs, contact, notes. Wide: the timeline
 * in the end panel; narrower: last section. The invoice sheet (design B)
 * and their uploads are plain components of their own, not Astryx.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Layout, LayoutContent, LayoutHeader, HStack, VStack, StackItem, Section } from "@astryxdesign/core/Layout";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { Banner } from "@astryxdesign/core/Banner";
import { Badge } from "@astryxdesign/core/Badge";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Divider } from "@astryxdesign/core/Divider";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { DateInput } from "@astryxdesign/core/DateInput";
import { TimeInput } from "@astryxdesign/core/TimeInput";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Kbd } from "@astryxdesign/core/Kbd";
import { References } from "@/components/desk/references";
import { proofApi, type ProofRow } from "@/lib/proofs/proof-desk";
import { PaperRows } from "@/components/leads/paper-rows";
import { PaperSheet } from "@/components/leads/paper-sheet";
import { ContractBlock } from "@/components/leads/contract";
import { balance, isQuote, overdue } from "@/lib/leads/invoice";
import { paperBy } from "@/lib/leads/paper";
import { endDay, type Size } from "@/lib/leads/lead-desk";
import { abandonNote } from "@/lib/booking/abandon";
import { errorText } from "@/lib/utils";
import type { Enquiry } from "@/lib/leads/enquiry";
import { canonicalEmail } from "@/lib/seal";
import { leadView, standingOf, type LeadView } from "@/lib/leads/lead-view";
import {
  isLate,
  handPayments,
  dealOf,
  isStage,
  leadSummary,
  listStage,
  outcomeOf,
  PAPER,
  PAY_METHODS,
  quoteOk,
  REMIND_MAX,
  STAGES,
  trashDaysLeft,
  type Lead,
  type LeadPatch,
  type LeadSummary,
  type Stage,
  shootTag, suggestLine,
} from "@/lib/leads/leads";
import { fillTemplate, mailable, type Template } from "@/lib/leads/lead-crm";
import { keyTaken, leadKey, typingIn } from "@/lib/leads/lead-keys";
import { depositOfLead, usd } from "@/lib/leads/invoice";
import {
  ago,
  dateTimeLabel,
  dayLabel,
  deskCall,
  dollarsLabel,
  now,
  needsRenewal,
  nextStep,
  isCall,
  isSnoozed,
  plusDays,
  reminderDue,
  sendLeadPatch,
  shootDay,
  stageLabel,
  ymdPT,
} from "@/lib/leads/lead-desk";
import { statusOf } from "@/lib/http";
import { DAY_MS } from "@/lib/time-zone";
import { FailedRetry, LoadingRows } from "@/components/leads/states";
import { adminBlob, adminCall } from "@/lib/admin/admin-call";
import { glyph } from "@/components/desk/chrome";
import { compose, eventSentence, frostBar, isIosDevice, mailto } from "@/components/leads/shared";
import { People } from "@/components/leads/people";
import { ComposeSheet } from "@/components/leads/compose";
import { ENDS } from "@/components/leads/sheets";
import { sessionIso, sessionLabel } from "@/lib/leads/shoot-day";
import { StageBox } from "@/components/leads/stage-box";
import { LEADS_IOS } from "@/lib/flags/leadsios";
import { LEAD_RULES } from "@/lib/flags/leadrules";
import { LEAD_LOOK } from "@/lib/flags/leadlook";
import { leadColor } from "@/lib/leads/stage-color";
import { yesAsked } from "@/lib/leads/deal-rules";
import { useHeld, useHeldText, useUnsaved } from "@/components/leads/unsaved";
import { ChevronGlyph, Fold as LookFold, Initial, Pill, SectionTitle, StageMark } from "@/components/leads/look";
import { LeadMeta, Standing } from "@/components/leads/standing";
import { DONE_DAYS, morningOf, REMINDER_FIRST, type PutOff } from "@/components/leads/triage";
import type { DeskMail } from "@/components/leads/reply";
import { MailLine, refreshMail } from "@/components/leads/mail-state";
import { AskClaude } from "@/components/leads/ask-claude";
import { Galleries } from "@/components/leads/galleries";
import { PlanSection, TaskSection } from "@/components/leads/plan";
import { ResizablePanel } from "@/components/leads/resizable-panel";
import { Cadence, Conversation, LeadStrip, threadOf } from "@/components/leads/conversation";
import type { Said } from "@/lib/leads/reply/thread";
import { SendDoc } from "@/components/leads/send-doc";
import { docOf, docOffer, docToSend, type DocKind, type DocToSend } from "@/lib/leads/doc-send";
import { Asks } from "@/components/leads/asks";
import { DayLead, type DayDesk } from "@/components/leads/daylight-lead";
import { History, MoneyFacts, Month, OVERVIEW_CSS, Panel, Road, Rows, Who } from "@/components/leads/overview";
import { formDateLabel, formFacts } from "@/lib/leads/form-facts";

/** A menu row that opens in a new tab. */
const NEW_TAB = { target: "_blank", rel: "noreferrer" } as const;
const LOST_REASONS = ["Price", "Dates", "No reply", "Went elsewhere", "Not a fit", "Other"];
const ROAD = STAGES.filter((s) => s !== "Lost");
const BackGlyph = glyph(<path d="M19 12H5M11 6l-6 6 6 6" />);
const ClockGlyph = glyph(
  <>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 8v4l3 2" />
  </>,
);
const PlaneGlyph = glyph(<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z" />);
const MailGlyph = glyph(
  <>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M3 7l9 6 9-6" />
  </>,
);

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <Text type="code" size="xsm" color="secondary" weight="medium">
      {children}
    </Text>
  );
}

/** A section title with its actions at the end. */
function Head({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    // Wraps rather than squeezes: on a phone the actions drop under the title at full size (QA #1748, 390px).
    <HStack gap={2} vAlign="center" wrap="wrap">
      <StackItem size="fill">
        <SectionTitle>{title}</SectionTitle>
      </StackItem>
      {children}
    </HStack>
  );
}

/** The one filled button. Under a mouse its words turn to what sending it wins, and the plane flies (WIN_CSS in shared.tsx). */
function Win({ label, win, onClick }: { label: string; win: string; onClick: () => void }) {
  const [over, setOver] = React.useState(false);
  return (
    <span
      className="jg-win"
      style={{ display: "inline-flex" }}
      onPointerEnter={(e) => e.pointerType === "mouse" && setOver(true)}
      onPointerLeave={() => setOver(false)}
    >
      <Button label={over ? win : label} variant="primary" icon={<Icon icon={PlaneGlyph} />} onClick={onClick} />
    </span>
  );
}

/** A folded section's row: its title and one line of what is inside. */
function Fold({ title, note }: { title: string; note?: string }) {
  return (
    <HStack gap={3} vAlign="center">
      <Heading level={2}>{title}</Heading>
      {note ? (
        <Text type="body" size="sm" color="secondary" maxLines={1}>
          {note}
        </Text>
      ) : null}
    </HStack>
  );
}
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A mail link: Mail on iOS, a Gmail compose window elsewhere. */
const mail = (to: string, subject: string, body: string) => (isIosDevice() ? mailto(to, subject, body) : compose(to, subject, body));
/** `YYYY-MM-DDTHH:MM` in his clock, for the reminder fields. */
const localParts = (iso: string) => new Date(Date.parse(iso) - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16).split("T");

/** The whole log and the lead's own last 50, as one list: the log only starts at the day it shipped.
    The site's alert to hello@ about them is left out: it is noise beside their own mail. */
const history = (log: Lead["events"] | null, own: Lead["events"]) => {
  const seen = new Set<string>();
  return [...(log ?? []), ...own]
    .filter((e) => {
      if (e.kind === "mail" && e.mail?.to === "hello@") return false;
      const k = `${e.at}|${e.kind}|${e.ref ?? ""}|${e.note ?? ""}`;
      return !seen.has(k) && !!seen.add(k);
    })
    .sort((a, b) => a.at.localeCompare(b.at));
};

/** One lead as its page reads it: the record, the message it came in with, the whole log and the galleries.
    Loaded once per lead and marked seen; `patch` writes a change and hands the new record to the list. */
function useLeadDetail({
  summary,
  initial,
  onChange,
  reload,
  quick,
  beside,
}: Pick<LeadDeskProps, "summary" | "initial" | "onChange" | "reload" | "quick" | "beside">) {
  // A lead added a moment ago comes in whole: KV may not serve its key yet.
  const [lead, setLead] = React.useState<Lead | null>(initial ?? null);
  const [message, setMessage] = React.useState<Enquiry | null>(null);
  // The reply desk's words for this lead's mail, when the desk is on (`lib/leads/reply/thread.ts`).
  const [said, setSaid] = React.useState<Said[] | undefined>(undefined);
  const [msgKey, setMsgKey] = React.useState<string | null>(null);
  const [proofs, setProofs] = React.useState<ProofRow[]>([]);
  const id = summary.id!;
  // The parts that did not load, named on one line: a failed load never reads as an empty section.
  const [missed, setMissed] = React.useState<string[]>([]);
  // Retry runs the reads again, the whole page's worth.
  const [again, setAgain] = React.useState(0);
  const retry = React.useCallback(() => (setMissed([]), setAgain((n) => n + 1)), []);
  const loaded = React.useCallback(
    (what: string, ok: boolean) => setMissed((m) => (ok ? m.filter((x) => x !== what) : m.includes(what) ? m : [...m, what])),
    [],
  );

  // The rev this screen holds, read at send time (a ref, so `patch` stays stable for the lead).
  // A layout effect: set before the page can be clicked, so a quick click never sends the rev before this one.
  const rev = React.useRef<number | undefined>(undefined);
  React.useLayoutEffect(() => {
    rev.current = lead?.rev;
  }, [lead]);
  // Marked opened or not once here, by the clock below or by hand: the clock leaves it be.
  const read = React.useRef(false);
  // In the desk's own queue where there is one: a Done pressed beside this page waits for what the page is saving.
  const send = quick?.send;
  const patch = React.useCallback(
    async (body: LeadPatch) => {
      if (body.seen !== undefined) read.current = true;
      let next: Lead;
      try {
        next = await (send ? send(id, body, () => rev.current) : sendLeadPatch(id, body, rev.current));
      } catch (e) {
        // Another screen or the server wrote since this one read: take the stored lead, and let the note say so.
        if (statusOf(e) === 409)
          await deskCall<{ lead: Lead }>({ path: `?id=${encodeURIComponent(id)}` })
            .then(({ lead: l }) => (setLead(l), onChange(l)))
            .catch(() => {});
        throw e;
      }
      setLead(next);
      onChange(next);
      // A merge deletes the other record; the list has to drop it.
      if (body.mergeFrom) reload();
      return next;
    },
    [id, onChange, reload, send],
  );
  // The whole activity log (`lib/leads/activity-log.ts`); the lead itself keeps only its last 50 events.
  const [log, setLog] = React.useState<Lead["events"] | null>(null);
  const newest = lead?.events.at(-1)?.at ?? "";
  React.useEffect(() => {
    let live = true;
    deskCall<{ log: Lead["events"] }>({ path: `/log?id=${encodeURIComponent(summary.id ?? "")}` })
      .then((o) => {
        if (live) {
          setLog(o.log);
          loaded("the full timeline", true);
        }
      })
      .catch(() => live && loaded("the full timeline", false));
    return () => {
      live = false;
    };
  }, [summary.id, newest, loaded, again]);

  React.useEffect(() => {
    let live = true;
    deskCall<{ lead: Lead; said?: Said[] }>({ path: `?id=${encodeURIComponent(summary.id ?? "")}` })
      .then(({ lead: l, said: words }) => {
        if (!live) return;
        setLead(l);
        setSaid(words);
        // Their latest words, from the raw row the form stored.
        const ref = [...l.events].reverse().find((e) => e.kind === "inquiry" && e.ref)?.ref;
        if (ref)
          adminCall<{ enquiry: Enquiry }>(`/api/inbox?key=${encodeURIComponent(ref)}`)
            .then((m) => live && (setMessage(m.enquiry), setMsgKey(ref)))
            .catch(() => live && loaded("their message", false));
        if (l.unread && !beside) patch({ seen: true }).catch(() => {});
      })
      .catch(() => live && !initial && loaded("this lead", false));
    proofApi<{ proofs: ProofRow[] }>({ path: "/list" })
      .then((o) => live && setProofs(o.proofs.filter((p) => p.email)))
      .catch(() => live && loaded("galleries", false));
    return () => void (live = false);
    // Once per lead (and per Retry): `patch` is stable for the same id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, again]);

  // Beside the list it is read once he has picked it and stayed: the first one shows on its own, and the keys pass over many.
  const reading = !!beside?.picked && !!lead?.unread;
  React.useEffect(() => {
    if (!reading || read.current) return;
    const t = setTimeout(() => {
      if (read.current) return;
      patch({ seen: true }).catch(() => {});
    }, READ_MS);
    return () => clearTimeout(t);
  }, [reading, patch]);

  // The list has a newer one: an Undo that landed after this page read it. A read that lags the write is not taken.
  const behind = LEAD_LOOK && lead?.rev !== undefined && (summary.rev ?? 0) > lead.rev ? summary.rev : undefined;
  React.useEffect(() => {
    if (behind === undefined) return;
    let live = true;
    deskCall<{ lead: Lead }>({ path: `?id=${encodeURIComponent(id)}` }).then(
      ({ lead: l }) => live && (l.rev ?? 0) >= behind && setLead(l),
      () => {},
    );
    return () => void (live = false);
  }, [behind, id]);

  /** The lead as another route just wrote it (a contract sent): this screen holds that version now. */
  const take = (l: Lead) => {
    setLead(l);
    onChange(l);
  };
  return { lead, message, said, msgKey, proofs, log, missed, retry, patch, take };
}

/** How long a lead picked beside the list is looked at before it counts as opened. */
const READ_MS = 800;

type Editing =
  "contact" | "quote" | "remind" | "licence" | "snooze" | "merge" | "invoice" | "quoteDoc" | "deliver" | "payment" | `pay:${string}` | `edit:${string}` | `send:${string}` | null;

/** The lead page's actions that do more than one PATCH: snooze, archive and stage (also on keys:
    R reply, S snooze, E archive, T task, 1 to 9 stage), and cancelling or marking a no-show on the booking the site made.
    It owns which form is open; `run` reports a promise in the note, and the `run` it hands back also closes the form once it lands. */
function useLeadActions({
  view,
  lead,
  patch,
  report,
  reload,
  putOff,
  summary,
  beside,
}: {
  /** Beside the list the keys are the list's. */
  beside: boolean;
  view: LeadView;
  summary: LeadSummary;
  lead: Lead | null;
  patch: (b: LeadPatch) => Promise<Lead>;
  /** Shows the outcome of a lead change in the desk note. */
  report: (p: Promise<unknown>, ok?: string) => unknown;
  reload: () => void;
  /** Triage by keyboard is on (lib/flags/leadkeys.ts): E is Done, H is Snooze too, Z undoes. Archive is in the menu. */
  putOff?: Pick<PutOff, "remember" | "take">;
}) {
  const [editing, setForm] = React.useState<Editing>(null);
  /** A send counts down or goes out in the open form: no key, and nothing saved beside it, takes the form away and drops the send. */
  const going = React.useRef(false);
  const setEditing: typeof setForm = (v) => void (going.current || setForm(v));
  const [addingTask, setAddingTask] = React.useState(false);
  // `report`, then close the open editor once the change lands.
  // Any other change (a stage, a yes) leaves a form with text in it open. `form`: the change is that form's own save.
  const { any: typed } = useHeldText();
  const run = (p: Promise<unknown>, ok?: string, form = false) => {
    const out = report(p, ok);
    p.then(
      () => (form || !typed) && setEditing(null),
      () => {},
    );
    return out;
  };
  const { l, booked, which, first } = view;
  const snoozeFor = (d: number) => run(patch({ snoozeUntil: new Date(now() + d * DAY_MS).toISOString() }), "Snoozed.");
  const archive = () => run(patch({ archive: !l.archivedAt }), l.archivedAt ? "Back in the list." : "Archived.");
  // A lead just moved to Quoted: the page brings up its "back on" day.
  const [justQuoted, setJustQuoted] = React.useState(false);
  const setStage = (s: Stage) => {
    if (l.stage === s && !l.outcome) return;
    const p = patch({ stage: s });
    run(p);
    p.then(
      () => setJustQuoted(s === "Quoted"),
      () => {},
    );
  };

  // Done, a snooze or an undo by key: one at a time, so a second press never goes out on top of the first.
  const saving = React.useRef(false);
  const byKey = (p: Promise<Lead>, ok: string) => {
    saving.current = true;
    run(p, ok);
    return p.finally(() => (saving.current = false));
  };
  const putBy = (days: number, ok: string) => {
    if (saving.current) return;
    const before = summary;
    if (reminderDue(summary)) return report(Promise.reject(new Error(REMINDER_FIRST)));
    byKey(patch({ snoozeUntil: new Date(now() + days * DAY_MS).toISOString() }), ok).then(
      (after) => putOff!.remember(before, after),
      () => {},
    );
  };
  const undoBy = () => {
    if (saving.current) return;
    const body = putOff!.take(summary.id!, l.snoozeUntil);
    if (typeof body === "string") return report(Promise.resolve(), body);
    byKey(patch(body), "Undone.").catch(() => {});
  };

  const replyLink = React.useRef<HTMLAnchorElement>(null);
  // Layout: a key pressed right after the page changes acts on what the page shows, not on what it showed.
  React.useLayoutEffect(() => {
    if (beside) return;
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (putOff && (e.repeat || keyTaken(e)))) return;
      const k = leadKey(e, typingIn(e.target), editing === "snooze", !!putOff);
      if (k?.do === "reply" && replyLink.current) replyLink.current.click();
      else if (k?.do === "snooze") setEditing((v) => (v === "snooze" ? null : "snooze"));
      else if (k?.do === "snoozeFor" && putOff) putBy(k.days, "Snoozed.");
      else if (k?.do === "snoozeFor") snoozeFor(k.days);
      else if (k?.do === "done" && !l.trashedAt) putBy(DONE_DAYS, `Done. Back in ${DONE_DAYS} days, or when they write.`);
      else if (k?.do === "undo") undoBy();
      else if (k?.do === "archive" && !l.trashedAt) archive();
      else if (k?.do === "task" && lead) setAddingTask(true);
      else if (k?.do === "stage") setStage(STAGES[k.at]);
      else if (k?.do === "close" && editing) setEditing(null);
      else return;
      e.preventDefault();
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  });

  const desk = (action: "cancel-mine" | "no-show", ok: string) =>
    run(adminCall(`/api/booking/${booked}/desk`, { method: "POST", body: JSON.stringify({ action }) }).then(reload), ok);
  const cancelMine = () => {
    if (
      window.confirm(
        `Cancel ${which}? The event leaves the calendar, the deposit is refunded in full through Stripe, and ${first} is emailed.`,
      )
    )
      desk("cancel-mine", "Cancelled and refunded.");
  };
  const noShow = () => {
    if (
      window.confirm(`Mark ${which} as a no-show? It is logged here and mailed to hello@. Nothing is refunded and ${first} is not emailed.`)
    )
      desk("no-show", "Marked a no-show.");
  };
  const hold = (on: boolean) => void (going.current = on);
  return { editing, setEditing, hold, addingTask, setAddingTask, run, snoozeFor, archive, setStage, justQuoted, replyLink, cancelMine, noShow };
}
type LeadActions = ReturnType<typeof useLeadActions>;
type SnoozeItem = { label: string; onClick: () => void } | { type: "divider" };

/** The header's ⋯ menu. On a phone it also carries snooze and lost, which the header drops there. */
function LeadMoreMenu({
  view,
  lead,
  actions,
  patch,
  snoozeItems,
  phone,
  canMerge,
  onBack,
  setNote,
  openPage,
}: {
  /** Beside the list: the same lead on a page of its own. */
  openPage?: () => void;
  view: LeadView;
  lead: Lead | null;
  actions: LeadActions;
  patch: (b: LeadPatch) => Promise<Lead>;
  snoozeItems: SnoozeItem[];
  phone: boolean;
  canMerge: boolean;
  onBack: () => void;
  setNote: (text: string) => void;
}) {
  const { l, booked, ahead } = view;
  const { setStage, archive, setEditing, cancelMine, noShow, run } = actions;
  return (
    <MoreMenu
      size="sm"
      alignment="end"
      items={[
        ...(phone
          ? [
              {
                type: "section" as const,
                title: "Snooze",
                items: snoozeItems.filter((i): i is { label: string; onClick: () => void } => "label" in i),
              },
            ]
          : []),
        ...(openPage ? [{ label: "Open on its own page", onClick: openPage }] : []),
        // Under the rules, who said no is picked beside the stage.
        ...((phone || LEAD_LOOK) && !LEAD_RULES ? [{ label: "Mark as lost", onClick: () => setStage("Lost") }] : []),
        ...(l.trashedAt ? [] : [{ label: l.archivedAt ? "Unarchive" : "Archive", onClick: archive }]),
        { label: "Mark unread", onClick: () => patch({ seen: false }).then(onBack, (e: unknown) => setNote(errorText(e))) },
        ...(canMerge ? [{ label: "Merge with another record", onClick: () => setEditing("merge") }] : []),
        ...(booked
          ? [ahead ? { label: "Cancel and refund in full", onClick: cancelMine } : { label: "Mark as no-show", onClick: noShow }]
          : []),
        ...(mailable(l.email)
          ? [
              {
                label: "Export their data",
                onClick: () =>
                  exportData(l.email).then(
                    () => setNote("Exported. Read it before you send it."),
                    (e: unknown) => setNote(errorText(e)),
                  ),
              },
            ]
          : []),
        ...(lead?.drive?.folder
          ? [{ label: "Open Drive folder", href: `https://drive.google.com/drive/folders/${lead.drive.folder}`, ...NEW_TAB }]
          : []),
        ...(lead?.drive?.crew
          ? [{ label: "Open crew drive", href: `https://drive.google.com/drive/folders/${lead.drive.crew}`, ...NEW_TAB }]
          : []),
        { type: "divider" as const },
        {
          label: l.trashedAt ? "Recover" : "Move to trash",
          variant: (l.trashedAt ? "default" : "destructive") as "default" | "destructive",
          onClick: () => run(patch({ trash: !l.trashedAt }), l.trashedAt ? "Recovered." : "In the trash."),
        },
      ]}
    />
  );
}

/** A privacy request: everything on record for the address as one JSON file (`app/api/leads/export`), for him to read and send. */
async function exportData(email: string) {
  const blob = await adminBlob("/api/leads/export", "Export failed", { email });
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), {
    href: url,
    download: `my-data-juliangigola-${new Date().toISOString().slice(0, 10)}.json`,
  }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Reply: the next step as the one filled button, Gmail, the templates and the booking link. Only for a lead with a mail address. */
function LeadReplyBar({
  view,
  templates,
  message,
  replyLink,
  onSent,
  onWrite,
  draft,
  openDraft,
  quiet,
  hide,
}: {
  /** What the page has in its own reply box already, or must not offer now. */
  hide?: { send: boolean; write: boolean };
  /** The page has its filled button already: the step's Send. */
  quiet?: boolean;
  view: LeadView;
  templates: Template[];
  message: Enquiry | null;
  replyLink: React.RefObject<HTMLAnchorElement | null>;
  onSent: () => void;
  /** Opens the compose sheet with this subject and message. */
  onWrite: (start: { subject: string; text: string }) => void;
  /** The Mail tab's AI draft for this lead, when one exists: Write reply opens it there, not a template. */
  draft?: DeskMail | null;
  openDraft?: (id: string) => void;
}) {
  const { l, first, primary } = view;
  const replyHref = mail(l.email, `Re: your ${l.kind ?? "shoot"} inquiry`, `Hi ${first},\n\n`);
  const bookHref = mail(l.email, "Booking a time", `Hi ${first},\n\nYou can pick a time here: https://juliangigola.com/book\n\n`);
  const usable = templates.filter((t) => t.id !== "renew" || l.licence);
  return (
    <HStack gap={2} wrap="wrap">
      {hide?.send ? null : primary ? (
        <Win label={primary.label} win={primary.win} onClick={() => onWrite({ subject: primary.mail[1], text: primary.mail[2] })} />
      ) : null}
      {/* Beside a step's own mail, a plain reply too. */}
      {hide?.write || (primary && !LEAD_LOOK && !hide) ? null : (
        <Button
          label="Write reply"
          variant={primary || quiet || hide?.send ? "secondary" : "primary"}
          icon={<Icon icon={PlaneGlyph} />}
          onClick={() =>
            draft && openDraft
              ? openDraft(draft.id)
              : onWrite({ subject: `Re: your ${l.kind ?? "shoot"} inquiry`, text: `Hi ${first},\n\n` })
          }
        />
      )}
      <a ref={replyLink} href={replyHref} target="_blank" rel="noreferrer" hidden aria-hidden="true" tabIndex={-1} onClick={onSent} />
      <Button
        label="Reply in Gmail"
        variant="secondary"
        icon={<Icon icon={MailGlyph} />}
        href={replyHref}
        target="_blank"
        rel="noreferrer"
        onClick={onSent}
      />
      <DropdownMenu
        button={{ label: "Template", variant: "secondary" }}
        items={[
          ...(usable.length
            ? [
                {
                  type: "section" as const,
                  title: "Reply with a template",
                  items: usable.map((t) => ({
                    label: t.name,
                    href: mail(l.email, fillTemplate(t.subject, l), fillTemplate(t.body, l)),
                    ...NEW_TAB,
                    onClick: onSent,
                  })),
                },
                { type: "divider" as const },
              ]
            : []),
          ...(isIosDevice()
            ? [
                {
                  label: "Reply in Mail",
                  href: mailto(
                    l.email,
                    `Re: your ${l.kind ?? "shoot"} inquiry`,
                    `Hi ${first},\n\n`,
                    message ? { name: message.name, at: message.at, text: message.message } : undefined,
                  ),
                  onClick: onSent,
                },
              ]
            : []),
          { label: "Send booking link", href: bookHref, ...NEW_TAB },
        ]}
      />
    </HStack>
  );
}

/** The lead page's keys, on a wide screen. */
function KeyHints({ triage }: { triage: boolean }) {
  return (
    <Text type="supporting" color="secondary">
      <Kbd keys="r" /> reply ·{" "}
      {triage ? (
        <>
          <Kbd keys="h" /> or <Kbd keys="s" /> snooze · <Kbd keys="e" /> done · <Kbd keys="z" /> undo · archive is in the menu
        </>
      ) : (
        <>
          <Kbd keys="s" /> snooze · <Kbd keys="e" /> archive
        </>
      )}{" "}
      · <Kbd keys="t" /> task · <Kbd keys="1" />–
      <Kbd keys="9" /> stage
    </Text>
  );
}

/** Every event, newest first, then where the lead came from. Wide: the end panel, with the keys; narrower: a folded section. */
function LeadTimeline({
  view,
  lead,
  log,
  message,
  wide,
  triage,
}: {
  view: LeadView;
  lead: Lead | null;
  log: Lead["events"] | null;
  message: Enquiry | null;
  wide: boolean;
  /** The keys are the triage ones (lib/flags/leadkeys.ts). */
  triage: boolean;
}) {
  const { l } = view;
  return (
    <VStack gap={4}>
      {wide ? <SectionTitle>Timeline</SectionTitle> : null}
      {lead ? (
        <VStack gap={4}>
          {history(log, lead.events)
            .reverse()
            .map((e, i) => (
              <VStack key={i} gap={0}>
                <Eyebrow>{dayLabel(e.at).toUpperCase()}</Eyebrow>
                <Text type="body">{eventSentence(e)}</Text>
              </VStack>
            ))}
        </VStack>
      ) : (
        <Eyebrow>LOADING</Eyebrow>
      )}
      <Divider />
      <MetadataList>
        <MetadataListItem label="First seen">{dateTimeLabel(l.firstAt)}</MetadataListItem>
        {l.when ? <MetadataListItem label="Booked for">{dateTimeLabel(l.when)}</MetadataListItem> : null}
        {lead?.source ? <MetadataListItem label="Came from">{lead.source}</MetadataListItem> : null}
        {message?.context?.referrer || message?.context?.landing ? (
          <MetadataListItem label="Landed from">
            {[message.context.referrer, message.context.landing].filter(Boolean).join(", ")}
          </MetadataListItem>
        ) : null}
      </MetadataList>
      {wide ? <KeyHints triage={triage} /> : null}
    </VStack>
  );
}

/** A quote's own snooze, beside its follow-up marks: the morning (9:00 Pacific) it comes back if they have not written.
    `show`: the quote was just sent, so the page scrolls to it. */
function BackOn({ until, show, onPick }: { until?: string; show: boolean; onPick: (iso: string) => void }) {
  const box = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (show) box.current?.scrollIntoView?.({ block: "center" });
  }, [show]);
  return (
    <div ref={box}>
      <DateInput
        label="If they don't reply, back on"
        size="sm"
        format="date"
        value={until && Date.parse(until) > now() ? (ymdPT(Date.parse(until)) as never) : undefined}
        min={plusDays(ymdPT(), 1) as never}
        onChange={(v) => {
          if (!v) return;
          onPick(morningOf(v));
        }}
      />
    </div>
  );
}

/** What to do now, first on the page, with how long it has waited. `reply` sits beside it (none on a phone, where it is the bottom bar). */
function LeadNextCard({
  view,
  reply,
  lead,
  backOn,
  phone,
  bare,
}: {
  /** In the overview's step panel, which is its card. */
  bare?: boolean;
  view: LeadView;
  reply: React.ReactNode;
  lead: Lead | null;
  /** The quote's "back on" day (`BackOn`), under its marks. */
  backOn?: React.ReactNode;
  /** On a phone the card carries the step's button and Snooze itself; `do` is the step, `snoozeItems` the menu. */
  phone?: { do: (() => void) | null; label: string; snoozeItems: SnoozeItem[] };
}) {
  const { l, step, late, nudgeStep } = view;
  const body = (
      <HStack gap={4} vAlign="center" wrap="wrap">
        <StackItem size="fill">
          <VStack gap={1}>
            <Text type="supporting" color="secondary">
              Next step
            </Text>
            <Heading level={2}>{step ?? (l.stage === "Quoted" ? "Waiting on them" : bare ? "Nothing due now" : "Reply")}</Heading>
            {late ? (
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Badge label={`${ago(l.stageAt)} waiting`} variant="warning" />
                <Text type="body" size="sm" color="secondary">
                  {l.stage === "Quoted"
                    ? nudgeStep === "Hit them up"
                      ? "Three nudges, no answer. Reach them yourself: text, call or DM."
                      : "The quote has had no answer."
                    : "It has had no reply yet."}
                </Text>
              </HStack>
            ) : null}
            {lead ? <Cadence l={lead} /> : null}
            {backOn}
            {phone ? (
              <HStack gap={2}>
                {phone.do ? <Button label={phone.label} variant="secondary" onClick={phone.do} /> : null}
                <DropdownMenu button={{ label: "Snooze", variant: "ghost" }} items={phone.snoozeItems} />
              </HStack>
            ) : null}
          </VStack>
        </StackItem>
        {reply}
      </HStack>
  );
  return bare ? body : <Card padding={3}>{body}</Card>;
}

/** An action asked for from the ⌘K palette; `n` makes each ask new. */
export type LeadAsk = { do: "task" | "invoice"; n: number };

type LeadDeskProps = {
  putOff?: Pick<PutOff, "remember" | "take">;
  /** The new look (lib/flags/leadlook.ts): Done and Snooze with the desk's undo, and its queue for this page's saves. */
  quick?: Pick<PutOff, "done" | "snooze" | "send">;
  /** Shown beside Your move, not on its own page. `picked`: he chose it, so it counts as opened. */
  beside?: { picked: boolean; openPage: () => void };
  /** The page Back goes to. */
  backTo?: string;
  /** The desk in color (lib/flags/deskcolor.ts): the lead's card tops the page. */
  color?: boolean;
  /** Daylight (lib/flags/daylight.ts): the page as one line of time. */
  day?: DayDesk;
  draft?: DeskMail | null;
  openDraft?: (id: string) => void;
  ask?: LeadAsk | null;
  toProofs?: (token?: string) => void;
  summary: LeadSummary;
  initial?: Lead | null;
  onChange: (l: Lead) => void;
  onBack: () => void;
  reload: () => void;
  templates: Template[];
  others: LeadSummary[];
  size: Size;
};

export function LeadDesk({
  summary,
  initial,
  onChange,
  onBack,
  reload,
  templates,
  others,
  size,
  toProofs,
  ask,
  draft,
  openDraft,
  putOff,
  quick,
  beside,
  backTo = "Leads",
  color = false,
  day,
}: LeadDeskProps) {
  const { any: typed, leave } = useHeldText();
  const [asked, setAsked] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [writing, setWriting] = React.useState<{ subject: string; text: string; n: number; /** The canceled invoice this mail tells them of. */ told?: string } | null>(null);
  const { lead, message, said, msgKey, proofs, log, missed, retry, patch, take } = useLeadDetail({ summary, initial, onChange, reload, quick, beside });
  const read = leadView(lead, summary, templates, now());
  // The record does not say who wrote last, its summary does: beside the list this step and the row's are the same.
  const view = LEAD_LOOK && lead ? { ...read, step: nextStep(leadSummary(lead)) } : read;
  const actions = useLeadActions({
    view,
    lead,
    patch,
    report: (p, ok) => p.then(() => setNote(ok ?? null)).catch((e: unknown) => setNote(errorText(e))),
    reload,
    putOff,
    summary,
    beside: !!beside,
  });
  const { editing, setEditing, addingTask, setAddingTask, run, snoozeFor, setStage, justQuoted, replyLink } = actions;

  // A new ask from the palette opens its form, once (state adjusted in render, not an effect).
  const [seenAsk, setSeenAsk] = React.useState(ask?.n);
  if (ask && ask.n !== seenAsk) {
    setSeenAsk(ask.n);
    if (ask.do === "task") setAddingTask(true);
    else setEditing("invoice");
  }
  const { l, mailOk, ig, late, step, paidAt, invoiced, owed, giftFull } = view;
  // What their form says that his fields miss: shown as theirs, never written over what he typed.
  const form = formFacts(message);
  const phone = view.phone ?? form.phone;
  // The client's galleries: sent to the lead's address or to any of its people.
  const theirs = new Set([l.email, ...(lead?.people ?? []).map((p) => p.email)].map(canonicalEmail));
  const galleries = proofs.filter((p) => theirs.has(canonicalEmail(p.email!)));

  const phoneSize = size === "phone";
  // The overview's full sections, opened from their panels, and a paper he asked for ahead of its step.
  const [section, setSection] = React.useState<"money" | "session" | "papers" | null>(null);
  const [want, setWant] = React.useState<DocKind | null>(null);
  // Ask Claude's answer is open: its button is the one filled button, the reply bar's goes quiet.
  const [asking, setAsking] = React.useState(false);
  // The paper on its way out: a stage changed by key or by the sync meanwhile does not take the step off the page.
  const [going, setGoing] = React.useState<DocToSend | null>(null);
  const sending = lead && color && !LEAD_LOOK ? (going ?? (want ? docOf(lead, want, now()) : docToSend(lead, now()))) : null;
  const snoozeItems: SnoozeItem[] = [
    { label: "1 day", onClick: () => snoozeFor(1) },
    { label: "3 days", onClick: () => snoozeFor(3) },
    { label: "1 week", onClick: () => snoozeFor(7) },
    { label: "Pick a date", onClick: () => setEditing("snooze") },
    ...(isSnoozed(l)
      ? [{ type: "divider" as const }, { label: "Unsnooze", onClick: () => run(patch({ snoozeUntil: "" }), "Unsnoozed.") }]
      : []),
  ];
  const more = (
    <LeadMoreMenu
      view={view}
      lead={lead}
      actions={actions}
      patch={patch}
      snoozeItems={snoozeItems}
      phone={phoneSize && !LEAD_LOOK}
      openPage={beside?.openPage}
      canMerge={others.length > 0}
      onBack={onBack}
      setNote={setNote}
    />
  );
  const barOf = (hide?: { send: boolean; write: boolean }) => mailOk ? (
    <LeadReplyBar
      view={view}
      hide={hide}
      templates={templates}
      message={message}
      replyLink={replyLink}
      quiet={!!sending || asking}
      onSent={() => setAsked(true)}
      draft={draft}
      openDraft={openDraft}
      onWrite={(start) => setWriting({ ...start, n: (writing?.n ?? 0) + 1 })}
    />
  ) : null;
  const reply = barOf();
  // Their last mail in Gmail, so his reply lands in its thread.
  const replyTo = lead?.events.findLast((e) => e.kind === "wrote")?.ref;
  const sheet =
    mailOk && writing ? (
      <ComposeSheet
        key={writing.n}
        isOpen
        onOpenChange={(open) => !open && setWriting(null)}
        lead={l}
        templates={templates}
        start={writing}
        replyTo={replyTo}
        sheet={LEADS_IOS && phoneSize}
        onSent={(say) => {
          setAsked(true);
          setNote(say);
          refreshMail();
          if (writing.told) run(patch({ invoiceCancel: { no: writing.told, what: "told" } }), say);
        }}
      />
    ) : null;
  const timeline = <LeadTimeline view={view} lead={lead} log={log} message={message} wide={size === "wide" && !beside} triage={!!putOff} />;

  const at0 = ROAD.indexOf(listStage(l) as (typeof ROAD)[number]);

  const [contactOpen, setContactOpen] = React.useState(false);
  // What to do now, first on the page. On a phone its buttons sit in the bar at the bottom.
  // A quote keeps the card, so its cadence shows between nudges too.
  const { primary } = view;
  const doStep = !mailOk
    ? null
    : () =>
        primary
          ? setWriting({ subject: primary.mail[1], text: primary.mail[2], n: (writing?.n ?? 0) + 1 })
          : draft && openDraft
            ? openDraft(draft.id)
            : setWriting({ subject: `Re: your ${l.kind ?? "shoot"} inquiry`, text: `Hi ${view.first},\n\n`, n: (writing?.n ?? 0) + 1 });
  // The overview (the desk in color): one page of panels, the step first.
  const overview = color && !LEAD_LOOK;
  const backOn =
    LEAD_RULES && lead && listStage(l) === "Quoted" ? (
      <BackOn
        until={l.ifNoReply ? l.snoozeUntil : undefined}
        show={justQuoted}
        onPick={(iso) => run(patch({ snoozeUntil: iso, ifNoReply: true }), `Back on ${dayLabel(iso)} if they don't reply.`)}
      />
    ) : null;
  const nextCard =
    overview || step || late || listStage(l) === "Quoted" ? (
      <LeadNextCard
        view={view}
        bare={overview}
        reply={overview || (phoneSize && !LEAD_LOOK) ? null : reply}
        lead={lead}
        backOn={
          backOn
        }
        phone={phoneSize && !LEAD_LOOK && !overview ? { do: doStep, label: primary?.label ?? "Write reply", snoozeItems } : undefined}
      />
    ) : null;
  // Ask Claude, in the step on every layout: "Back on" snoozes to that morning, a paper opens in place where the page can.
  const askClaude = (
    <AskClaude
      id={summary.id!}
      to={mailOk ? l.email : null}
      replyTo={replyTo}
      onWait={(day) => void run(patch({ snoozeUntil: morningOf(day) }), `Back on ${dayLabel(`${day}T12:00:00`)}.`)}
      onPaper={overview ? (kind) => leave() && setWant(kind) : undefined}
      onSaved={() => (retry(), refreshMail())}
      onOpen={setAsking}
    />
  );
  // Red on its card in the list, so red on its card here.
  const billLate = !!lead?.invoices?.some((i) => overdue(i, ymdPT())) || !!lead?.tasks?.some((t) => !t.doneAt && t.due && t.due < ymdPT());
  // The page's parts, laid out twice below: as it was, and as the new look (lib/flags/leadlook.ts).
  const notices = (
    <>
      {note ? (
        <Text type="code" size="sm" color="secondary" role="status">
          {note}
        </Text>
      ) : null}
      {missed.length ? <FailedRetry what={missed.join(", ")} rows={0} onRetry={retry} /> : null}
      {l.trashedAt ? (
        <Banner
          status="warning"
          title="In the trash"
          description={`Deleted for good in ${Math.max(1, trashDaysLeft(l.trashedAt, now()))} days unless recovered.`}
          endContent={
            <Button label="Recover" variant="secondary" size="sm" onClick={() => run(patch({ trash: false }), "Recovered.")} />
          }
        />
      ) : null}
      {l.flags?.includes("stuck") ? (
        <Banner
          status="error"
          title="A deposit was paid but not booked"
          description="Refund or rebook it in Stripe, or send the booking link."
          endContent={
            lead?.deposit ? (
              <Button label="Open Stripe" variant="secondary" size="sm" href={lead.deposit} target="_blank" rel="noreferrer" />
            ) : undefined
          }
        />
      ) : null}
      {l.abandoned ? (
        <Banner
          status="info"
          title="Left the booking"
          description={`${abandonNote(l.abandoned.slug, l.abandoned.slot, l.abandoned.extras)}. They typed their email on the details step and did not go on to the deposit.${
            l.abandoned.mailed ? ` The follow-up email went out ${dayLabel(l.abandoned.mailed)}.` : ""
          }`}
        />
      ) : null}
      {needsRenewal(l) && l.licence ? (
        <Banner status="info" title={`Licence ends ${endDay(l.licence.end)}`} description={l.licence.use} />
      ) : null}
      {asked && listStage(l) === "Inquiry" ? (
        <Banner
          status="info"
          title="Sent it?"
          endContent={
            <Button
              label="Mark as Replied"
              variant="secondary"
              size="sm"
              onClick={() => run(patch({ stage: "Replied" }).then(() => setAsked(false)))}
            />
          }
        />
      ) : null}
      {editing === "snooze" ? (
        <Banner
          status="info"
          title="Snooze until"
          isDismissable
          onDismiss={() => setEditing(null)}
          endContent={
            <DateInput
              label="Snooze until"
              isLabelHidden
              size="sm"
              min={new Date(now() + DAY_MS).toISOString().slice(0, 10) as never}
              onChange={(v) => v && run(patch({ snoozeUntil: new Date(`${v}T09:00:00`).toISOString() }), "Snoozed.")}
            />
          }
        />
      ) : null}
      {editing === "merge" ? (
        <Merge others={others} onMerge={(other) => run(patch({ mergeFrom: other }), "Merged.")} onClose={() => setEditing(null)} />
      ) : null}
    </>
  );
  const stageRow = (
    <VStack gap={3}>
      {LEAD_RULES && lead ? (
        <StageBox lead={lead} log={log} setStage={setStage} setShoot={(on) => patch({ shootOn: on })} />
      ) : null}
      <HStack gap={4} vAlign="end" wrap="wrap">
        {LEAD_RULES ? null : (
          <>
            <StackItem size="fill">
              <VStack gap={1}>
                <HStack gap={2} vAlign="center">
                  <StackItem size="fill">
                    <Text type="label">{stageLabel(l)}</Text>
                  </StackItem>
                  {at0 >= 0 ? (
                    <Text type="code" size="xsm" color="secondary">
                      {at0 + 1} of {ROAD.length}
                    </Text>
                  ) : null}
                </HStack>
                {at0 >= 0 ? <ProgressBar label="Stage" isLabelHidden value={at0 + 1} max={ROAD.length} /> : null}
              </VStack>
            </StackItem>
            <Selector
              label="Stage"
              isLabelHidden
              size="sm"
              variant="secondary"
              value={l.stage}
              onChange={(v) => isStage(v) && setStage(v)}
              options={[...STAGES]}
            />
          </>
        )}
        {/* A stored outcome can be opened again with the rules off too. */}
        {l.stage === "Lost" ? null : l.outcome ? (
          <Button label="Reopen" variant="secondary" size="sm" onClick={() => run(patch({ outcome: null }), "Reopened.")} />
        ) : LEAD_RULES ? (
          ENDS.map(([outcome, label]) => (
            <Button key={outcome} label={label} variant="ghost" size="sm" onClick={() => run(patch({ outcome }), "Closed.")} />
          ))
        ) : null}
        <Selector
          label="Deal"
          isLabelHidden
          size="sm"
          variant="secondary"
          value={dealOf(l) === "collab" ? "Collab" : "Paid"}
          onChange={(v) => {
            const d = v === "Collab" ? "collab" : "paid";
            if (d !== dealOf(l)) run(patch({ deal: d }), `Marked ${d}.`);
          }}
          options={["Paid", "Collab"]}
        />
        {LEAD_RULES && !LEAD_LOOK && lead && listStage(l) === "Quoted" ? (
          <Button
            label={lead.quoteYes ? `Said yes ${dayLabel(lead.quoteYes)}` : "They said yes"}
            variant={lead.quoteYes ? "ghost" : "secondary"}
            size="sm"
            onClick={() => run(patch({ quoteYes: !lead.quoteYes }), lead.quoteYes ? "Yes taken back." : "They said yes.")}
          />
        ) : null}
        {listStage(l) === "Lost" ? (
          <Selector
            label={l.outcome === "declined" ? "Why I said no" : "Why it was lost"}
            isLabelHidden
            size="sm"
            variant="secondary"
            placeholder={l.outcome === "declined" ? "Why I said no" : "Why it was lost"}
            value={lead?.lostReason || undefined}
            onChange={(v) => run(patch({ lostReason: v }), "Saved.")}
            options={LOST_REASONS}
          />
        ) : null}
      </HStack>
    </VStack>
  );
  // The message itself reads first in Conversation once the lead is in; its uploads stay here.
  const uploads = message && (!lead || (msgKey && (message.files?.length || message.picks?.length))) ? (
    <VStack gap={3}>
      <Head title={lead ? "Their uploads" : "Their message"}>
        <Eyebrow>{dateTimeLabel(message.at).toUpperCase()}</Eyebrow>
      </Head>
      {!lead && message.detail ? (
        <Text type="body" color="secondary">
          {message.detail}
        </Text>
      ) : null}
      {lead ? null : <Text type="body">{message.message}</Text>}
      {/* Their uploads come through /api/inbox with the same key as everything here; never a public URL. */}
      {msgKey && (message.files?.length || message.picks?.length) ? <References msgKey={msgKey} enquiry={message} /> : null}
    </VStack>
  ) : null;
  const payFor = editing?.startsWith("pay:") ? lead?.invoices?.find((v) => v.no === editing.slice(4)) : undefined;
  // The full form of a quote or an invoice, in place of the money section: a new one, or one made before and not sent.
  const [paperHow, paperNo] = editing?.startsWith("edit:") ? ["edit" as const, editing.slice(5)] : editing?.startsWith("send:") ? ["send" as const, editing.slice(5)] : [];
  const paperOf = paperNo && lead ? paperBy(lead, paperNo) : undefined;
  const paperForm =
    lead && (editing === "invoice" || editing === "quoteDoc" || paperOf) ? (
      <PaperSheet
        key={editing}
        quote={editing === "quoteDoc" || (!!paperOf && isQuote(paperOf))}
        paper={paperOf}
        open={paperHow}
        l={l}
        full={lead}
        patch={patch}
        replyTo={replyTo}
        onLead={(after) => {
          if (after) take(after);
          else retry();
          refreshMail();
        }}
        hold={actions.hold}
        done={() => {
          setEditing(null);
          // The form under the focus is going: back to the section it opened over.
          requestAnimationFrame(() => (document.querySelector<HTMLElement>(".jgo-full") ?? document.querySelector<HTMLElement>('.jgo [aria-label="Edit money"]'))?.focus());
        }}
      />
    ) : null;
  const money = paperForm ?? (
    <VStack gap={3}>
      <Head title="Money">
        <Button
          // The price he quoted, a number on the lead; "New quote" below is the document.
          label="Quoted price"
          variant="ghost"
          size="sm"
          isDisabled={!lead}
          onClick={() => setEditing("quote")}
        />
        <Button label="Log payment" variant="ghost" size="sm" isDisabled={!lead} onClick={() => setEditing("payment")} />
        <Button label="New quote" variant="ghost" size="sm" isDisabled={!lead} onClick={() => setEditing("quoteDoc")} />
        <Button label="New invoice" variant="secondary" size="sm" isDisabled={!lead} onClick={() => setEditing("invoice")} />
      </Head>
      {editing === "payment" ? (
        <PaymentForm onSave={(p) => run(patch({ payment: p }), "Payment logged.", true)} onCancel={() => setEditing(null)} />
      ) : null}
      {editing === "quote" ? (
        <QuoteForm
          value={lead?.quote}
          onSave={(n) => run(patch({ quote: n }), "Quote saved.", true)}
          onCancel={() => setEditing(null)}
        />
      ) : null}
      <MetadataList>
        <MetadataListItem label="Quoted price">
          {lead?.quote !== undefined ? <Text type="code">{usd(lead.quote)}</Text> : <Text color="secondary">None yet</Text>}
        </MetadataListItem>
        <MetadataListItem label="Deposit">
          {lead?.deposit ? (
            <HStack gap={2} vAlign="center">
              <StackItem size="fill">
                <Text type="code">
                  {giftFull ? "Paid in full by gift" : `${usd(depositOfLead(lead))} paid`}
                  {paidAt ? `, ${dayLabel(paidAt)}` : ""}
                </Text>
              </StackItem>
              <Button label="Stripe" variant="ghost" size="sm" href={lead.deposit} target="_blank" rel="noreferrer" />
            </HStack>
          ) : (
            <Text color="secondary">None</Text>
          )}
        </MetadataListItem>
        {lead
          ? handPayments(lead.events).map((e) => (
              <MetadataListItem key={e.ref} label="Paid">
                <HStack gap={2} vAlign="center">
                  <StackItem size="fill">
                    <Text type="code">
                      {usd(e.amount ?? 0)}, {e.note}, {dayLabel(e.at)}
                    </Text>
                  </StackItem>
                  <StackItem size="static">
                    <Button
                      label="Undo"
                      variant="ghost"
                      size="sm"
                      onClick={() => run(patch({ payment: { undo: e.ref } }), "Payment undone.")}
                    />
                  </StackItem>
                </HStack>
              </MetadataListItem>
            ))
          : null}
        {invoiced !== undefined ? (
          <MetadataListItem label="Invoiced">
            <Text type="code">{usd(invoiced)}</Text>
          </MetadataListItem>
        ) : null}
        {owed !== undefined ? (
          <MetadataListItem label="Balance">
            <Text type="code" weight="bold" color="accent">
              {usd(owed)}
            </Text>
          </MetadataListItem>
        ) : null}
        <MetadataListItem label="Licence">
          {editing === "licence" ? null : lead?.licence ? (
            <HStack gap={2} vAlign="center">
              <StackItem size="fill">
                <Text>
                  {lead.licence.use || "Licence"}, ends {endDay(lead.licence.end)}
                </Text>
              </StackItem>
              <Button label="Edit" variant="ghost" size="sm" onClick={() => setEditing("licence")} />
            </HStack>
          ) : (
            <HStack gap={2} vAlign="center">
              <StackItem size="fill">
                <Text color="secondary">None</Text>
              </StackItem>
              <Button
                label="Add a licence"
                variant="ghost"
                size="sm"
                isDisabled={!lead}
                onClick={() => setEditing("licence")}
              />
            </HStack>
          )}
        </MetadataListItem>
      </MetadataList>
      {editing === "licence" ? (
        <LicenceForm
          has={lead?.licence}
          onSave={(v) => run(patch({ licence: v }), v ? "Licence saved." : "Licence cleared.", true)}
          onCancel={() => setEditing(null)}
        />
      ) : null}
      {lead ? (
        <PaperRows
          l={l}
          full={lead}
          log={log}
          act={(body, say) => run(patch(body), say)}
          open={(d, how) => setEditing(`${how}:${d.no}`)}
          write={(d) =>
            setWriting({
              subject: `Invoice ${d.no} is canceled`,
              text: `Hi ${view.first},\n\nPlease ignore invoice ${d.no}. I canceled it, and nothing is due on it.\n\nThank you,\nJulian`,
              n: (writing?.n ?? 0) + 1,
              told: d.no,
            })
          }
          paying={{
            no: editing?.startsWith("pay:") ? editing.slice(4) : undefined,
            open: (no) => setEditing(`pay:${no}`),
            form: payFor ? (
              <PaymentForm
                key={payFor.no}
                amount={balance(payFor)}
                onSave={(p) => run(patch({ payment: { ...p, invoice: payFor.no } }), "Payment logged.", true)}
                onCancel={() => setEditing(null)}
              />
            ) : null,
          }}
        />
      ) : null}
    </VStack>
  );
  const session = (
    <VStack gap={3}>
      <Head title="Session">
        {editing === "remind" ? null : lead?.remind ? (
          <Button
            label="Clear reminder"
            variant="ghost"
            size="sm"
            onClick={() => run(patch({ remind: null }), "Reminder cleared.")}
          />
        ) : (
          <Button label="Set reminder" variant="ghost" size="sm" isDisabled={!lead} onClick={() => setEditing("remind")} />
        )}
      </Head>
      <MetadataList>
        <MetadataListItem label="Shoot">
          {shootTag(l.kind === "session" && form.shoot ? form.shoot : l.kind) ?? <Text color="secondary">Not set</Text>}
        </MetadataListItem>
        {lead?.suggest ? (
          <MetadataListItem label="Suggested">
            <Text>
              {suggestLine(lead.suggest)} <Text color="secondary">read from the inquiry</Text>
            </Text>
          </MetadataListItem>
        ) : null}
        <MetadataListItem label="Date">
          {sessionLabel(l) ? (
            sessionLabel(l)
          ) : form.date ? (
            <Text>
              {formDateLabel(form.date)} <Text color="secondary">from their message, not booked</Text>
            </Text>
          ) : (
            <Text color="secondary">Not booked</Text>
          )}
        </MetadataListItem>
        <MetadataListItem label="Delivery">
          {editing === "deliver" ? null : (
            <HStack gap={2} vAlign="center">
              <StackItem size="fill">
                {lead?.deliver ? (
                  <Text>
                    {[
                      lead.deliver.due ? `Due ${endDay(lead.deliver.due)}` : null,
                      lead.deliver.count ? `${lead.deliver.count} edits` : null,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </Text>
                ) : (
                  <Text color="secondary">Not set</Text>
                )}
              </StackItem>
              <Button
                label={lead?.deliver ? "Edit" : "Set"}
                variant="ghost"
                size="sm"
                isDisabled={!lead}
                onClick={() => setEditing("deliver")}
              />
            </HStack>
          )}
        </MetadataListItem>
        <MetadataListItem label="Reminder">
          {lead?.remind ? (
            `${dateTimeLabel(lead.remind.at)}${lead.remind.text ? `: ${lead.remind.text}` : ""}`
          ) : (
            <Text color="secondary">None</Text>
          )}
        </MetadataListItem>
      </MetadataList>
      {editing === "deliver" ? (
        <DeliverForm
          has={lead?.deliver}
          onSave={(v) => run(patch({ deliver: v }), v ? "Delivery saved." : "Delivery cleared.", true)}
          onCancel={() => setEditing(null)}
        />
      ) : null}
      {editing === "remind" ? (
        <RemindForm
          onSave={(iso, text) => run(patch({ remind: { at: iso, text } }), "Reminder set.", true)}
          onCancel={() => setEditing(null)}
        />
      ) : null}
    </VStack>
  );
  // A plan is for a shoot in sight: from the quote on, or once one exists.
  // A stage that has no plan or paperwork does not take one half typed.
  const planned = !!lead?.plan || (["Quoted", "Confirmed", "Shot"] as Stage[]).includes(listStage(l));
  const planHeld = useHeld(planned, typed);
  const plan = planned || planHeld ? (
    <PlanSection
      plan={lead?.plan}
      people={lead?.people ?? []}
      isDisabled={!lead}
      phone={phoneSize}
      onSave={(plan) => patch({ plan })}
    />
  ) : null;
  const tasks = (
    <TaskSection
      tasks={lead?.tasks ?? []}
      people={lead?.people ?? []}
      isDisabled={!lead}
      adding={addingTask && !!lead}
      setAdding={setAddingTask}
      keys={size === "wide" && !beside}
      onSave={(tasks) => patch({ tasks })}
    />
  );
  // Prepared before the yes, sent after it: the server refuses it sooner.
  const contract = summary.id ? (
    <ContractBlock
      leadId={summary.id}
      changed={(l) => (l ? take(l) : reload())}
      waits={yesAsked() && !!lead && !quoteOk(lead)}
      line={LEAD_LOOK}
    />
  ) : null;
  // Paperwork from Confirmed on; once a yes is asked for, on a quote too: its contract is prepared before the yes and sent after it.
  const paperwork = outcomeOf(l) === "won" || (yesAsked() && listStage(l) === "Quoted" && lead) ? (
    <VStack gap={3}>
      <SectionTitle>Paperwork</SectionTitle>
      <MetadataList>
        {(["contract", "release"] as const).map((k) => (
          <MetadataListItem key={k} label={k === "contract" ? "Contract" : "Model release"}>
            <Selector
              label={k === "contract" ? "Contract" : "Model release"}
              isLabelHidden
              size="sm"
              variant="ghost"
              value={l[k] ?? "Not sent"}
              onChange={(v) => run(patch({ [k]: v }))}
              options={[...PAPER]}
              renderValue={(o) => (
                <HStack gap={2} vAlign="center">
                  <StatusDot
                    variant={o.value === "Signed" ? "success" : o.value === "Sent" ? "accent" : "neutral"}
                    label={String(o.value)}
                  />
                  <Text>{String(o.label)}</Text>
                </HStack>
              )}
            />
          </MetadataListItem>
        ))}
      </MetadataList>
      {LEAD_LOOK ? null : contract}
    </VStack>
  ) : null;
  const papers = useHeld(!!paperwork, typed);
  const shared = galleries.length ? (
    <Galleries galleries={galleries} lead={l.email} open={(t) => toProofs?.(t)} />
  ) : null;
  const contact = (
    <VStack gap={3}>
      {overview ? null : (
        <HStack hAlign="end">
          {editing === "contact" ? null : (
            <Button label="Edit details" variant="ghost" size="sm" onClick={() => setEditing("contact")} />
          )}
        </HStack>
      )}
      {editing === "contact" ? (
        <ContactForm
          l={l}
          full={lead}
          onSave={(d) => run(patch({ details: d }), "Saved.", true)}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <MetadataList>
          {mailOk ? <MetadataListItem label="Email">{l.email}</MetadataListItem> : null}
          {phone ? (
            <MetadataListItem label="Phone">
              <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>
                <Text color="accent">{phone}</Text>
              </a>
              {view.phone ? null : <Text color="secondary"> from their message</Text>}
            </MetadataListItem>
          ) : null}
          {ig ? (
            <MetadataListItem label="Instagram">
              <a href={`https://instagram.com/${ig.replace(/^@/, "")}`} target="_blank" rel="noreferrer">
                <Text color="accent">{ig}</Text>
              </a>
            </MetadataListItem>
          ) : null}
          {lead?.company ? <MetadataListItem label="Company">{lead.company}</MetadataListItem> : null}
          {lead?.source ? <MetadataListItem label="Came from">{lead.source}</MetadataListItem> : null}
        </MetadataList>
      )}
    </VStack>
  );
  const people = (
    <People people={lead?.people ?? []} isDisabled={!lead} onSave={(people) => patch({ people })} />
  );
  const notes = (
    <Notes
      key={lead ? "loaded" : "loading"}
      value={lead?.notes ?? ""}
      onSave={(notes) => {
        const p = patch({ notes });
        run(p, "Notes saved.");
        return p;
      }}
    />
  );

  if (LEAD_LOOK) {
    // Done and Snooze leave this lead for the next one: beside the list that is the row under it, on its own page the list.
    const away = (put: () => boolean) => {
      if (leave() && put() && !beside) onBack();
    };
    const snooze = (days: number) => (quick ? away(() => quick.snooze(summary, days)) : snoozeFor(days));
    const stage = listStage(l);
    const shoot = shootDay(l);
    const openTasks = (lead?.tasks ?? []).filter((t) => !t.doneAt).length;
    const inMoney = !!editing && (["quote", "payment", "invoice", "quoteDoc", "licence"].includes(editing) || /^(pay|edit|send):/.test(editing));
    return (
      <div className="jgl-rec">
        <div className="jgl-scroll" role={beside ? "region" : "main"} aria-label="Lead">
          <div className="jgl-rin">
            <div className="jgl-crumb">
              {beside ? <span>Your move</span> : <Pill label={backTo} icon={<Icon icon={ChevronGlyph} />} onClick={onBack} />}
              <span className="jgl-grow" />
              <div className="jgl-acts">
              <DropdownMenu
                button={{
                  label: isSnoozed(l) ? `Snoozed to ${dayLabel(l.snoozeUntil!)}` : "Snooze",
                  variant: "ghost",
                  size: "sm",
                  className: "jgl-pill",
                }}
                hasChevron={false}
                alignment="end"
                items={[
                  { label: "1 day", onClick: () => snooze(1) },
                  { label: "3 days", onClick: () => snooze(3) },
                  { label: "1 week", onClick: () => snooze(7) },
                  ...snoozeItems.slice(3),
                ]}
              />
              {l.trashedAt ? null : <Pill label="Done" onClick={() => (quick ? away(() => quick.done(summary)) : snoozeFor(DONE_DAYS))} />}
              {more}
              </div>
            </div>
            <header>
              <Initial big name={l.name || l.email} />
              <div>
                <h1>{l.name || l.email}</h1>
                <LeadMeta lead={lead} log={log} />
              </div>
            </header>
            {lead ? <Standing text={standingOf(lead, now(), log)} /> : null}
            <div className="jgl-notes">{notices}</div>

            <LookFold id="deal" title="Deal" open>
              <div className="jgl-pan">
                <div className="jgl-cells">
                  <div>
                    <span>Stage</span>
                    <div className="jgl-pick">
                    <Selector
                      label="Stage"
                      isLabelHidden
                      size="sm"
                      variant="ghost"
                      value={l.stage}
                      onChange={(v) => isStage(v) && setStage(v)}
                      options={LEAD_RULES && l.stage !== "Lost" ? ROAD : [...STAGES]}
                      renderValue={() => (
                        <b>
                          <StageMark stage={stage} />
                          {stageLabel(l)}
                        </b>
                      )}
                    />
                    </div>
                  </div>
                  <div>
                    <span>Shoot</span>
                    <b>{shoot ? dayLabel(shoot) : l.when ? `Call ${dayLabel(l.when)}` : "No date"}</b>
                  </div>
                  <div>
                    <span>Amount</span>
                    <b>{invoiced !== undefined ? dollarsLabel(invoiced) : l.quote !== undefined ? dollarsLabel(l.quote) : "Not set"}</b>
                  </div>
                  <div>
                    <span>Kind</span>
                    <b>
                      {[shootTag(l.kind === "session" && form.shoot ? form.shoot : l.kind), dealOf(l) === "collab" ? "Collab" : null]
                        .filter(Boolean)
                        .join(", ") || "Not set"}
                    </b>
                  </div>
                </div>
                {lead && stage === "Quoted" ? (
                  <div className="jgl-ln">
                    <span>Quote</span>
                    <b>{lead.quoteYes ? `They said yes ${dayLabel(lead.quoteYes)}` : `Sent ${dayLabel(l.stageAt)}`}</b>
                    <Pill
                      label="They said yes"
                      aria-pressed={!!lead.quoteYes}
                      onClick={() => run(patch({ quoteYes: !lead.quoteYes }), lead.quoteYes ? "Yes taken back." : "They said yes.")}
                    />
                  </div>
                ) : null}
                {paperwork || papers ? contract : null}
              </div>
            </LookFold>

            <LookFold id="talk" title="Conversation" open>
              {lead ? <Conversation lines={threadOf(l.name, lead.events, said, message)} /> : missed.length ? null : <LoadingRows rows={2} />}
              {mailOk ? <MailLine email={l.email} /> : null}
            </LookFold>

            {nextCard || reply ? (
              <LookFold id="next" title="Next step" note={step ?? (stage === "Quoted" ? "Waiting on them" : "Reply")} hold={justQuoted}>
                {nextCard ?? reply}
                {askClaude}
              </LookFold>
            ) : null}
            <LookFold id="stage" title="Stage" note={stageLabel(l)}>
              {stageRow}
            </LookFold>
            {uploads ? (
              <LookFold id="uploads" title={lead ? "Their uploads" : "Their message"} open={!lead}>
                {uploads}
              </LookFold>
            ) : null}
            <LookFold id="money" title="Money" note={owed ? `${dollarsLabel(owed)} left` : undefined} hold={inMoney}>
              {money}
            </LookFold>
            <LookFold id="session" title="Session" note={sessionLabel(l)} hold={editing === "remind" || editing === "deliver"}>
              {session}
            </LookFold>
            {plan ? (
              <LookFold id="plan" title="Shoot plan">
                {plan}
              </LookFold>
            ) : null}
            <LookFold id="tasks" title="Tasks" note={openTasks ? `${openTasks} open` : undefined} hold={addingTask}>
              {tasks}
            </LookFold>
            {paperwork ? (
              <LookFold id="paper" title="Paperwork" note={`Contract ${(l.contract ?? "Not sent").toLowerCase()}`}>
                {paperwork}
              </LookFold>
            ) : null}
            {shared ? (
              <LookFold id="galleries" title="Galleries" note={String(galleries.length)}>
                {shared}
              </LookFold>
            ) : null}
            <LookFold id="contact" title="Contact" note={[mailOk ? l.email : null, ig, phone].filter(Boolean).join(" · ")} hold={editing === "contact"}>
              {contact}
            </LookFold>
            <LookFold id="people" title="People" note={lead?.people?.length ? String(lead.people.length) : undefined}>
              {people}
            </LookFold>
            <LookFold key={lead ? "loaded" : "loading"} id="notes" title="Notes" note={lead?.notes ? "1 note" : "None"} open={!!lead?.notes}>
              {notes}
            </LookFold>
            <LookFold id="timeline" title="Timeline" note={lead ? many(history(log, lead.events).length, "event") : ""}>
              {timeline}
            </LookFold>
          </div>
        </div>
        {sheet}
        {doStep ? (
          <div className="jgl-cmp">
            <button type="button" className="jgl-cb" onClick={doStep}>
              Reply to {view.first}
              {primary || draft ? <span className="jgl-ag">{primary ? primary.label : "Draft ready"}</span> : null}
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  const snoozeMenu = (
    <DropdownMenu
      button={{
        label: isSnoozed(l) ? `Snoozed to ${dayLabel(l.snoozeUntil!)}` : "Snooze",
        variant: "ghost",
        size: "sm",
        icon: <Icon icon={ClockGlyph} />,
      }}
      alignment="end"
      items={snoozeItems}
    />
  );
  const bar = (
    <HStack gap={2} vAlign="center">
      <Button label="Leads" variant="ghost" size="sm" icon={<Icon icon={BackGlyph} />} onClick={onBack} />
      <StackItem size="fill" />
      {phoneSize ? null : (
        snoozeMenu
      )}
      {LEAD_RULES || phoneSize || listStage(l) === "Lost" ? null : (
        <Button label="Mark as lost" variant="ghost" size="sm" onClick={() => setStage("Lost")} />
      )}
      {more}
    </HStack>
  );

  if (overview) {
    // Which full section is open under the road: the one he asked for, or the one whose form is open.
    const editingIn = editing && /^(pay|quote|invoice|licence)/.test(editing) ? "money" : editing === "deliver" || editing === "remind" ? "session" : null;
    const full = editingIn ?? section;
    const edit = (what: NonNullable<typeof section>, name: string) => (
      <button type="button" aria-label={`Edit ${name}`} onClick={() => setSection(what)}>
        Edit
      </button>
    );
    const sections = { money, session: <>{session}{plan}</>, papers: paperwork };
    const events = lead ? history(log, lead.events) : [];
    const offer = lead && docOffer(lead);
    const doc =
      sending && lead ? (
        <SendDoc
          key={sending.kind}
          doc={sending}
          l={l}
          lead={lead}
          patch={patch}
          replyTo={replyTo}
          hold={(on) => setGoing(on ? sending : null)}
          onRead={take}
          onSent={(say, after) => {
            setNote(say);
            setGoing(null);
            if (after) {
              setWant(null);
              take(after);
            } else retry();
            refreshMail();
          }}
          later={
            want
              ? { label: "Not now", go: () => leave() && setWant(null) }
              : { label: "Tomorrow", go: () => void run(patch({ snoozeUntil: morningOf(plusDays(ymdPT(), 1)) }), "Back on Today tomorrow.") }
          }
          more={() => setEditing(sending.kind === "quote" ? "quoteDoc" : "invoice")}
        />
      ) : null;
    const fullPanel = full && sections[full] ? (
      <Panel key={full} className="jgo-full" show>
        <div className="jgo-shut">
          <Button label="Close" variant="ghost" size="sm" onClick={() => {
              if (!leave()) return;
              setSection(null);
              setEditing(null);
              // Back to the Edit that opens it; the panel under the focus is going.
              document.querySelector<HTMLElement>(`.jgo [aria-label="Edit ${full}"]`)?.focus();
            }}
          />
        </div>
        {sections[full]}
      </Panel>
    ) : null;
    const offers = offer ? (
      <div className="jgo-act">
        <button type="button" onClick={() => setWant(offer)}>
          Send {offer === "quote" ? "a quote" : "an invoice"}
        </button>
      </div>
    ) : null;
    const sessionRows: [string, string | null | undefined][] = [
      ["Shoot", shootTag(l.kind === "session" && form.shoot ? form.shoot : l.kind) ?? "Not set"],
      [isCall(l) && l.when ? "Call" : "Date", sessionLabel(l) ?? (form.date ? `They asked for ${formDateLabel(form.date)}` : "Not booked")],
      ["Delivery", lead?.deliver ? [lead.deliver.due ? endDay(lead.deliver.due) : null, lead.deliver.count ? many(lead.deliver.count, "edit") : null].filter(Boolean).join(", ") : null],
      ["Reminder", lead?.remind ? `${dateTimeLabel(lead.remind.at)}${lead.remind.text ? `: ${lead.remind.text}` : ""}` : null],
      ["Plan", lead?.plan ? "Made" : null],
    ];
    const paperPairs: [string, string][] = [["Contract", l.contract ?? "Not sent"], ["Model release", l.release ?? "Not sent"]];
    const moneyFacts = (
      <>
        {lead ? <MoneyFacts lead={lead} view={view} /> : <LoadingRows rows={2} />}
        {lead ? <Asks lead={lead} id={summary.id!} take={take} sheet={LEADS_IOS && phoneSize} /> : null}
      </>
    );
    const contactEdit =
      editing === "contact" ? null : (
        <button type="button" aria-label="Edit contact" onClick={() => setEditing("contact")}>
          Edit
        </button>
      );
    const landed =
      message?.context?.referrer || message?.context?.landing ? (
        <Text type="supporting" color="secondary">
          Landed from {[message.context.referrer, message.context.landing].filter(Boolean).join(", ")}
        </Text>
      ) : null;
    // Daylight (lib/flags/daylight.ts): the same parts as one line of time.
    if (day)
      return (
        <>
          <style>{OVERVIEW_CSS}</style>
          <Layout
            height="fill"
            defaultHasDividers={false}
            content={
              <LayoutContent role="main" label="Lead" padding={0}>
                <DayLead
                  day={day}
                  l={{ ...summary, ...(lead ? leadSummary(lead) : {}), id: summary.id }}
                  lead={lead}
                  lines={lead ? threadOf(l.name, lead.events, said, message) : []}
                  events={events}
                  galleries={galleries}
                  toProofs={toProofs}
                  late={billLate || isLate(l, now())}
                  step={step}
                  busy={!!going}
                  bills={(lead?.invoices ?? []).filter((i) => overdue(i, ymdPT())).map((i) => ({ ...i, lead: summary.id!, name: l.name }))}
                  doc={doc}
                  cadence={
                    <>
                      {lead && listStage(l) === "Quoted" ? <Cadence l={lead} /> : null}
                      {backOn}
                    </>
                  }
                  offers={offers}
                  bar={barOf}
                  ask={askClaude}
                  tomorrow={() => snoozeFor(1)}
                  done={() => snoozeFor(DONE_DAYS)}
                  back={onBack}
                  backTo={backTo}
                  menu={
                    <>
                      {phoneSize ? null : snoozeMenu}
                      {more}
                    </>
                  }
                  notices={notices}
                  full={fullPanel}
                  facts={sessionRows}
                  edit={edit}
                  money={moneyFacts}
                  papers={paperwork ? paperPairs : null}
                  rest={[
                    ["Contact", <>{contact}{mailOk ? <MailLine email={l.email} /> : null}{landed}</>, contactEdit],
                    ["Notes", notes],
                    ["Stage and deal", stageRow],
                  ]}
                  named={[
                    ["Tasks", tasks],
                    ["Galleries", shared],
                    ["Their uploads", uploads],
                    ["People", people],
                  ]}
                  hints={size === "wide" ? <KeyHints triage={!!putOff} /> : null}
                />
                {sheet}
              </LayoutContent>
            }
          />
        </>
      );
    const talk = (
      <Panel title="Conversation" className="jgo-talk">
        {lead ? <Conversation lines={threadOf(l.name, lead.events, said, message)} /> : <LoadingRows rows={3} />}
        {mailOk ? <MailLine email={l.email} /> : null}
        {phoneSize && !sending ? null : reply}
      </Panel>
    );
    const past = (
      <>
        <History events={events} loading={!lead} />
        {shared ? <Panel>{shared}</Panel> : null}
      </>
    );
    return (
      <>
        <Layout
          height="fill"
          defaultHasDividers={false}
          header={<LayoutHeader>{bar}</LayoutHeader>}
          content={
            <LayoutContent role="main" label="Lead" padding={4}>
              <style>{OVERVIEW_CSS}</style>
              <div className="jgo" data-late={billLate || isLate(l, now()) ? "" : undefined} style={{ "--s": leadColor(l, now(), billLate) } as React.CSSProperties}>
                <Who l={l} lead={lead} mail={mailOk ? l.email : null} phone={phone} ig={ig} shoot={form.shoot} />
                {lead ? <Road lead={lead} log={events} /> : null}
                <div className="jgo-notes">
                  {notices}
                </div>
                {fullPanel}
                <div className="jgo-g">
                  <div>
                    <Panel className="jgo-step">
                      {doc ? (
                        doc
                      ) : (
                        <>
                          {nextCard}
                          {offers}
                        </>
                      )}
                      {askClaude}
                    </Panel>
                    {/* A step with nothing to fill in is short: what they said comes right under it. */}
                    {sending ? null : talk}
                  </div>
                  <div>
                    <Panel title="Money" className="jgo-money" end={edit("money", "money")}>
                      {moneyFacts}
                    </Panel>
                    {paperwork ? (
                      <Panel title="Papers" end={edit("papers", "papers")}>
                        <Rows rows={paperPairs} />
                      </Panel>
                    ) : null}
                    <Panel>{tasks}</Panel>
                  </div>
                  <div>
                    <Panel title="Session" end={edit("session", "session")}>
                      <Rows
                        rows={sessionRows}
                      />
                    </Panel>
                    {lead ? <Month lead={lead} /> : null}
                  </div>
                  {sending ? (
                    <div className="jgo-row">
                      {talk}
                      <div>{past}</div>
                    </div>
                  ) : null}
                  <div className="jgo-row jgo-more">
                    <div>
                      {sending ? null : past}
                      <Panel title="Stage and deal">{stageRow}</Panel>
                      <Panel>{people}</Panel>
                    </div>
                    <div>
                      {uploads ? <Panel>{uploads}</Panel> : null}
                      <Panel
                        title="Contact"
                        end={contactEdit}
                      >
                        {contact}
                        {landed}
                      </Panel>
                      <Panel title="Notes">{notes}</Panel>
                    </div>
                  </div>
                </div>
                {size === "wide" ? <KeyHints triage={!!putOff} /> : null}
              </div>
              {sheet}
            </LayoutContent>
          }
        />
        {phoneSize && reply && !sending && !paperForm ? <div style={{ ...frostBar, padding: 12 }}>{reply}</div> : null}
      </>
    );
  }

  return (
    <>
      <Layout
        height="fill"
        header={
          <LayoutHeader>
            <VStack gap={3}>
              {bar}
              <HStack gap={4} vAlign="end" wrap="wrap">
                <StackItem size="fill">
                  <VStack gap={1}>
                    <Text type="body" size="sm" color="secondary">
                      {[
                        shootTag(l.kind === "session" && form.shoot ? form.shoot : l.kind),
                        sessionIso(l) ? dayLabel(sessionIso(l)!) : null,
                        lead?.source && !LEAD_LOOK ? `Came from ${lead.source}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "Lead"}
                    </Text>
                    <Heading level={1}>{l.name}</Heading>
                    {LEAD_LOOK ? <LeadMeta lead={lead} log={log} /> : null}
                    <Text type="body" color="secondary">
                      {[mailOk ? l.email : null, ig, phone].filter(Boolean).join(" · ")}
                    </Text>
                    {LEAD_LOOK ? null : <LeadStrip l={lead ?? l} events={lead?.events} source={false} />}
                  </VStack>
                </StackItem>
                {nextCard || phoneSize ? null : reply}
              </HStack>
            </VStack>
          </LayoutHeader>
        }
        content={
          <LayoutContent role="main" label="Lead" padding={4}>
            <VStack gap={4}>
              {LEAD_LOOK && lead ? <Standing text={standingOf(lead, now(), log)} /> : null}
              {nextCard}
              {askClaude}
              {/* Conversation first: both sides of the mail, the words where the reply desk holds them. */}
              {lead ? (
                <Section>
                  <VStack gap={3}>
                    <Heading level={2}>Conversation</Heading>
                    <Conversation lines={threadOf(l.name, lead.events, said, message)} />
                  </VStack>
                </Section>
              ) : null}
              {mailOk ? <MailLine email={l.email} /> : null}
              {sheet}
              {notices}

              <Section>{stageRow}</Section>
              {uploads ? <Section>{uploads}</Section> : null}
              <Section>{money}</Section>
              <Section>{session}</Section>
              {plan ? <Section>{plan}</Section> : null}
              <Section>{tasks}</Section>
              {paperwork ? <Section>{paperwork}</Section> : null}
              {shared ? <Section>{shared}</Section> : null}
              <Section>
                <Collapsible
                  isOpen={contactOpen || editing === "contact"}
                  onOpenChange={setContactOpen}
                  trigger={<Fold title="Contact" note={[lead?.company, lead?.source].filter(Boolean).join(" · ")} />}
                >
                  {contact}
                </Collapsible>
              </Section>

              <Section>{people}</Section>
              <Section>
                <Collapsible
                  key={lead ? "loaded" : "loading"}
                  defaultIsOpen={!!lead?.notes}
                  trigger={<Fold title="Notes" note={lead?.notes ? "1 note" : "None"} />}
                >
                  {notes}
                </Collapsible>
              </Section>

              {size === "wide" ? null : (
                <Section>
                  <Collapsible
                    defaultIsOpen={false}
                    trigger={<Fold title="Timeline" note={lead ? many(history(log, lead.events).length, "event") : ""} />}
                  >
                    {timeline}
                  </Collapsible>
                </Section>
              )}
            </VStack>
          </LayoutContent>
        }
        end={
          size === "wide" ? (
            <ResizablePanel id="lead" width={360} label="Timeline">
              {timeline}
            </ResizablePanel>
          ) : undefined
        }
      />
      {phoneSize && reply && !paperForm ? <div style={{ ...frostBar, padding: 12 }}>{reply}</div> : null}
    </>
  );
}

function RemindForm({ onSave, onCancel }: { onSave: (iso: string, text: string) => void; onCancel: () => void }) {
  const [d0, t0] = localParts(new Date(now() + DAY_MS).toISOString());
  const [d, setD] = React.useState(d0);
  const [t, setT] = React.useState(t0);
  const [text, setText] = React.useState("");
  useUnsaved([d, t, text]);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (d && t) onSave(new Date(`${d}T${t}`).toISOString(), text);
      }}
    >
      <HStack gap={2} vAlign="end" wrap="wrap">
        <DateInput
          label="Day"
          size="sm"
          value={d as never}
          min={localParts(new Date().toISOString())[0] as never}
          onChange={(v) => setD(v ?? "")}
        />
        <TimeInput label="Time" size="sm" value={t as never} onChange={(v) => setT(v ?? "")} />
        <StackItem size="fill">
          <TextInput
            label={`What for (${text.length}/${REMIND_MAX})`}
            size="sm"
            value={text}
            onChange={(v) => setText(v.slice(0, REMIND_MAX))}
            placeholder="Send the quote"
          />
        </StackItem>
        <Button label="Remind me" variant="primary" size="sm" type="submit" />
        <Button label="Cancel" variant="ghost" size="sm" onClick={onCancel} />
      </HStack>
    </form>
  );
}

function QuoteForm({ value, onSave, onCancel }: { value?: number; onSave: (n: number | null) => void; onCancel: () => void }) {
  const [n, setN] = React.useState<number | null>(value ?? null);
  useUnsaved(n);
  return (
    <HStack gap={2} vAlign="end" wrap="wrap">
      <NumberInput
        label="Quote in dollars"
        size="sm"
        value={n}
        onChange={(v) => setN(v ?? null)}
        min={0}
        hasClear
        width={180}
        onEnter={() => onSave(n)}
      />
      <Button label="Save" variant="primary" size="sm" onClick={() => onSave(n)} />
      <Button label="Cancel" variant="ghost" size="sm" onClick={onCancel} />
    </HStack>
  );
}

/** The finals owed: the day they are due and how many edits. */
function DeliverForm({
  has,
  onSave,
  onCancel,
}: {
  has?: { due?: string; count?: number };
  onSave: (v: { due?: string; count?: number } | null) => void;
  onCancel: () => void;
}) {
  const [due, setDue] = React.useState(has?.due ?? "");
  const [count, setCount] = React.useState<number | null>(has?.count ?? null);
  useUnsaved([due, count]);
  return (
    <HStack gap={2} vAlign="end" wrap="wrap">
      <DateInput label="Due" size="sm" value={(due || undefined) as never} onChange={(v) => setDue(v ?? "")} />
      <NumberInput label="Edits" size="sm" value={count} onChange={(v) => setCount(v ?? null)} min={0} width={110} />
      <Button
        label="Save"
        variant="primary"
        size="sm"
        isDisabled={!due && !count}
        onClick={() => onSave({ ...(due ? { due } : {}), ...(count ? { count: Math.round(count) } : {}) })}
      />
      {has ? <Button label="Clear" variant="ghost" size="sm" onClick={() => onSave(null)} /> : null}
      <Button label="Cancel" variant="ghost" size="sm" onClick={onCancel} />
    </HStack>
  );
}

/** Money in by hand: Zelle, Venmo, cash, an outside invoice number. From an invoice's row, `amount` starts at what is left on it. */
function PaymentForm({
  amount: left,
  onSave,
  onCancel,
}: {
  amount?: number;
  onSave: (p: NonNullable<LeadPatch["payment"]>) => void;
  onCancel: () => void;
}) {
  const [amount, setAmount] = React.useState<number | null>(left && left > 0 ? left : null);
  const [date, setDate] = React.useState(() => new Date().toLocaleDateString("en-CA"));
  const [method, setMethod] = React.useState<string>("Zelle");
  const [ref, setRef] = React.useState("");
  useUnsaved([amount, date, method, ref]);
  const ok = !!amount && amount > 0 && !!date;
  const save = () => ok && onSave({ amount: amount!, date, method, ref });
  return (
    <HStack gap={2} vAlign="end" wrap="wrap">
      <NumberInput
        label="Amount in dollars"
        size="sm"
        value={amount}
        onChange={(v) => setAmount(v ?? null)}
        min={0}
        width={150}
        onEnter={save}
      />
      <DateInput label="Paid on" size="sm" value={(date || undefined) as never} onChange={(v) => setDate(v ?? "")} />
      <Selector label="How" size="sm" value={method} onChange={setMethod} options={[...PAY_METHODS]} />
      <TextInput label="Reference" size="sm" value={ref} onChange={setRef} placeholder="Invoice 11262" width={180} />
      {/* Log and Cancel wrap together, never apart. */}
      <HStack gap={2}>
        <Button label="Log" variant="primary" size="sm" isDisabled={!ok} onClick={save} />
        <Button label="Cancel" variant="ghost" size="sm" onClick={onCancel} />
      </HStack>
    </HStack>
  );
}

function LicenceForm({
  has,
  onSave,
  onCancel,
}: {
  has?: { use: string; end: string };
  onSave: (v: { use: string; end: string } | null) => void;
  onCancel: () => void;
}) {
  const [use, setUse] = React.useState(has?.use ?? "");
  const [end, setEnd] = React.useState(has?.end ?? "");
  useUnsaved([use, end]);
  return (
    <HStack gap={2} vAlign="end" wrap="wrap">
      <StackItem size="fill">
        <TextInput label="Licence" size="sm" value={use} onChange={setUse} placeholder="Web + social, US" />
      </StackItem>
      <DateInput label="Ends" size="sm" value={(end || undefined) as never} onChange={(v) => setEnd(v ?? "")} />
      <Button label="Save" variant="primary" size="sm" isDisabled={!end} onClick={() => onSave({ use, end })} />
      {has ? <Button label="Clear" variant="ghost" size="sm" onClick={() => onSave(null)} /> : null}
      <Button label="Cancel" variant="ghost" size="sm" onClick={onCancel} />
    </HStack>
  );
}

function ContactForm({
  l,
  full,
  onSave,
  onCancel,
}: {
  l: LeadSummary;
  full: Lead | null;
  onSave: (d: NonNullable<LeadPatch["details"]>) => void;
  onCancel: () => void;
}) {
  const [d, setD] = React.useState({
    name: l.name,
    phone: full?.phone ?? "",
    ig: full?.ig ?? "",
    company: full?.company ?? "",
    kind: l.kind ?? "",
    source: full?.source ?? "",
  });
  useUnsaved(d);
  const names = {
    name: "Name",
    phone: "Phone",
    ig: "Instagram",
    company: "Brand or company",
    kind: "What they want",
    source: "Came from",
  } as const;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(d);
      }}
    >
      <VStack gap={3}>
        {(Object.keys(names) as (keyof typeof names)[]).map((k) => (
          <TextInput key={k} label={names[k]} size="sm" value={d[k]} onChange={(v) => setD({ ...d, [k]: v })} autoComplete="off" />
        ))}
        <HStack gap={2}>
          <Button label="Save" variant="primary" size="sm" type="submit" />
          <Button label="Cancel" variant="ghost" size="sm" onClick={onCancel} />
        </HStack>
      </VStack>
    </form>
  );
}

/** Saved when he leaves the box. While that save is on its way the text is not held as unsaved; one that fails is again. */
function Notes({ value, onSave }: { value: string; onSave: (v: string) => Promise<unknown> }) {
  const [v, setV] = React.useState(value);
  const [saving, setSaving] = React.useState<string | null>(null);
  useUnsaved(v, saving ?? value);
  return (
    <TextArea
      label="Notes"
      isLabelHidden
      description="Only you see these. Saved when you leave the box."
      value={v}
      onChange={setV}
      onBlur={() => {
        if (v === value) return;
        setSaving(v);
        const end = () => setSaving(null);
        onSave(v).then(end, end);
      }}
      rows={5}
      placeholder="Anything worth remembering"
    />
  );
}

function Merge({ others, onMerge, onClose }: { others: LeadSummary[]; onMerge: (id: string) => void; onClose: () => void }) {
  const [into, setInto] = React.useState<string | undefined>();
  return (
    <Banner
      status="warning"
      title="Merge another record into this one"
      description="Its timeline and notes move here, and the other record is deleted."
      isDismissable
      onDismiss={onClose}
      endContent={
        <HStack gap={2}>
          <Selector
            label="Other record"
            isLabelHidden
            size="sm"
            hasSearch
            placeholder="Pick the other record"
            value={into}
            onChange={setInto}
            options={others.map((o) => ({
              value: o.id ?? "",
              label: `${o.name} · ${mailable(o.email) ? o.email : o.email.slice(o.email.indexOf(":") + 1)}`,
            }))}
          />
          <Button label="Merge" variant="primary" size="sm" isDisabled={!into} onClick={() => into && onMerge(into)} />
        </HStack>
      }
    />
  );
}
