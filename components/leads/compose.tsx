"use client";

/* ── Write reply: the compose sheet on the lead page ─────────────
 * To, subject, a template, the message, Write / Preview (the exact HTML Gmail
 * gets, with his signature) and tracking, on by default. Each pause in typing
 * saves the Gmail draft (`/api/leads/draft`), so Gmail always holds what the
 * sheet shows. Send waits UNDO_S (20 s) with Undo: nothing is asked of the server
 * until it ends, so Undo, closing the sheet or closing the app sends nothing.
 * A window that comes back late (app in the background, laptop asleep) sends
 * nothing either: he taps Send again. The send itself is `/api/leads/send`,
 * Julian's own Access sign-in only, one email per draft for any number of taps.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { Layout, LayoutContent, LayoutFooter, LayoutHeader, HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { deskCall } from "@/lib/leads/lead-desk";
import { fillTemplate, type Template } from "@/lib/leads/lead-crm";
import type { LeadSummary } from "@/lib/leads/leads";
import { bodyHtml, SIGNATURE_FALLBACK } from "@/lib/leads/mail/html";
import { errorText } from "@/lib/utils";
import { useUnsaved } from "@/components/leads/unsaved";

/** One undo window for every send in the desk (this sheet and the Mail screen). */
export const UNDO_S = 20;
/** A send window that ends this late (the page was asleep) sends nothing. */
export const LATE_MS = (UNDO_S + 5) * 1000;
const SAVE_MS = 1200;

type Draft = { id: string; messageId: string };
type Mail = { to: string; subject: string; text: string };

/** What the send route's answer means, in his words. */
export function sendWords(status: number, body: { status?: string; error?: string }): { sent: boolean; say: string } {
  if (status === 200 && body.status === "sent") return { sent: true, say: "Sent." };
  if (status === 202) return { sent: false, say: "No answer yet. Nothing is sent twice: check Gmail in a minute." };
  if (body.status === "edited") return { sent: false, say: "Changed in Gmail since this preview. Nothing sent: look it over and Send again." };
  if (body.status === "gone") return { sent: false, say: "That draft is gone from Gmail (sent or discarded there). Nothing sent." };
  return { sent: false, say: body.error ?? `Not sent (${status}).` };
}

export function ComposeSheet({
  isOpen,
  onOpenChange,
  lead,
  templates,
  start,
  replyTo,
  onSent,
  sheet,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  lead: LeadSummary;
  templates: Template[];
  /** The first subject and message: the next step's mail when there is one. */
  start: { subject: string; text: string };
  /** Their last Gmail message, so the reply lands in its thread. */
  replyTo?: string;
  onSent: (say: string) => void;
  /** On an iPhone (lib/flags/leadsios.ts): a bottom sheet you pull down to close, in place of the drawer. */
  sheet?: boolean;
}) {
  const first = lead.name?.split(" ")[0] || "there";
  const [mail, setMail] = React.useState<Mail>({ to: lead.email, ...start });
  useUnsaved(mail);
  const [track, setTrack] = React.useState(true);
  const [tab, setTab] = React.useState("write");
  const [saved, setSaved] = React.useState<string>("Not saved yet");
  const [note, setNote] = React.useState<string | null>(null);
  const [left, setLeft] = React.useState<number | null>(null); // seconds left in the undo window; null when not sending
  const [busy, setBusy] = React.useState(false);
  const draft = React.useRef<Draft | null>(null);
  const saving = React.useRef<Promise<unknown>>(Promise.resolve());
  const dirty = React.useRef(false);
  const timer = React.useRef<ReturnType<typeof setInterval> | null>(null);

  const ok = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(mail.to.trim()) && !!mail.subject.trim() && !!mail.text.trim();

  /** Saves the Gmail draft once, after any save already running. */
  const save = React.useCallback(() => {
    const body = { ...mail, to: mail.to.trim(), track, ...(replyTo ? { replyTo } : {}), ...(draft.current ? { id: draft.current.id } : {}) };
    dirty.current = false;
    setSaved("Saving to Gmail draft…");
    const run = saving.current.then(() =>
      deskCall<{ draft: Draft }>({ path: "/draft", method: "POST", body: JSON.stringify(body) }).then(
        (o) => {
          draft.current = { id: o.draft.id, messageId: o.draft.messageId };
          setSaved(`Saved to Gmail draft · ${new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`);
        },
        (e: unknown) => {
          dirty.current = true;
          setSaved("Not saved");
          throw e;
        },
      ),
    );
    saving.current = run.catch(() => undefined);
    return run;
  }, [mail, track, replyTo]);

  // Each pause in typing saves the draft.
  React.useEffect(() => {
    if (!isOpen || !ok || !dirty.current) return;
    const t = setTimeout(() => save().catch((e: unknown) => setNote(errorText(e))), SAVE_MS);
    return () => clearTimeout(t);
  }, [isOpen, ok, save, mail, track]);

  const edit = (p: Partial<Mail>) => {
    dirty.current = true;
    setMail((m) => ({ ...m, ...p }));
  };
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setLeft(null);
  };
  React.useEffect(() => stop, []);

  async function sendNow() {
    setBusy(true);
    try {
      if (dirty.current || !draft.current) await save();
      else await saving.current;
      const res = await fetch("/api/leads/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft.current),
        cache: "no-store",
      });
      const said = sendWords(res.status, await res.json().catch(() => ({})));
      if (said.sent) {
        draft.current = null;
        onSent(`Sent to ${mail.to.trim()}.`);
        onOpenChange(false);
      } else setNote(said.say);
    } catch (e) {
      setNote(navigator.onLine === false ? "Offline. Nothing sent: Send again when you are back." : errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function send() {
    if (!ok || left !== null || busy) return;
    setNote(null);
    const began = Date.now();
    setLeft(UNDO_S);
    timer.current = setInterval(() => {
      const gone = Date.now() - began;
      if (gone < UNDO_S * 1000) return setLeft(Math.ceil((UNDO_S * 1000 - gone) / 1000));
      stop();
      if (gone > LATE_MS) return setNote(`Not sent: the app was away during the ${UNDO_S} s. Send again if you still want it.`);
      void sendNow();
    }, 250);
  }

  const close = (open: boolean) => {
    if (open) return onOpenChange(true);
    stop(); // closing inside the window sends nothing
    onOpenChange(false);
  };

  const usable = templates.filter((t) => t.id !== "renew" || lead.licence);
  const html = React.useMemo(
    () => `<body style="margin:0;padding:16px;background:#fff">${bodyHtml(mail.text || " ", SIGNATURE_FALLBACK)}</body>`,
    [mail.text],
  );

  const form = (
      <Layout
        height={sheet ? "fill" : undefined}
        header={
          sheet ? (
            <LayoutHeader>
              <Heading level={2}>{`Reply to ${first}`}</Heading>
            </LayoutHeader>
          ) : (
            <DrawerHeader title={`Reply to ${first}`} onOpenChange={close} />
          )
        }
        content={
          <LayoutContent>
            <VStack gap={3}>
              <TextInput label="To" size="sm" value={mail.to} onChange={(v) => edit({ to: v })} isDisabled={left !== null || busy} />
              <TextInput label="Subject" size="sm" value={mail.subject} onChange={(v) => edit({ subject: v })} isDisabled={left !== null || busy} />
              {usable.length ? (
                <Selector
                  label="Template"
                  size="sm"
                  placeholder="Start from a template"
                  value={undefined}
                  options={usable.map((t) => t.name)}
                  onChange={(name) => {
                    const t = usable.find((x) => x.name === name);
                    if (t) edit({ subject: fillTemplate(t.subject, lead), text: fillTemplate(t.body, lead) });
                  }}
                  isDisabled={left !== null || busy}
                />
              ) : null}
              <SegmentedControl label="Write or preview" size="sm" value={tab} onChange={setTab}>
                <SegmentedControlItem value="write" label="Write" />
                <SegmentedControlItem value="preview" label="Preview" />
              </SegmentedControl>
              {tab === "write" ? (
                <TextArea label="Message" isLabelHidden rows={14} value={mail.text} onChange={(v) => edit({ text: v })} isDisabled={left !== null || busy} />
              ) : (
                <iframe
                  title="The email as it goes out"
                  sandbox=""
                  srcDoc={html}
                  style={{ width: "100%", height: 420, border: 0, borderRadius: 10, background: "#fff" }}
                />
              )}
              {note ? (
                <Text type="body" size="sm" color="secondary" role="status">
                  {note}
                </Text>
              ) : null}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            {left !== null ? (
              <VStack gap={2}>
                <HStack gap={2} vAlign="center">
                  <StackItem size="fill">
                    {/* Text is inline: the stack keeps the address on its own line (QA #1825). */}
                    <VStack gap={0.5}>
                      <Text type="body" weight="medium">
                        Sending in {left} s
                      </Text>
                      <Text type="body" size="sm" color="secondary">
                        to {mail.to.trim()}
                      </Text>
                    </VStack>
                  </StackItem>
                  <Button label="Undo" variant="primary" onClick={() => (stop(), setNote("Not sent."))} data-autofocus />
                </HStack>
                <ProgressBar label="Time to undo" isLabelHidden value={((UNDO_S - left) / UNDO_S) * 100} />
              </VStack>
            ) : (
              <HStack gap={3} vAlign="center" wrap="wrap">
                <Switch label="Tracking" size="sm" value={track} onChange={(v) => ((dirty.current = true), setTrack(v))} isDisabled={busy} />
                <StackItem size="fill">
                  <Text type="code" size="xsm" color="secondary">
                    {saved}
                  </Text>
                </StackItem>
                <Button label={busy ? "Sending" : "Send"} variant="primary" isDisabled={!ok || busy} onClick={send} />
              </HStack>
            )}
          </LayoutFooter>
        }
      />
  );
  return sheet ? (
    <BottomSheet isOpen={isOpen} onOpenChange={close} label={`Reply to ${first}`} height="tall">
      {form}
    </BottomSheet>
  ) : (
    <Drawer isOpen={isOpen} onOpenChange={close} label={`Reply to ${first}`} width={560} purpose="form" experimental={{ isFullWidthOnMobile: true }}>
      {form}
    </Drawer>
  );
}
