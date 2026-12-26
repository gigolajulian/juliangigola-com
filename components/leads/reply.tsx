"use client";

/* ── Mail: the reply desk's screen (step 4) ──────────────────────
 * Sorted mail to hello@ on the left, the open email and its draft on the
 * right (on a phone the email pushes over the list). The draft is drafted the
 * first time it is opened (`/api/leads/desk`). Its `[[...]]` marks, the
 * prices, dates and times the model could not check, show as highlights;
 * the brackets never reach the email. His signature is not in the box: it is
 * added at send, so an edit can't break it. Send waits UNDO_S (20 s) with Undo and asks
 * nothing of the server until then; leaving the page inside the window, or a
 * window that ends late (app asleep), sends nothing.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack, VStack, StackItem } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { Heading, Text } from "@astryxdesign/core/Text";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { glyph } from "@/components/desk/chrome";
import { Page } from "@/components/leads/lists";
import { ago, deskCall, now, type Size } from "@/lib/leads/lead-desk";
import { CATEGORY_LABEL, type Category } from "@/lib/leads/reply/sort";
import type { MailBody, MailState } from "@/lib/leads/reply/store";
import { canonicalEmail } from "@/lib/seal";
import { errorText } from "@/lib/utils";
import { LATE_MS, sendWords, UNDO_S } from "@/components/leads/compose";

export type DeskMail = { id: string; thread: string | null; category: Category; state: MailState; received: number; body: MailBody };
type Learned = { id: string; source: string; category: Category; at: number; subject: string; reply: string };
type Opened = { draft: { text: string; template: boolean } | null; learned: Learned[]; failed?: boolean };
type Pending = { id: string; text: string; to: string };

const LockGlyph = glyph(
  <>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 018 0v3" />
  </>,
);

const TONE: Record<Category, "teal" | "purple" | "blue" | "orange" | "neutral"> = {
  wedding: "teal",
  portrait: "teal",
  brand: "purple",
  music: "purple",
  collab: "teal",
  press: "neutral",
  client: "blue",
  vendor: "orange",
  other: "neutral",
};
/** Waiting on him: not answered, not filed. */
export const waiting = (m: DeskMail) => m.state === "new" || m.state === "drafted";
/** The Mail tab's AI draft for a lead: its newest drafted email, so the lead page opens the same composer. */
export const draftFor = (mail: DeskMail[] | null, email: string) =>
  mail?.find((m) => m.state === "drafted" && canonicalEmail(m.body.from) === canonicalEmail(email)) ?? null;
const since = (t: number) => ago(new Date(t).toISOString());
const firstName = (m: DeskMail) => m.body.name?.trim().split(/\s+/)[0] || m.body.from;

/** The draft split into plain runs and marked runs (`[[...]]`, a fact to check). */
export function splitMarks(text: string): { text: string; mark: boolean }[] {
  return text
    .split(/(\[\[.*?\]\])/)
    .filter(Boolean)
    .map((t) => (t.startsWith("[[") && t.endsWith("]]") ? { text: t.slice(2, -2), mark: true } : { text: t, mark: false }));
}

const markStyle: React.CSSProperties = {
  background: "color-mix(in oklch, var(--color-border-warning) 22%, transparent)",
  color: "inherit",
  borderRadius: 4,
  padding: "0 2px",
};

/**
 * The editable draft. Uncontrolled and re-keyed per draft, so a re-render never lands on his edits; text nodes and
 * <mark> only, never HTML from the model. `plaintext-only`: a paste comes in as text.
 */
const DraftBox = React.forwardRef<HTMLDivElement, { text: string; disabled: boolean }>(function DraftBox({ text, disabled }, ref) {
  return (
    <div
      ref={ref}
      role="textbox"
      aria-multiline
      aria-label="Reply text"
      contentEditable={disabled ? false : "plaintext-only"}
      suppressContentEditableWarning
      spellCheck
      style={{ padding: "14px 16px", minHeight: 180, whiteSpace: "pre-wrap", lineHeight: 1.6, outline: "none", fontSize: 15 }}
    >
      {splitMarks(text).map((r, i) =>
        r.mark ? (
          <mark key={i} style={markStyle}>
            {r.text}
          </mark>
        ) : (
          r.text
        ),
      )}
    </div>
  );
});
const readBox = (el: HTMLDivElement | null) => (el ? (el.innerText ?? el.textContent ?? "") : "");

export function MailDesk({ mail, reload, top, size, open, title = "Leads" }: { title?: string; mail: DeskMail[]; reload: () => void; top?: React.ReactNode; size: Size; open?: string | null }) {
  const [pick, setPick] = React.useState<string | null>(open ?? null);
  const [opened, setOpened] = React.useState<(Opened & { id: string }) | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [why, setWhy] = React.useState(false);
  const [rev, setRev] = React.useState(0);
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [left, setLeft] = React.useState(0);
  const box = React.useRef<HTMLDivElement>(null);
  const timer = React.useRef<ReturnType<typeof setInterval> | null>(null);
  // On a wide screen the first email waiting is open until he picks one.
  const current = pick ?? (size !== "phone" ? (mail.find(waiting)?.id ?? null) : null);
  const m = mail.find((x) => x.id === current) ?? null;
  const loading = !!current && opened?.id !== current;

  const call = <T,>(body: Record<string, unknown>) => deskCall<T>({ path: "/desk", method: "POST", body: JSON.stringify(body) });
  const got = (id: string) => (o: Opened) => {
    setOpened({ ...o, id });
    setRev((r) => r + 1);
  };
  // Opening drafts it the first time (on the server), so this runs once per email picked.
  React.useEffect(() => {
    if (!current || opened?.id === current) return;
    let live = true;
    deskCall<Opened>({ path: "/desk", method: "POST", body: JSON.stringify({ id: current, do: "open" }) }).then(
      (o) => live && got(current)(o),
      (e: unknown) => live && (setNote(errorText(e)), setOpened({ id: current, draft: null, learned: [], failed: true })),
    );
    return () => {
      live = false;
    };
  }, [current, opened?.id]);
  const show = (id: string) => {
    setPick(id);
    setNote(null);
    setWhy(false);
  };
  const redraft = (id: string) => {
    setBusy(true);
    setNote(null);
    call<Opened>({ id, do: "redraft" })
      .then(got(id))
      .catch((e: unknown) => setNote(errorText(e)))
      .finally(() => setBusy(false));
  };

  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setPending(null);
  };
  React.useEffect(() => stop, []);

  async function sendNow(p: Pending) {
    try {
      const res = await fetch("/api/leads/desk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: p.id, do: "send", text: p.text }),
        cache: "no-store",
      });
      const said = sendWords(res.status, await res.json().catch(() => ({})));
      setNote(said.sent ? `Sent to ${p.to}.` : said.say);
      if (said.sent) reload();
    } catch (e) {
      setNote(navigator.onLine === false ? "Offline. Nothing sent: Send again when you are back." : errorText(e));
    }
  }

  function send() {
    if (!m || pending) return;
    const text = readBox(box.current).trim();
    if (!text) return setNote("Write the reply first.");
    // What goes is what he saw at the tap, for this email, even if he opens another one inside the undo window.
    const p = { id: m.id, text, to: firstName(m) };
    const began = now();
    setNote(null);
    setPending(p);
    setLeft(UNDO_S);
    timer.current = setInterval(() => {
      const gone = now() - began;
      if (gone < UNDO_S * 1000) return setLeft(Math.ceil((UNDO_S * 1000 - gone) / 1000));
      stop();
      if (gone > LATE_MS) return setNote(`Not sent: the app was away during the ${UNDO_S} s. Send again if you still want it.`);
      void sendNow(p);
    }, 250);
  }

  const notLead = (id: string) => {
    setBusy(true);
    call({ id, do: "not_lead" })
      .then(() => {
        setPick(null);
        reload();
      })
      .catch((e: unknown) => setNote(errorText(e)))
      .finally(() => setBusy(false));
  };

  const list = (
    <List hasDividers>
      {mail.map((x) => (
        <ListItem
          key={x.id}
          align="first-line"
          isSelected={x.id === current}
          onClick={() => show(x.id)}
          label={
            <HStack gap={2} vAlign="center">
              <StackItem size="fill">
                <Text type="large" weight="semibold" maxLines={1}>
                  {x.body.name || x.body.from}
                </Text>
              </StackItem>
              <Text type="code" size="xsm" color="secondary">
                {since(x.received)}
              </Text>
            </HStack>
          }
          description={
            <VStack gap={1}>
              <Text type="body" size="sm" color="secondary" maxLines={1}>
                {x.body.subject || x.body.text.slice(0, 80)}
              </Text>
              <HStack gap={1}>
                <Badge label={CATEGORY_LABEL[x.category]} variant={TONE[x.category]} />
                {x.state === "drafted" ? <Badge label="Draft ready" variant="neutral" /> : null}
                {x.state === "replied" ? <Badge label="Replied" variant="neutral" /> : null}
              </HStack>
            </VStack>
          }
        />
      ))}
    </List>
  );

  const marks = opened?.draft ? splitMarks(opened.draft.text).some((r) => r.mark) : false;
  const pane = m ? (
    <VStack gap={4}>
      {size === "phone" ? (
        <HStack>
          <Button label="All mail" variant="ghost" size="sm" onClick={() => setPick(null)} />
        </HStack>
      ) : null}
      <VStack gap={2}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Badge label={CATEGORY_LABEL[m.category]} variant={TONE[m.category]} />
          <Text type="code" size="xsm" color="secondary">
            {since(m.received)} ago
          </Text>
        </HStack>
        <Heading level={2} weight="bold">
          {m.body.subject || "(no subject)"}
        </Heading>
        <Text type="body" size="sm" color="secondary">
          {m.body.name ? `${m.body.name} <${m.body.from}>` : m.body.from}
        </Text>
        <div style={{ whiteSpace: "pre-wrap", padding: "14px 16px", borderRadius: 14, background: "var(--color-background-muted)" }}>
          <Text type="body">{m.body.text}</Text>
        </div>
      </VStack>

      {m.state === "replied" ? (
        <Text color="secondary">Answered.</Text>
      ) : loading ? (
        <Text color="secondary" role="status">
          Writing a draft…
        </Text>
      ) : opened && !opened.draft && !opened.failed ? (
        <VStack gap={3}>
          <Text color="secondary">Looks like a sales pitch, so no draft was written.</Text>
          <HStack>
            <Button label="Not a lead" variant="primary" isDisabled={busy} onClick={() => notLead(m.id)} />
          </HStack>
        </VStack>
      ) : opened?.draft ? (
        <VStack gap={3}>
          <div style={{ borderRadius: 14, overflow: "hidden", boxShadow: "inset 0 0 0 1px var(--color-border)" }}>
            <HStack gap={2} vAlign="center" padding={2}>
              <StackItem size="fill">
                <Text type="code" size="xsm" color="secondary">
                  {opened.draft.template ? "TEMPLATE REPLY" : "SUGGESTED REPLY"}
                </Text>
              </StackItem>
              {opened.learned.length ? (
                <Button label="What it learned from" variant="ghost" size="sm" onClick={() => setWhy((w) => !w)} />
              ) : null}
            </HStack>
            <DraftBox key={`${m.id}:${rev}`} ref={box} text={opened.draft.text} disabled={!!pending || busy} />
            <HStack gap={2} vAlign="center" padding={2}>
              <Icon icon={LockGlyph} color="secondary" />
              <Text type="body" size="sm" color="secondary">
                Your Gmail signature is added when you send. Editing above can&apos;t change it.
              </Text>
            </HStack>
          </div>
          {why ? (
            <List hasDividers>
              {opened.learned.map((l) => (
                <ListItem
                  key={l.id}
                  label={
                    <Text type="code" size="xsm" color="accent">
                      {`${CATEGORY_LABEL[l.category]} · ${new Date(l.at).toLocaleDateString("en-US", { month: "short", year: "numeric" })}${l.source === "icloud" ? " · older mail" : ""}`}
                    </Text>
                  }
                  description={
                    <Text type="body" size="sm" maxLines={3}>
                      {l.reply}
                    </Text>
                  }
                />
              ))}
            </List>
          ) : null}
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button label="Send" variant="primary" isDisabled={!!pending || busy} onClick={send} />
            <Button label="Redraft" variant="secondary" isDisabled={!!pending || busy} onClick={() => redraft(m.id)} />
            <Button label="Not a lead" variant="ghost" isDisabled={!!pending || busy} onClick={() => notLead(m.id)} />
            {marks ? (
              <Text type="body" size="sm" color="secondary">
                Marked lines are facts. Check them.
              </Text>
            ) : null}
          </HStack>
        </VStack>
      ) : null}
      {note ? (
        <Text type="body" size="sm" color="secondary" role="status">
          {note}
        </Text>
      ) : null}
    </VStack>
  ) : (
    <Text color="secondary">{mail.length ? "Pick an email." : "No mail waiting."}</Text>
  );

  const toast = pending ? (
    <div
      role="status"
      style={{
        position: "fixed",
        left: "50%",
        transform: "translateX(-50%)",
        bottom: size === "phone" ? "calc(80px + env(safe-area-inset-bottom))" : 24,
        zIndex: 30,
        width: "min(420px, calc(100vw - 32px))",
        padding: "12px 14px",
        borderRadius: 16,
        background: "var(--color-background-popover)",
        boxShadow: "0 12px 30px -10px rgb(0 0 0 / 0.6), inset 0 0 0 1px var(--color-border)",
      }}
    >
      <VStack gap={2}>
        <HStack gap={2} vAlign="center">
          <StackItem size="fill">
            <Text type="body" weight="medium">
              Sending to {pending.to} in {left} s
            </Text>
          </StackItem>
          <Button label="Undo" variant="primary" onClick={() => (stop(), setNote("Not sent. The draft is still here."))} />
        </HStack>
        <ProgressBar label="Time to undo" isLabelHidden value={((UNDO_S - left) / UNDO_S) * 100} />
      </VStack>
    </div>
  ) : null;

  const shown = mail.filter(waiting).length;
  return (
    <Page meta={`${shown} waiting`} title={title} tabs={top}>
      {size === "phone" ? (
        m ? pane : list
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(260px, 340px) minmax(0, 1fr)", gap: 24, alignItems: "start" }}>
          {list}
          {pane}
        </div>
      )}
      {toast}
    </Page>
  );
}
