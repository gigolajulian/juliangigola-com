/* ── is hello@'s Google still connected: the booking Worker's hourly check ──
 * One refresh token (`GCAL_OAUTH`) runs Calendar, Gmail, Sheets and Drive,
 * and a revoked or expired one fails all four quietly. Every hour the Worker
 * asks `app/api/health/google`, which reads hello@'s labels: one cheap call
 * that proves the token. At 9 AM Pacific it also reads hello@'s filters and
 * checks the three that sort the site's own mail are still there. Read only:
 * nothing here creates or changes a filter. Problems come back as lines for
 * the Worker's alert; none carries a token, only Google's status.
 * ─────────────────────────────────────────────────────────────── */
import { googleApi } from "@/lib/google";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

/** The site's mail sender every sorting filter matches on. */
export const SITE_SENDER = "enquiries@notifications.juliangigola.com";

/* The live filters on 2026-12-10, read in hello@'s Gmail settings:
     from:(SITE_SENDER) subject:("Site error")         → Skip Inbox, label "Site"
     from:(SITE_SENDER) subject:inquiry                → label "Inquiries"
     from:(SITE_SENDER) subject:(-inquiry -"Site error") → label "Booking"
   A filter counts when it is from the site's sender, adds the label and its subject still names `subject`. */
export const EXPECTED_FILTERS = [
  { label: "Site", subject: "Site error" },
  { label: "Inquiries", subject: "inquiry" },
  { label: "Booking", subject: "-inquiry" },
];

type Filter = { criteria?: { from?: string; subject?: string; query?: string }; action?: { addLabelIds?: string[] } };

/** Lines naming what is wrong with hello@'s Google connection, and with its sorting filters when `filters`. Empty when all is well. */
export async function googleHealth(secret: string | undefined, filters: boolean): Promise<string[]> {
  let labels: { id: string; name: string }[];
  try {
    labels = (await googleApi<{ labels?: { id: string; name: string }[] }>(secret, `${GMAIL}/labels`)).labels ?? [];
  } catch (e) {
    // `lib/google.ts` errors carry Google's code and status only, never the token.
    return [`Google token: ${String(e).slice(0, 200)}`];
  }
  if (!filters) return [];
  let list: Filter[];
  try {
    list = (await googleApi<{ filter?: Filter[] }>(secret, `${GMAIL}/settings/filters`)).filter ?? [];
  } catch (e) {
    return [`Gmail filters unread: ${String(e).slice(0, 200)}`];
  }
  return EXPECTED_FILTERS.flatMap(({ label, subject }) => {
    const id = labels.find((l) => l.name === label)?.id;
    if (!id) return [`Gmail label "${label}" is gone`];
    // A filter saved as one "has the words" query keeps everything in `query`, so all three fields are read as one.
    const found = list.some((f) => {
      const all = `${f.criteria?.from ?? ""} ${f.criteria?.subject ?? ""} ${f.criteria?.query ?? ""}`;
      return f.action?.addLabelIds?.includes(id) && all.includes(SITE_SENDER) && all.includes(subject);
    });
    return found ? [] : [`Gmail filter for "${label}" is missing (from ${SITE_SENDER}, subject ${subject})`];
  });
}
