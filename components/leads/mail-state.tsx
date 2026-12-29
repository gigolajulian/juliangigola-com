"use client";

/* ── what his last tracked email did, on the desk ─────────────────
 * One read of `/api/leads/track` for the whole desk, kept here and shared:
 * the lead rows draw a small mark after the name (a ring: opened, likely;
 * teal: clicked; red: bounced; nothing: nothing yet), the lead page draws
 * one "Last email" line that opens the short history. No counts, devices or
 * places: an open is only ever "likely" (Apple and Gmail fetch the pixel).
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { Text } from "@astryxdesign/core/Text";
import { deskCall } from "@/lib/leads/lead-desk";
import { canonicalEmail } from "@/lib/seal";

export type MailState = {
  track: string;
  subject?: string;
  state: "drafted" | "sent" | "delivered" | "bounced";
  at: string;
  opened?: string;
  clicked?: string;
};
type Hit = { kind: "open" | "click"; at: string; proxy?: string | null; url?: string };
type Mark = "opened" | "clicked" | "bounced" | null;

let states: Record<string, MailState> = {};
const subs = new Set<() => void>();
let asked = 0;

/** Reads every lead's latest tracked email again (after a send, or when the desk loads). Quiet on failure: the marks just stay. */
export function refreshMail() {
  asked = Date.now();
  deskCall<{ leads: Record<string, MailState> }>({ path: "/track" })
    .then((o) => {
      states = Object.fromEntries(Object.entries(o.leads ?? {}).map(([k, v]) => [canonicalEmail(k), v]));
      subs.forEach((f) => f());
    })
    .catch(() => undefined);
}

/** Every lead's last tracked email, by canonical address. */
export function useMails(): Record<string, MailState> {
  const s = React.useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => states,
    () => states,
  );
  React.useEffect(() => {
    if (Date.now() - asked > 60_000) refreshMail();
  }, []);
  return s;
}
function useMail(email: string | undefined): MailState | undefined {
  const s = useMails();
  return email ? s[canonicalEmail(email)] : undefined;
}

export const markOf = (m: MailState | undefined): Mark =>
  !m ? null : m.state === "bounced" ? "bounced" : m.clicked ? "clicked" : m.opened ? "opened" : null;

const MARK_WORDS = { opened: "Opened, likely", clicked: "Clicked", bounced: "Bounced" } as const;

function Dot({ mark }: { mark: Exclude<Mark, null> }) {
  const style: React.CSSProperties =
    mark === "opened"
      ? { border: "1.5px solid var(--color-text-primary)" }
      : { background: mark === "clicked" ? "var(--color-accent)" : "var(--color-error)" };
  return <span style={{ display: "inline-block", width: 7, height: 7, borderRadius: "50%", flex: "none", ...style }} />;
}

/** The mark after a lead's name in a row. */
export function MailDot({ email }: { email?: string }) {
  const mark = markOf(useMail(email));
  if (!mark) return null;
  return (
    <span
      role="img"
      aria-label={`Last email: ${MARK_WORDS[mark]}`}
      title={`Last email: ${MARK_WORDS[mark]}`}
      style={{ display: "inline-flex" }}
    >
      <Dot mark={mark} />
    </span>
  );
}

const clock = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return d.toLocaleString("en-US", { ...(today ? {} : { month: "short", day: "numeric" }), hour: "numeric", minute: "2-digit" });
};

/** "Opened 9:44 PM · likely", "Clicked 9:46 PM", "Bounced", "Sent 9:30 PM". */
export function lineOf(m: MailState): string {
  if (m.state === "bounced") return "Bounced · check the address";
  if (m.clicked) return `Clicked ${clock(m.clicked)}`;
  if (m.opened) return `Opened ${clock(m.opened)} · likely`;
  if (m.state === "drafted") return `Draft · ${clock(m.at)}`;
  return `${m.state === "delivered" ? "Delivered" : "Sent"} ${clock(m.at)}`;
}

/** The lead page's one line under the next step, and its short history on a tap. */
export function MailLine({ email }: { email: string }) {
  const m = useMail(email);
  const [open, setOpen] = React.useState(false);
  const [hist, setHist] = React.useState<[string, string][] | null>(null);
  if (!m) return null;
  const mark = markOf(m);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (!next) return;
    deskCall<{ record: { drafted: string; sent?: { at: string }; bounced?: { at: string; reason: string } }; hits: Hit[] }>({
      path: `/track?t=${m.track}`,
    })
      .then(({ record, hits }) => {
        const sent = record.sent ? Date.parse(record.sent.at) : null;
        const rows: [string, string][] = [["Drafted", record.drafted]];
        if (record.sent) rows.push(["Sent", record.sent.at]);
        if (record.bounced) rows.push([`Bounced · ${record.bounced.reason}`, record.bounced.at]);
        else if (sent !== null && Date.now() - sent >= 600_000) rows.push(["Delivered", new Date(sent + 600_000).toISOString()]);
        // Before the send it was his own preview; an open in the first minute is the mail server, not them.
        for (const h of hits)
          if (sent !== null && Date.parse(h.at) >= sent + (h.kind === "open" ? 60_000 : 0))
            rows.push([h.kind === "open" ? "Opened · likely" : "Clicked", h.at]);
        setHist(rows.sort((a, b) => Date.parse(a[1]) - Date.parse(b[1])));
      })
      .catch(() => setHist([["Can't read the history right now", new Date().toISOString()]]));
  };

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        style={{ all: "unset", display: "flex", gap: 10, alignItems: "center", width: "100%", cursor: "pointer", minHeight: 32 }}
      >
        <Text type="code" size="xsm" color="secondary">
          Last email
        </Text>
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          <Text type="body" size="sm">
            {m.subject ?? ""}
          </Text>
        </span>
        {mark ? <Dot mark={mark} /> : null}
        <span style={{ whiteSpace: "nowrap", color: m.state === "bounced" ? "var(--color-text-error)" : undefined }}>
          <Text type="body" size="sm" color={m.state === "bounced" ? "inherit" : "secondary"}>
            {lineOf(m)}
          </Text>
        </span>
        <span aria-hidden style={{ transition: "transform .2s cubic-bezier(.23,1,.32,1)", transform: open ? "rotate(90deg)" : "none" }}>
          ›
        </span>
      </button>
      {open ? (
        <ul style={{ listStyle: "none", margin: "8px 0 0", padding: "8px 0 0", borderTop: "1px solid var(--color-border, #ffffff1a)" }}>
          {(hist ?? [["Loading", ""]]).map(([k, at], i) => (
            <li key={i} style={{ display: "flex", gap: 12, padding: "3px 0" }}>
              <Text type="body" size="sm">
                {k}
              </Text>
              <span style={{ marginLeft: "auto" }}>
                <Text type="code" size="xsm" color="secondary" hasTabularNumbers>
                  {at ? clock(at) : ""}
                </Text>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
