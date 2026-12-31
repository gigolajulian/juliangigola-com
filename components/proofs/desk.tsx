"use client";

/* ── the proofs desk on Astryx, opt-in ────────────────────────────
 * The proofs desk on Astryx, as the leads desk. Served at /admin/proofs
 * only, so Astryx's CSS never
 * reaches the client's proof page or the classic desk. Same API as the
 * classic desk (/api/proof): list, open one, see the picks, create,
 * send, copy the link, a new link, the link preview, and close a draft. Activity is components/proofs/activity.tsx.
 * ─────────────────────────────────────────────────────────────── */

import "@astryxdesign/core/astryx.css";
import "@astryxdesign/theme-neutral/theme.css";
import * as React from "react";
import { defineTheme, Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { Layout, LayoutContent, LayoutPanel, HStack, VStack } from "@astryxdesign/core/Layout";
import { PageHead } from "@/components/leads/page-head";
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { List, ListItem } from "@astryxdesign/core/List";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Switch } from "@astryxdesign/core/Switch";
import { Card } from "@astryxdesign/core/Card";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { ExportDialog } from "@/components/desk/export-dialog";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Selector } from "@astryxdesign/core/Selector";
import { Slider } from "@astryxdesign/core/Slider";
import { useSiteThemeRead } from "@/lib/site-theme";
import { LockedGate } from "@/components/desk/sign-in";
import { proofApi, proofImg, cardCrop, pastCloseDate, cropAt, proofStatus, type ProofRow } from "@/lib/proofs/proof-desk";
import { ActivityDesk } from "@/components/proofs/activity";
import { Timeline } from "@/components/proofs/timeline";
import { useClock } from "@/components/proofs/use-clock";
import { loadErrorText, LOCKED, stampPT } from "@/lib/admin/admin-call";
import { useDeskSrc } from "@/components/proofs/desk-src";
import { FramesTab } from "@/components/proofs/frames";
import { GalleryKind } from "@/components/proofs/desk-comp";
import { DropCard, dropBusy, useProofDrop } from "@/components/proofs/drop";
import { errorText } from "@/lib/utils";
import {
  ARCHIVE_DAYS,
  clientOrder,
  amountOwed,
  extraFrames,
  proofClosesAt,
  publicId,
  purgeAt,
  remindState,
  type CardCrop,
} from "@/lib/proofs/proof-model";
import { DAY_MS } from "@/lib/time-zone";
import { qflag } from "@/lib/flags/query";

// The outline of a field or an empty checkbox, as in the leads desk: Astryx 0.7.35 left it under 3:1.
const proofsTheme = defineTheme({
  name: "proofs",
  extends: neutralTheme,
  tokens: { "--color-border-control": ["#848484", "#777777"] },
});

const CLASSIC = "/admin";
// The desk's own small copy: it shows while the client's link is closed, offline or locked.
const frame = (p: ProofRow, id: string) => proofImg(p.token, id, !!p.deliveredAt);
function DeskThumb({ url, label }: { url?: string; label: string }) {
  return <Thumbnail src={useDeskSrc(url)} alt="" label={label} />;
}
function DeskImg({ url }: { url: string }) {
  const src = useDeskSrc(url);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- private proof frames, fetched behind the /admin sign-in
    <img src={src} alt="" style={{ aspectRatio: "3 / 4", width: "100%", objectFit: "cover", borderRadius: 4 }} />
  ) : (
    <div style={{ aspectRatio: "3 / 4", borderRadius: 4, background: "var(--color-background-muted, #222)" }} />
  );
}
/** The gallery's cover: the link-preview frame (first frame unless one is picked), the first final once delivered. None once its files are off R2. */
const first = (p: ProofRow) =>
  p.purgedAt ? undefined : p.deliveredAt ? p.finals?.[0] : (p.frames.find((f) => f.id === p.card?.id) ?? p.frames[0]);
const dayPT = (t: number | string) =>
  new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" });
/** An archived row's line: when, and when its photos come (or came) off the server. */
const archivedLine = (p: ProofRow) =>
  `Archived ${dayPT(p.archivedAt!)} · ${p.purgedAt ? `photos removed ${dayPT(p.purgedAt)} · record kept` : `photos off the server ${dayPT(purgeAt(p))}`}`;
const FILTERS = ["all", "open", "drafts", "closed", "pull", "archived"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_LABEL: Record<Filter, string> = {
  all: "All",
  open: "Open",
  drafts: "Drafts",
  closed: "Closed",
  pull: "To pull",
  archived: "Archived",
};
const isDraft = (p: ProofRow) => !p.sentAt && !p.deliveredAt;
const inFilter: Record<Filter, (p: ProofRow) => boolean> = {
  all: (p) => !p.archivedAt,
  open: (p) => !p.archivedAt && !isDraft(p) && !pastCloseDate(p),
  drafts: (p) => !p.archivedAt && isDraft(p),
  closed: (p) => !p.archivedAt && pastCloseDate(p),
  pull: (p) => !p.archivedAt && !!p.submittedAt && !p.pulledAt,
  archived: (p) => !!p.archivedAt,
};
/** Name, client name or any client address. */
const matches = (p: ProofRow, q: string) =>
  !q || [p.name, p.email, ...(p.cc ?? []), ...Object.values(p.viewers ?? {}).map((v) => v.name)].some((v) => v?.toLowerCase().includes(q));
/** A gallery row's line: frames, finals, addresses seen and when it was sent. */
const rowLine = (p: ProofRow) => {
  const n = p.viewers ? Object.keys(p.viewers).length : 0;
  return [
    `${p.frames.length} frames`,
    p.finals?.length ? `${p.finals.length} finals` : null,
    p.viewers ? `${n} ${n === 1 ? "email" : "emails"}` : null,
    p.sentAt ? `sent ${stampPT(p.sentAt)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
};

/** `embedded`: drawn inside the leads desk (its Theme and nav), with no shell of its own. */
/** `initial`: a gallery's token to open on, from a lead's Galleries section. */
export function ProofsDesk({ embedded = false, initial }: { embedded?: boolean; initial?: string } = {}) {
  const [list, setList] = React.useState<ProofRow[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [sel, setSel] = React.useState<string | null>(initial ?? null);
  const [making, setMaking] = React.useState(false);
  const [wide, setWide] = React.useState(false);
  const [filter, setFilter] = React.useState<Filter>("all");
  const [query, setQuery] = React.useState("");
  const [exporting, setExporting] = React.useState(false);
  const load = React.useCallback(() => {
    proofApi<{ proofs: ProofRow[] }>({ path: "/list?all=1" })
      .then((o) => setList(o.proofs))
      .catch((e: unknown) => setError(loadErrorText(e)));
  }, []);
  React.useEffect(load, [load]);
  // Inside the LEADS app only: the Publish folder's galleries. The list reloads when one changes phase.
  const drop = useProofDrop(load);
  const [naming, setNaming] = React.useState(false);
  // Same as the leads desk: follow html[data-theme], light only when it says light, read before Theme mounts.
  const mode = useSiteThemeRead();
  React.useEffect(() => {
    const mq = matchMedia("(min-width: 1024px)");
    const set = () => setWide(mq.matches);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);

  if (error === LOCKED) return <LockedGate desk="Proofs" />;

  const every = list ?? [];
  const all = every.filter((p) => !p.archivedAt);
  const open = all.filter((p) => !pastCloseDate(p));
  const waiting = open.filter((p) => p.sentAt && !p.submittedAt).length;
  const q = query.trim().toLowerCase();
  const shown = every.filter((p) => inFilter[filter](p) && matches(p, q));
  const cur = every.find((p) => p.token === sel) ?? (wide ? shown[0] : undefined);
  const startNew = () => {
    // In the app a new gallery is a folder: one path, so one shoot never becomes two galleries.
    if (drop.bridge) return setNaming(true);
    setMaking(true);
    setSel(null);
  };
  const made = (t?: string) => {
    setMaking(false);
    if (t) {
      setSel(t);
      load();
    }
  };
  const pick = (token: string) => {
    setSel(token);
    setMaking(false);
  };
  const closed = () => {
    setSel(null);
    load();
  };

  const nav = (
    <SideNav
      header={<SideNavHeading heading="Proofs" subheading="Julian Gigola" />}
      topContent={<Button label="New gallery" variant="primary" width="100%" onClick={startNew} />}
    >
      <SideNavSection title="Desk" isHeaderHidden>
        <SideNavItem
          label="Galleries"
          isSelected
          endContent={
            <Text type="supporting" hasTabularNumbers>
              {open.length}
            </Text>
          }
        />
        <SideNavItem label="Leads" href="/admin/leads" />
      </SideNavSection>
      <SideNavSection title="Setup" isHeaderHidden>
        <SideNavItem label="Pages and work" href={CLASSIC} />
      </SideNavSection>
    </SideNav>
  );

  const sentence = list ? (waiting ? `${waiting} waiting on clients` : "Nothing waiting on clients") : "Loading galleries";
  const head = <PageHead title="Proofs" meta={sentence} />;
  const galleries = (
    <VStack gap={4}>
      {embedded ? null : (
        <VStack gap={1}>
          <Text type="supporting">New galleries arrive from Lightroom Publish</Text>
          <Heading level={1}>{sentence}</Heading>
        </VStack>
      )}
      {error ? <Text color="secondary">{error}</Text> : null}
      <HStack gap={2} vAlign="center">
        <div style={{ flex: 1, minWidth: 0 }}>
          <TextInput label="Search galleries" isLabelHidden value={query} onChange={setQuery} placeholder="Search name, client or email" />
        </div>
        <Button label="Export CSV" onClick={() => setExporting(true)} />
      </HStack>
      {exporting ? <ExportDialog isOpen onOpenChange={setExporting} initial={["galleries", "gallery-activity"]} /> : null}
      {/* The counts are the filters: tap one, tap it again for All. */}
      <HStack gap={2} wrap="wrap">
        {FILTERS.map((f) => (
          <ToggleButton
            key={f}
            size="sm"
            label={`${FILTER_LABEL[f]} ${every.filter(inFilter[f]).length}`}
            isPressed={filter === f}
            onPressedChange={(on) => setFilter(on ? f : "all")}
          />
        ))}
      </HStack>
      {drop.bridge ? <DropCard bridge={drop.bridge} state={drop.state} open={pick} naming={naming} setNaming={setNaming} /> : null}
      {!wide && !drop.bridge ? <Button label="New gallery" variant="primary" width="100%" onClick={startNew} /> : null}
      {making ? <NewGallery done={made} /> : null}
      <List hasDividers edge="outset">
        {shown.map((p) => (
          <ListItem
            key={p.token}
            isSelected={p.token === cur?.token}
            onClick={() => pick(p.token)}
            startContent={<DeskThumb url={first(p) ? frame(p, first(p)!.id) : undefined} label={p.name} />}
            label={p.name}
            description={p.archivedAt ? archivedLine(p) : rowLine(p)}
            endContent={
              <Badge
                label={p.archivedAt ? (p.purgedAt ? "Record" : "Archived") : proofStatus(p)}
                variant={p.submittedAt && !p.pulledAt && !p.archivedAt ? "blue" : "gray"}
              />
            }
          />
        ))}
      </List>
      {list && every.length > 0 && !shown.length ? <Text type="supporting">Nothing here.</Text> : null}
      {list && !every.length ? (
        <Text type="supporting">No galleries yet. Publish a collection from Lightroom under Client proofs.</Text>
      ) : null}
    </VStack>
  );

  const detail = cur ? (
    <Gallery
      key={cur.token}
      p={cur}
      busy={dropBusy(drop.state, cur.token)}
      changed={load}
      onBack={wide ? undefined : () => setSel(null)}
      gone={closed}
    />
  ) : null;

  const body = wide ? (
    <Layout
      height="fill"
      defaultHasDividers={embedded}
      header={embedded ? head : undefined}
      start={embedded ? undefined : nav}
      content={
        <LayoutContent padding={6} label="Galleries">
          {galleries}
        </LayoutContent>
      }
      end={
        <LayoutPanel width={560} padding={6} hasDivider label="Gallery">
          {detail ?? <Text type="supporting">Pick a gallery to see it here.</Text>}
        </LayoutPanel>
      }
    />
  ) : (
    <VStack gap={4}>{detail ?? galleries}</VStack>
  );
  if (embedded)
    return wide ? (
      body
    ) : (
      <Layout
        height="fill"
        defaultHasDividers
        header={detail ? undefined : head}
        content={
          <LayoutContent padding={4} label="Proofs">
            {body}
          </LayoutContent>
        }
      />
    );
  if (!mode) return null;
  return (
    <Theme theme={proofsTheme} mode={mode}>
      {/* The site sets mono capitals everywhere; Astryx sets its own type here, in the site's text face. */}
      {/* The site's global `button, ::placeholder` caps (and h2, h3) reach Astryx buttons, rows and titles: here, not in globals.css, so public CSS stays the same. */}
      <style>{`[data-astryx-desk="proofs"] :is(button,h2,h3),[data-astryx-desk="proofs"] ::placeholder{text-transform:none;letter-spacing:normal}`}</style>
      <div
        data-astryx-desk="proofs"
        style={{
          height: wide ? "calc(100dvh - 48px)" : undefined,
          textTransform: "none",
          letterSpacing: "normal",
          ["--font-family-body" as string]: 'var(--font-v2-text, "Helvetica Neue", Helvetica, Arial, sans-serif)',
        }}
      >
        {body}
      </div>
    </Theme>
  );
}

/** A gallery with no frames yet: Lightroom fills it on Publish. */
function NewGallery({ done }: { done: (token?: string) => void }) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [note, setNote] = React.useState<string | null>(null);
  const create = async () => {
    try {
      const o = await proofApi<{ token: string }>({ method: "POST", path: "/gallery", body: JSON.stringify({ name, email }) });
      done(o.token);
    } catch (e) {
      setNote(errorText(e));
    }
  };
  return (
    <Card padding={4} width="100%">
      <VStack gap={3}>
        <Heading level={3}>New gallery</Heading>
        <TextInput label="Name" value={name} onChange={setName} placeholder="Client, shoot" />
        <TextInput label="Client email" type="email" isOptional value={email} onChange={setEmail} placeholder="client@example.com" />
        <HStack gap={2}>
          <Button label="Create" variant="primary" isDisabled={!name.trim()} clickAction={create} />
          <Button label="Cancel" variant="ghost" onClick={() => done()} />
        </HStack>
        {note ? (
          <Text type="supporting" role="status">
            {note}
          </Text>
        ) : null}
      </VStack>
    </Card>
  );
}

function Gallery({
  p,
  busy,
  changed,
  onBack,
  gone,
}: {
  p: ProofRow;
  busy: boolean;
  changed: () => void;
  onBack?: () => void;
  gone: () => void;
}) {
  const [note, setNote] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  // Which mail the preview shows: the proofs, the finals, the stage's mail again, or the new photos.
  const [mailKind, setMailKind] = React.useState<"proofs" | "finals" | "resend" | "added">("proofs");
  const [name, setName] = React.useState(p.name);
  const [mailNote, setMailNote] = React.useState(p.note ?? "");
  const [extendDays, setExtendDays] = React.useState("7");
  const [cc, setCc] = React.useState((p.cc ?? []).join(", "));
  const [hand, setHand] = React.useState({ amount: "", method: "Zelle" });
  const [email, setEmail] = React.useState(p.email ?? "");
  const [pass, setPass] = React.useState("");
  // The mail's subject, editable before Send. The server falls back to its default when empty.
  const [subject, setSubject] = React.useState("Your proofs are ready");
  const [finalsSubject, setFinalsSubject] = React.useState("Your photos are ready");
  const [sub, setSub] = React.useState(p.subhead ?? "");
  const [covers, setCovers] = React.useState("");
  const [tab, setTab] = React.useState<"frames" | "gallery" | "activity" | "selects">(p.deliveredAt || p.purgedAt ? "gallery" : "frames");
  const [set, setSet] = React.useState({
    balance: String(p.balance ?? 0),
    included: String(p.included),
    price: String(p.price),
    days: String(p.days),
  });
  const changedSet =
    set.balance !== String(p.balance ?? 0) ||
    set.included !== String(p.included) ||
    set.price !== String(p.price) ||
    set.days !== String(p.days);
  const people = Object.keys(p.viewers ?? {}).length;
  const x = extraFrames(p.selects.length, p.included, p.price);
  const thumbs = (
    p.deliveredAt ? (p.finals ?? []).map((f) => f.id) : p.submittedAt ? p.selects : clientOrder(p.frames, p.order).map((f) => f.id)
  ).slice(0, 6);
  const file = (id: string) => p.frames.find((f) => f.id === id)?.file ?? id;
  // The one reminder: read after mount, the window is a clock.
  const clock = useClock();
  const remind = clock ? remindState(p, clock) : null;
  const [reminder, setReminder] = React.useState<{ html: string; subject: string; to: string; cc: string[] } | null>(null);
  const viewer = p.email ? p.viewers?.[p.email.trim().toLowerCase()]?.name : undefined;
  const who = viewer?.split(/\s+/)[0] || "client";
  const left = clock && p.closesAt ? Math.max(1, Math.ceil((Date.parse(p.closesAt) - clock) / DAY_MS)) : 0;
  const closesIn = `closes in ${left} ${left === 1 ? "day" : "days"}`;
  const nextLine = !remind
    ? ""
    : remind.state === "sent"
      ? `Reminded ${stampPT(remind.at)}. No more reminders for this stage.`
      : remind.state === "locked"
        ? `The reminder opens ${stampPT(remind.opensAt)}, in the last 5 days.`
        : remind.stage === "finals"
          ? `Not downloaded yet. The delivery ${closesIn}.`
          : `${viewer ? who : "The client"} has picked ${p.viewers?.[(p.email ?? "").trim().toLowerCase()]?.picks.length ?? 0} of ${p.included}. The gallery ${closesIn}.`;

  // Same calls and messages as the classic ProofCard.
  const act = async (body: Record<string, unknown>, method = "POST", done?: string) => {
    setNote(null);
    try {
      await proofApi({ method, path: method === "PATCH" ? "/gallery" : "/action", body: JSON.stringify({ token: p.token, ...body }) });
      if (done) setNote(done);
      setPreview(null);
      changed();
    } catch (e) {
      setNote(errorText(e));
    }
  };
  const showPreview = async (kind: typeof mailKind = "proofs") => {
    setNote(null);
    try {
      // Resend shows the stage's own mail: the finals once delivered, else the proofs.
      const as = kind === "resend" ? (p.deliveredAt ? "finals" : "proofs") : kind;
      const o = await proofApi<{ html: string; subject: string }>({ path: `/preview?token=${p.token}&kind=${as}` });
      setMailKind(kind);
      setPreview(o.html);
      setSubject(o.subject);
    } catch (e) {
      setNote(errorText(e));
    }
  };
  const showReminder = async () => {
    setNote(null);
    try {
      setReminder(await proofApi<{ html: string; subject: string; to: string; cc: string[] }>({ path: `/remind?token=${p.token}` }));
    } catch (e) {
      setNote(errorText(e));
    }
  };
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNote(`${what} copied.`);
    } catch {
      setNote(text);
    }
  };
  const reopen = () => {
    if (confirm(`Reopen "${p.name}"? ${p.email ?? "The client"} can change the selects they sent, and Lightroom pulls them again.`))
      return act({ action: "reopen" }, "POST", "Reopened. They can change their selects.");
  };
  const relink = () => {
    if (confirm(`Give "${p.name}" a new link? The old link stops working. Nothing is mailed: send the new one yourself.`))
      return act({ action: "relink" }, "POST", "New link made. Copy it to send.");
  };
  const sendReminder = () => act({ action: "remind" }, "POST", "Reminder sent.").then(() => setReminder(null));
  const saveSettings = () => act({ balance: set.balance, included: set.included, price: set.price, days: set.days }, "PATCH", "Saved.");
  const savePass = () => act({ password: pass }, "PATCH", "Password saved.").then(() => setPass(""));
  // The pick sheet copies {galleryId: {covers: {model: [ids]}, stars: [ids]}}; a bare {model: [ids]} works too.
  const saveCovers = () => {
    let c: unknown;
    try {
      c = JSON.parse(covers);
    } catch {
      return setNote("Those covers are not the pick sheet's copy.");
    }
    const o = c as Record<string, unknown>;
    const one = o && typeof o === "object" && !Array.isArray(o) ? Object.values(o) : [];
    const inner = (one.length === 1 && one[0] && typeof one[0] === "object" && !Array.isArray(one[0]) ? one[0] : c) as Record<
      string,
      unknown
    >;
    const body = "covers" in inner || "stars" in inner ? { covers: inner.covers ?? null, stars: inner.stars ?? null } : { covers: inner };
    return act(body, "PATCH", "Pick sheet saved.").then(() => setCovers(""));
  };
  const send = () => act({ action: "send", subject }, "POST", "Sent.");
  const sendShown = () =>
    mailKind === "proofs"
      ? send()
      : mailKind === "finals"
        ? sendFinals()
        : mailKind === "added"
          ? act({ action: "added", subject }, "POST", "New photos mailed.")
          : confirm(`Send the ${p.deliveredAt ? "finals" : "proofs"} email again to ${p.email}? The clock and the link stay the same.`)
            ? act({ action: "resend", subject }, "POST", "Sent again.")
            : undefined;
  const closeNow = () =>
    confirm(`Close "${p.name}" now? The client sees it closed at once. Extend opens it again.`)
      ? act({ action: "close" }, "POST", "Closed.")
      : undefined;
  // The link was sent by hand: no mail, same link, the clock starts.
  const markSent = () =>
    confirm(
      p.finals?.length
        ? `Mark "${p.name}" as delivered? Nothing is mailed and the link stays the same. It closes in 60 days.`
        : `Mark "${p.name}" as sent? Nothing is mailed and the link stays the same. It closes ${stampPT(proofClosesAt(p))}.`,
    )
      ? act({ action: "marked" }, "POST", p.finals?.length ? "Marked delivered." : "Marked sent.")
      : undefined;
  const sendFinals = () =>
    confirm(
      `Send ${p.finals!.length} finals to ${p.email}? The gallery becomes the delivery, open 60 days, and the proof previews are removed.`,
    )
      ? act({ action: "deliver", subject: mailKind === "finals" && preview ? subject : finalsSubject }, "POST", "Finals sent.")
      : undefined;
  // Close: only a draft nobody has been sent, so a client's gallery can never vanish from here. Frames are web previews, never originals.
  // Archive: hidden, link shut now, photos off R2 after 60 days. Money owed or a fresh close asks once more.
  const archive = () => {
    if (
      !confirm(
        `Archive "${p.name}"? It leaves the list and the client link stops working today. Its photos come off the server on ${dayPT(Date.now() + ARCHIVE_DAYS * DAY_MS)}. Opens, picks and payments are kept. Nothing in Lightroom changes.`,
      )
    )
      return;
    const owed = p.submittedAt ? amountOwed(p).cents / 100 : 0;
    const fresh = !!p.closesAt && Date.parse(p.closesAt) < Date.now() && Date.now() - Date.parse(p.closesAt) < 14 * DAY_MS;
    if (
      (owed || fresh) &&
      !confirm(
        owed ? `"${p.name}" still has $${owed} unpaid. Archive anyway?` : `"${p.name}" closed less than 14 days ago. Archive anyway?`,
      )
    )
      return;
    return act({ action: "archive" }, "POST", "Archived.");
  };
  const restore = () => act({ action: "restore" }, "POST", "Restored. It is closed: Extend opens it.");
  const close = async () => {
    if (!confirm(`Close the draft "${p.name}"? Its web previews are removed. Nothing in Lightroom changes.`)) return;
    try {
      await proofApi({ method: "DELETE", path: `/gallery?token=${p.token}` });
      gone();
    } catch (e) {
      setNote(errorText(e));
    }
  };

  return (
    <VStack gap={4}>
      {onBack ? <Button label="Galleries" variant="ghost" onClick={onBack} /> : null}
      <VStack gap={2}>
        <HStack gap={2} vAlign="center">
          <Heading level={2}>{p.name}</Heading>
          <Badge label={proofStatus(p)} variant={p.submittedAt ? "blue" : "gray"} />
        </HStack>
        <Timeline p={p} />
        {remind && remind.state !== "never" ? (
          <HStack gap={3} vAlign="center">
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text type="supporting">{nextLine}</Text>
            </div>
            {remind.state === "ready" && !reminder ? (
              <Button label={`Remind ${who}`} variant="primary" size="sm" clickAction={showReminder} />
            ) : null}
            {remind.state === "locked" ? <Button label={`Remind ${who}`} size="sm" isDisabled /> : null}
          </HStack>
        ) : null}
        {reminder ? (
          <Card variant="muted" padding={3} width="100%">
            <VStack gap={2}>
              <Text type="supporting">
                To {reminder.to}
                {reminder.cc.length ? `, copy to ${reminder.cc.join(", ")}` : ""}. One reminder per stage: after this one, no more.
              </Text>
              <Text weight="semibold">{reminder.subject}</Text>
              <iframe
                title="Reminder preview"
                srcDoc={reminder.html}
                sandbox=""
                style={{ height: 380, width: "100%", border: 0, borderRadius: 8, background: "#fff" }}
              />
              <HStack gap={2}>
                <Button label="Send reminder" variant="primary" clickAction={sendReminder} />
                <Button label="Cancel" variant="ghost" onClick={() => setReminder(null)} />
              </HStack>
            </VStack>
          </Card>
        ) : null}
        <Text type="supporting">
          {p.frames.length} frames · {p.included} included · ${p.price} each extra
          {p.sentAt ? ` · sent ${stampPT(p.sentAt)}` : ` · closes ${stampPT(proofClosesAt(p))} if sent now`}
          {p.closesAt ? ` · closes ${stampPT(p.closesAt)}` : ""}
          {p.finals?.length ? ` · ${p.finals.length} finals${p.deliveredAt ? ` sent ${stampPT(p.deliveredAt)}` : " ready"}` : ""}
          {p.firstDownloadAt ? ` · first download ${stampPT(p.firstDownloadAt)}` : ""}
        </Text>
      </VStack>
      {p.archivedAt ? (
        <Card variant="muted" padding={3} width="100%">
          <HStack gap={3} vAlign="center">
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text type="supporting">
                {archivedLine(p)}. The client link is shut{p.purgedAt ? "." : ". Restore brings it back closed."}
              </Text>
            </div>
            {!p.purgedAt ? <Button label="Restore" size="sm" clickAction={restore} /> : null}
          </HStack>
        </Card>
      ) : null}
      {thumbs.length && !p.purgedAt ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 4 }}>
          {thumbs.map((id) => (
            <DeskImg key={id} url={frame(p, id)} />
          ))}
        </div>
      ) : null}

      <TabList value={tab} onChange={(v) => setTab(v as typeof tab)} hasDivider layout="hug">
        {!p.deliveredAt && !p.purgedAt ? <Tab value="frames" label={`Frames · ${p.frames.length}`} /> : null}
        <Tab value="gallery" label="Gallery" />
        <Tab value="activity" label={`Activity · ${people}`} />
        <Tab value="selects" label={`Selects · ${p.selects.length}`} />
      </TabList>

      {tab === "gallery" ? (
        <VStack gap={3}>
          <MetadataList>
            <MetadataListItem label="Draft">{p.createdAt ? stampPT(p.createdAt) : "waiting"}</MetadataListItem>
            <MetadataListItem label="Sent">
              {p.sentAt ? `${stampPT(p.sentAt)}${p.email ? ` to ${p.email}` : ", by hand"}` : "Not sent"}
            </MetadataListItem>
            <MetadataListItem label="Opened">
              {p.firstViewAt ? `${stampPT(p.firstViewAt)} · ${p.views} ${p.views === 1 ? "view" : "views"}` : "Not opened"}
            </MetadataListItem>
            <MetadataListItem label="Selects in">
              {p.submittedAt
                ? `${stampPT(p.submittedAt)} · ${p.selects.length}${x.n ? `, ${x.n} extra` : ""}`
                : `${p.selects.length} selected so far`}
            </MetadataListItem>
            {x.n || p.paid || p.balance || p.handPaid?.length ? (
              <MetadataListItem label="Paid">
                {[
                  p.paid
                    ? `$${(p.paid.amount / 100).toFixed(2)} · Stripe${p.paid.pending ? " · bank, clearing" : ""}${p.paid.failed ? " · bank payment failed, follow up" : ""}`
                    : "",
                  ...(p.handPaid ?? []).map((h) => `$${(h.amount / 100).toFixed(2)} · ${h.how}, ${stampPT(h.at)}`),
                ]
                  .filter(Boolean)
                  .join(" · ") || "Not paid"}
              </MetadataListItem>
            ) : null}
            <MetadataListItem label="In Lightroom">{p.pulledAt ? stampPT(p.pulledAt) : "waiting"}</MetadataListItem>
          </MetadataList>
          <HStack gap={2} vAlign="end">
            <TextInput label="Gallery name" value={name} onChange={setName} />
            {name.trim() && name !== p.name ? <Button label="Save" clickAction={() => act({ name }, "PATCH", "Name saved.")} /> : null}
          </HStack>
          <HStack gap={2} vAlign="end">
            <TextInput
              label="Note in the email"
              isOptional
              value={mailNote}
              onChange={setMailNote}
              placeholder="One line under the opening, in every mail"
            />
            {mailNote !== (p.note ?? "") ? (
              <Button label="Save" clickAction={() => act({ note: mailNote }, "PATCH", "Note saved.")} />
            ) : null}
          </HStack>
          <HStack gap={2} vAlign="end">
            <TextInput label="Client email" type="email" value={email} onChange={setEmail} placeholder="client@example.com" />
            {email !== (p.email ?? "") ? <Button label="Save" clickAction={() => act({ email }, "PATCH", "Saved.")} /> : null}
          </HStack>
          <HStack gap={2} vAlign="end">
            <TextInput
              label="More client emails"
              isOptional
              value={cc}
              onChange={setCc}
              placeholder="Copied on every mail, commas between"
            />
            {cc !== (p.cc ?? []).join(", ") ? (
              <Button label="Save" clickAction={() => act({ cc: cc.split(/[,\s]+/).filter(Boolean) }, "PATCH", "Saved.")} />
            ) : null}
          </HStack>
          <HStack gap={2} vAlign="end" wrap="wrap">
            <div style={{ width: 120 }}>
              <TextInput label="Paid by hand, $" value={hand.amount} onChange={(v) => setHand((o) => ({ ...o, amount: v }))} />
            </div>
            <Selector
              label="How"
              size="sm"
              value={hand.method}
              onChange={(v) => setHand((o) => ({ ...o, method: v }))}
              options={["Zelle", "Venmo", "Cash", "Check", "Other"].map((m) => ({ value: m, label: m }))}
            />
            <Button
              label="Record"
              isDisabled={!(Number(hand.amount) > 0)}
              clickAction={() =>
                act({ action: "handPaid", amount: Number(hand.amount), method: hand.method }, "POST", "Payment recorded.").then(() =>
                  setHand((o) => ({ ...o, amount: "" })),
                )
              }
            />
            {p.handPaid?.length ? (
              <Button
                label="Undo last"
                variant="ghost"
                clickAction={() =>
                  confirm(`Take back the $${(p.handPaid!.at(-1)!.amount / 100).toFixed(2)} ${p.handPaid!.at(-1)!.how} payment?`)
                    ? act({ action: "handUndo", ref: p.handPaid!.at(-1)!.ref }, "POST", "Payment taken back.")
                    : undefined
                }
              />
            ) : null}
          </HStack>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 12 }}>
            {(
              [
                ["balance", "Shoot balance, $"],
                ["included", "Included frames"],
                ["price", "Each extra, $"],
                ["days", p.sentAt ? "Days open (set at send)" : "Days open once sent"],
              ] as const
            ).map(([k, label]) => (
              <TextInput
                key={k}
                label={label}
                value={set[k]}
                isDisabled={k === "days" && !!p.sentAt}
                onChange={(v) => setSet((o) => ({ ...o, [k]: v }))}
              />
            ))}
          </div>
          {changedSet ? <Button label="Save" clickAction={saveSettings} /> : null}
          <Switch
            label="Online"
            description="Off: the gallery, its photos and downloads say offline at once"
            value={!p.offline}
            onChange={(on) => act({ offline: !on }, "PATCH", on ? "Online." : "Offline.")}
          />
          <HStack gap={2} vAlign="end">
            <TextInput
              label={p.hasPass ? "Password, set" : "Password"}
              isOptional
              type="password"
              value={pass}
              onChange={setPass}
              placeholder={p.hasPass ? "Type a new one to change it" : "None: anyone with the link"}
            />
            {pass ? <Button label="Save" clickAction={savePass} /> : null}
            {p.hasPass && !pass ? (
              <Button label="Remove" variant="ghost" clickAction={() => act({ password: "" }, "PATCH", "Password removed.")} />
            ) : null}
          </HStack>
          <HStack gap={2} vAlign="end">
            <TextInput label="Gate subheading" isOptional value={sub} onChange={setSub} placeholder="Client name or shoot date" />
            {sub !== (p.subhead ?? "") ? (
              <Button label="Save" clickAction={() => act({ subhead: sub }, "PATCH", "Subheading saved.")} />
            ) : null}
          </HStack>
          {p.finals?.some((f) => f.model) ? (
            <HStack gap={2} vAlign="end">
              <TextInput
                label="Pick sheet"
                isOptional
                value={covers}
                onChange={setCovers}
                placeholder={
                  p.covers || p.stars
                    ? `${Object.keys(p.covers ?? {}).length} model covers, ${p.stars?.length ?? 0} stars. Paste new values to change`
                    : "Paste Copy values from the pick sheet"
                }
              />
              {covers ? <Button label="Save" clickAction={saveCovers} /> : null}
              {(p.covers || p.stars) && !covers ? (
                <Button
                  label="Clear"
                  variant="ghost"
                  clickAction={() => act({ covers: null, stars: null }, "PATCH", "Pick sheet cleared.")}
                />
              ) : null}
            </HStack>
          ) : null}
          <Switch
            label="File names on thumbnails"
            description="The client sees each Lightroom file name under its photo"
            value={!!p.labels}
            onChange={(on) => act({ labels: on }, "PATCH", on ? "File names on." : "File names off.")}
          />
          <GalleryKind key={p.token} p={p} act={act} />
          <Selector
            label="Notifications"
            size="sm"
            value={p.notify ?? "selects"}
            onChange={(v) => act({ notify: v }, "PATCH", "Notifications saved.")}
            options={[
              { value: "each", label: "Each action as it happens" },
              { value: "daily", label: "Daily summary" },
              { value: "selects", label: "Selects in only" },
              { value: "off", label: "Off" },
            ]}
          />
          <Switch
            label="Watermark"
            description="Julian Gigola in the bottom third of every frame"
            value={!!p.watermark}
            onChange={(on) => act({ watermark: on }, "PATCH", on ? "Watermark on." : "Watermark off.")}
          />
          {/* Turnstile preview (?turnstile=1|2): a password gate asks for the bot check from a visitor's third wrong try. */}
          {p.hasPass && qflag("turnstile", "[12]") ? (
            <Switch
              label="Bot check"
              description="From the third wrong password, Cloudflare checks the visitor first"
              value={!!p.botCheck}
              onChange={(on) => act({ botCheck: on }, "PATCH", on ? "Bot check on." : "Bot check off.")}
            />
          ) : null}
          <LinkPreview p={p} save={(card) => act({ card }, "PATCH", card ? "Link preview saved." : "Link preview back to auto.")} />
        </VStack>
      ) : null}

      {tab === "frames" ? <FramesTab p={p} changed={changed} busy={busy} /> : null}

      {tab === "activity" ? <ActivityDesk p={p} changed={changed} /> : null}

      {tab === "selects" ? (
        p.selects.length ? (
          <VStack gap={2}>
            <Text>
              {p.selects.length} selected{x.n ? `, ${x.n} extra` : ""}
              {p.paid ? `, $${(p.paid.amount / 100).toFixed(2)} paid` : ""}
              {p.submittedAt
                ? `. Sent ${stampPT(p.submittedAt)}${p.submittedBy ? ` by ${p.submittedBy}` : ""}.`
                : ". Not sent yet: the latest address's picks."}
            </Text>
            <List hasDividers>
              {p.selects.map((id) => (
                <ListItem
                  key={id}
                  startContent={p.deliveredAt ? undefined : <DeskThumb url={frame(p, id)} label={file(id)} />}
                  label={file(id)}
                  description={p.notes[id]}
                />
              ))}
            </List>
            {p.message ? <Text color="secondary">&ldquo;{p.message}&rdquo;</Text> : null}
          </VStack>
        ) : (
          <Text type="supporting">No selects yet.</Text>
        )
      ) : null}

      <Card variant="muted" padding={3} width="100%">
        <HStack gap={2} vAlign="center">
          <div style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            <Text type="supporting">{p.url.replace(/^https?:\/\//, "")}</Text>
          </div>
          <Button label="Copy link" size="sm" variant="ghost" onClick={() => copy(p.url, "Link")} />
          <Button label="New link" size="sm" variant="ghost" clickAction={relink} />
        </HStack>
      </Card>

      {p.sentAt || p.deliveredAt ? (
        <HStack gap={2} vAlign="end" wrap="wrap">
          {/* Narrow: at 390 a full-width input cut both buttons to "Exte…" (QA, 2026-12-04). */}
          <div style={{ width: 96 }}>
            <TextInput label="Extend by, days" value={extendDays} onChange={setExtendDays} />
          </div>
          <Button
            label="Extend"
            isDisabled={!(Number(extendDays) >= 1 && Number(extendDays) <= 90)}
            clickAction={() => act({ action: "extend", days: Number(extendDays) }, "POST", `${Math.round(Number(extendDays))} more days.`)}
          />
          {p.closesAt && Date.parse(p.closesAt) > (clock ?? 0) ? <Button label="Close now" variant="ghost" clickAction={closeNow} /> : null}
        </HStack>
      ) : null}

      {preview ? (
        <VStack gap={2}>
          <Text type="supporting">To {p.email}</Text>
          <TextInput label="Subject" value={subject} onChange={setSubject} />
          <iframe
            title="Email preview"
            srcDoc={preview}
            sandbox=""
            style={{ height: 560, width: "100%", border: 0, borderRadius: 8, background: "#fff" }}
          />
          {mailKind !== "proofs" ? (
            <HStack gap={2}>
              <Button
                label={mailKind === "finals" ? `Send finals to ${p.email}` : mailKind === "added" ? "Mail the new photos" : "Send again"}
                variant="primary"
                isDisabled={!p.email}
                clickAction={sendShown}
              />
              <Button label="Cancel" variant="ghost" onClick={() => setPreview(null)} />
            </HStack>
          ) : null}
        </VStack>
      ) : null}

      {p.deliveredAt && p.added?.length && !preview ? (
        <Card variant="muted" padding={3} width="100%">
          <HStack gap={2} vAlign="center">
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text type="supporting">
                {p.added.length} new {p.added.length === 1 ? "photo" : "photos"} since the delivery. The client has not been told.
              </Text>
            </div>
            <Button label="Preview email" size="sm" isDisabled={!p.email} clickAction={() => showPreview("added")} />
          </HStack>
        </Card>
      ) : null}

      {p.finals?.length && !p.deliveredAt && !preview ? (
        <TextInput label="Finals mail subject" value={finalsSubject} onChange={setFinalsSubject} />
      ) : null}
      <HStack gap={2} wrap="wrap">
        {!p.sentAt && !preview ? (
          <Button label="Preview email" variant="primary" isDisabled={!p.email || !p.frames.length} clickAction={() => showPreview()} />
        ) : null}
        {!p.sentAt && preview && mailKind === "proofs" ? (
          <Button label={`Send to ${p.email}`} variant="primary" clickAction={send} />
        ) : null}
        {p.finals?.length && !p.deliveredAt && !preview ? (
          <Button label="Preview finals email" isDisabled={!p.email} clickAction={() => showPreview("finals")} />
        ) : null}
        {(p.sentAt || p.deliveredAt) && !preview ? (
          <Button label="Resend email" isDisabled={!p.email} clickAction={() => showPreview("resend")} />
        ) : null}
        {p.finals?.length && !p.deliveredAt && !preview ? (
          <Button label={`Send finals to ${p.email ?? "…"}`} variant="primary" isDisabled={!p.email} clickAction={sendFinals} />
        ) : null}
        {p.submittedAt ? <Button label="Copy file names" onClick={() => copy(p.selects.map(file).join("\n"), "File names")} /> : null}
        {p.submittedAt ? (
          <Button label="Picks sheet" href={`/admin/proofs/picks?token=${encodeURIComponent(p.token)}`} target="_blank" />
        ) : null}
        {p.submittedAt ? <Button label="Reopen for changes" clickAction={reopen} /> : null}
        {/* Opens Lightroom (plugin 1.2.9, `Link.lua`) and runs Sync with proof on this gallery only. */}
        {p.selects.length ? (
          <Button label="Sync in Lightroom" href={`lightroom://com.juliangigola.export/sync?token=${encodeURIComponent(p.token)}`} />
        ) : null}
        {!p.deliveredAt && (p.finals?.length || (!p.sentAt && p.frames.length)) ? (
          <Button label="Mark as sent" clickAction={markSent} />
        ) : null}
        <Button label="Open gallery" href={p.url} target="_blank" rel="noreferrer" />
        {!p.sentAt && !p.deliveredAt ? <Button label="Close draft" variant="destructive" clickAction={close} /> : null}
        {!p.archivedAt ? <Button label="Archive" variant="ghost" clickAction={archive} /> : null}
      </HStack>
      {note ? (
        <Text type="supporting" role="status">
          {note}
        </Text>
      ) : null}
    </VStack>
  );
}

/** The link preview (`shareCard`): which frame, and where the crop sits on it. Unset is the first frame, auto-cropped. */
function LinkPreview({ p, save }: { p: ProofRow; save: (card: CardCrop | null) => Promise<void> }) {
  const f = p.frames.find((x) => x.id === p.card?.id) ?? p.frames[0];
  const [at, setAt] = React.useState(() => (f && p.card?.id === f.id ? cropAt(f, p.card) : 0.5));
  // Behind a button: the card is drawn on first fetch, so nothing loads until he asks.
  const [shown, setShown] = React.useState(false);
  if (!f) return null;
  if (!shown)
    return (
      <HStack>
        <Button label="Link preview" size="sm" variant="ghost" onClick={() => setShown(true)} />
      </HStack>
    );
  const sized = p.frames.filter((x) => x.w && x.h);
  // The card is cached an hour: a new crop is a new address.
  const v = p.card ? `${p.card.id}-${p.card.x}-${p.card.y}-${p.card.w}` : f.id;
  const pickFrame = (id: string) => {
    const c = cardCrop(sized.find((x) => x.id === id) ?? f, 0.5);
    setAt(0.5);
    if (c) void save(c);
  };
  const auto = () => {
    setAt(0.5);
    return save(null);
  };
  const cropDone = (n: number) => {
    const c = cardCrop(f, n / 100);
    if (c) void save(c);
  };
  return (
    <VStack gap={2}>
      <Text type="supporting">Link preview</Text>
      {p.watermark && !p.hasPass && !pastCloseDate(p) ? (
        // eslint-disable-next-line @next/next/no-img-element -- the gallery's share card from the Worker
        <img
          src={`/proof/${publicId(p)}/card?v=${v}`}
          alt="Link preview"
          style={{ width: "100%", aspectRatio: "1800 / 945", objectFit: "cover", borderRadius: 4 }}
        />
      ) : (
        <Text type="supporting">Drawn while the gallery is open, watermarked and without a password.</Text>
      )}
      <HStack gap={2} vAlign="end">
        <Selector
          label="Frame"
          size="sm"
          value={f.id}
          isDisabled={!sized.length}
          onChange={pickFrame}
          options={(sized.includes(f) ? sized : [f, ...sized]).map((x) => ({
            value: x.id,
            label: `#${clientOrder(p.frames, p.order).indexOf(x) + 1} · ${x.file}`,
          }))}
        />
        {p.card ? <Button label="Auto" size="sm" variant="ghost" clickAction={auto} /> : null}
      </HStack>
      <Slider
        label="Crop"
        min={0}
        max={100}
        value={Math.round(at * 100)}
        valueDisplay="none"
        isDisabled={!f.w || !f.h}
        onChange={(n: number) => setAt(n / 100)}
        onChangeEnd={cropDone}
      />
    </VStack>
  );
}
