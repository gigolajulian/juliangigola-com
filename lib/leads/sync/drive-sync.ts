/* ── Drive filing: a folder per lead on hello@'s Drive ──────────────
 * Run by the Sheet cron (`app/api/leads/sheet`), every ten minutes.
 * - From Call booked on (never Lost), a lead gets `Clients/<Name> - <type>
 *   <YYYY-MM>/` with its numbered subfolders. The id is kept on the lead.
 * - After a consult call, the recording, transcript and Gemini notes Google
 *   attached to its calendar event move into `01 Consult`. Only calls that
 *   end after FILE_FROM, so nothing filed before this shipped is touched.
 * - At Confirmed or Shot, a crew shared drive is made with hello@ as its only
 *   member. Nothing here shares, invites or mails anyone: Julian asked on
 *   2026-12-10 that nothing reaches clients or crew yet.
 * Folders need only `drive.file`; moving Meet's files and making shared
 * drives need `drive` (`scripts/gsc-auth.mjs cal`). Until that consent is
 * given those steps answer 403 and are skipped, the folders still come.
 * ─────────────────────────────────────────────────────────────── */
import type { Sealer } from "@/lib/seal";
import type { InboxKV as KV } from "@/lib/kv";
import { googleApi } from "@/lib/google";
import { HttpError } from "@/lib/http";
import { leadSummaries, openLead, writeLead } from "../lead-store";
import { listStage, STAGES, type Lead, type LeadSummary } from "../leads";

const FILES = "https://www.googleapis.com/drive/v3/files";
const DRIVES = "https://www.googleapis.com/drive/v3/drives";
const FOLDER = "application/vnd.google-apps.folder";
export const CLIENTS_ID = "drive:clients";
/** Consults ending before this are left where Google put them. */
export const FILE_FROM = Date.parse("2026-12-11T00:00:00Z");
/** Google takes a while to attach the recording; a call is checked this long after it ends, then marked done. */
const SETTLE_MS = 3 * 24 * 3600_000;
/** Google calls per run, so a backfill of old leads spreads over several runs. */
const BUDGET = 30;

export const LEAD_FOLDERS = ["01 Consult", "02 Contract", "03 Invoices", "04 Plan", "06 Delivery"];
export const CREW_FOLDERS = ["Call sheet", "Moodboard", "Working selects", "Retouch"];

const from = (s: string) => STAGES.indexOf(s as Lead["stage"]);
/** A folder from Call booked on, never for a lost lead. */
export const wantsFolder = (l: Pick<LeadSummary, "stage" | "outcome">) => listStage(l) !== "Lost" && from(l.stage) >= from("Call booked");
/** A crew drive while the shoot is ahead or just shot. */
export const wantsCrew = (l: Pick<LeadSummary, "stage" | "outcome">) => ["Confirmed", "Shot"].includes(listStage(l));

/** `Myah - Portraits 2026-12`: Drive's name rules allow anything but a slash reads as a path to people. */
export const folderName = (l: Pick<Lead, "name" | "kind" | "when" | "shootOn" | "firstAt">) => {
  const kind = (l.kind ?? "")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
  const month = (l.shootOn ?? l.when ?? l.firstAt).slice(0, 7);
  return `${l.name.replace(/\//g, "-").trim()} - ${[kind, month].filter(Boolean).join(" ")}`;
};

/** A 403 is the `drive` scope not given yet: skipped, not an error. */
const unscoped = (e: unknown) => e instanceof HttpError && e.status === 403;

/** Files the desk into Drive, within one run's budget. Returns what it did. Throws Google's status, never a token. */
export async function fileDrive(kv: KV, s: Sealer, oauth: string | undefined, now = Date.now()) {
  const done = { folders: 0, filed: 0, crews: 0 };
  let left = BUDGET;
  const api = <T>(path: string, init?: { method?: string; body?: unknown }) => {
    left--;
    return googleApi<T>(oauth, path, init);
  };
  const mkdir = async (name: string, parent: string) =>
    (await api<{ id: string }>(`${FILES}?supportsAllDrives=true&fields=id`, { body: { name, mimeType: FOLDER, parents: [parent] } })).id;

  // shortcut: opens every lead from Call booked on each run (one KV read each); keep a done marker in the summary if the desk passes a few hundred.
  const { leads } = await leadSummaries(kv, s, now);
  for (const sum of leads) {
    if (left < 8) break;
    if (!sum.id || sum.trashedAt || !wantsFolder(sum)) continue;
    const lead = await openLead(kv, s, sum.id, "drive open");
    if (!lead) continue;
    const drive = { ...lead.drive };
    try {
      if (!drive.folder) {
        let root = await kv.get(CLIENTS_ID);
        if (!root) {
          root = (await api<{ id: string }>(`${FILES}?fields=id`, { body: { name: "Clients", mimeType: FOLDER } })).id;
          await kv.put(CLIENTS_ID, root);
        }
        drive.folder = await mkdir(folderName(lead), root);
        for (const name of LEAD_FOLDERS) {
          const id = await mkdir(name, drive.folder);
          if (name === "01 Consult") drive.consult = id;
        }
        done.folders++;
      }

      if (wantsCrew(lead) && !drive.crew) {
        try {
          // requestId makes a retry after a lost answer return the same drive, not a second one.
          const made = await api<{ id: string }>(`${DRIVES}?requestId=crew-${sum.id.slice(0, 40)}`, {
            body: { name: `Crew: ${folderName(lead)}` },
          });
          for (const name of CREW_FOLDERS) await mkdir(name, made.id);
          drive.crew = made.id;
          done.crews++;
        } catch (e) {
          if (!unscoped(e)) throw e;
        }
      }

      if (drive.consult) {
        const calls = lead.events.filter((e) => e.kind === "call" && e.ref && !drive.filed?.includes(e.ref));
        for (const call of calls) {
          if (left < 4) break;
          const { items = [] } = await api<{ items?: { end?: { dateTime?: string }; attachments?: { fileId?: string }[] }[] }>(
            `/calendars/primary/events?privateExtendedProperty=${encodeURIComponent(`jgBooking=${call.ref}`)}&showDeleted=false`,
          );
          const end = Date.parse(items[0]?.end?.dateTime ?? "");
          // No event, or one before filing began: nothing to file, ever.
          if (!items[0] || !(end >= FILE_FROM)) {
            drive.filed = [...(drive.filed ?? []), call.ref!];
            continue;
          }
          if (end > now) continue;
          try {
            for (const a of items[0].attachments ?? []) {
              if (!a.fileId || left < 2) continue;
              const f = await api<{ parents?: string[] }>(`${FILES}/${a.fileId}?fields=parents&supportsAllDrives=true`);
              if (f.parents?.includes(drive.consult)) continue;
              await api(
                `${FILES}/${a.fileId}?addParents=${drive.consult}&removeParents=${(f.parents ?? []).join(",")}&supportsAllDrives=true&fields=id`,
                { method: "PATCH", body: {} },
              );
              done.filed++;
            }
          } catch (e) {
            if (!unscoped(e)) throw e;
            continue;
          }
          if (now - end > SETTLE_MS) drive.filed = [...(drive.filed ?? []), call.ref!];
        }
      }
    } finally {
      // Kept even when a step threw, so the next run never makes a second folder. Read again just before the write:
      // a desk edit made during the Google calls is kept.
      if (JSON.stringify(drive) !== JSON.stringify(lead.drive ?? {})) {
        const fresh = await openLead(kv, s, sum.id, "drive write");
        if (fresh) await writeLead(kv, s, sum.id, { ...fresh, drive });
      }
    }
  }
  return done;
}
