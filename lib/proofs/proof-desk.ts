/**
 * The proofs desk's non-UI half (`components/proofs/desk.tsx` and the
 * lead's proof card): the admin fetch and how a gallery's state reads.
 * Browser only, like `lib/leads/lead-desk.ts`.
 */
import { adminCall } from "@/lib/admin/admin-call";
import { clientOrder, isTestEmail, shotOrder, stage, type CardCrop, type Proof, type ProofFrame } from "@/lib/proofs/proof-model";
import { CARD } from "@/lib/proofs/watermark";

/** A gallery as `/api/proof/list` answers it, with its client link. No password hash ever reaches the desk: only whether there is one. */
export type ProofRow = Omit<Proof, "pass"> & { url: string; hasPass?: boolean };

/** The desk's own small copy of a frame (`/api/proof/img`, behind the /admin sign-in). `final`: the finals' copy,
    which stands in once a gallery is delivered and its proof copies are gone. */
export const proofImg = (token: string, id: string, final = false) =>
  `/api/proof/img?token=${token}&id=${encodeURIComponent(id)}${final ? "&final=1" : ""}`;

export const proofApi = <T = Record<string, unknown>>({ path = "", ...init }: RequestInit & { path?: string } = {}) =>
  adminCall<T>(`/api/proof${path}`, init);

export const pastCloseDate = (p: Proof) => !!p.closesAt && Date.parse(p.closesAt) < Date.now();
export const proofStatus = (p: Proof) =>
  p.offline
    ? "Offline"
    : p.deliveredAt
      ? `Delivered${p.firstDownloadAt ? ", downloaded" : ""}${pastCloseDate(p) ? " · closed" : ""}`
      : `${stage(p)}${p.checkout && !p.submittedAt ? ", paying" : ""}${pastCloseDate(p) ? " · closed" : ""}`;

/** The widest box of the share card's photo shape that fits a frame. */
const cardBox = (f: Pick<ProofFrame, "w" | "h">) => {
  const shape = (CARD.w - CARD.photoLeft) / CARD.h,
    w = Math.min(f.w, Math.round(f.h * shape));
  return { w, h: Math.round(w / shape) };
};

/** The link-preview crop of one frame at `at` (0 top or left, 1 bottom or right). Null when Lightroom sent no size. */
export function cardCrop(f: Pick<ProofFrame, "id" | "w" | "h">, at: number): CardCrop | null {
  if (!f.w || !f.h) return null;
  const { w, h } = cardBox(f);
  return { id: f.id, x: Math.round((f.w - w) * at), y: Math.round((f.h - h) * at), w };
}

/** Where a saved crop sits, back on the 0..1 scale `cardCrop` takes. */
export function cropAt(f: Pick<ProofFrame, "w" | "h">, c: CardCrop): number {
  const { w, h } = cardBox(f);
  return f.w > w ? c.x / (f.w - w) : f.h > h ? c.y / (f.h - h) : 0.5;
}

export type FeedItem = { at: string; token: string; gallery: string; email: string; who: string; what: string };

/**
 * Every gallery's client activity in one list for Today: opened, picked, sent, downloaded, newest
 * first. A run of picks by one address in one gallery reads as one line ("picked 4"). Test addresses (QA) are left out.
 */
export function feed(rows: Pick<Proof, "token" | "name" | "viewers" | "finals">[], n = 12): FeedItem[] {
  const out: FeedItem[] = [];
  for (const p of rows) {
    for (const [email, v] of Object.entries(p.viewers ?? {})) {
      if (isTestEmail(email)) continue;
      const who = v.name ?? email;
      let run: FeedItem | null = null,
        picks = 0;
      for (const e of v.events) {
        if (e.kind === "pick") {
          picks++;
          if (run) Object.assign(run, { at: e.at, what: `picked ${picks}` });
          else out.push((run = { at: e.at, token: p.token, gallery: p.name, email, who, what: "picked 1" }));
          continue;
        }
        if (e.kind === "unpick" || e.kind === "review" || e.kind === "pay") continue;
        run = null;
        picks = 0;
        const what =
          e.kind === "open"
            ? "opened"
            : e.kind === "send"
              ? "sent selects"
              : e.id === "all"
                ? "downloaded all"
                : `saved ${p.finals?.find((f) => f.id === e.id)?.file ?? "a photo"}`;
        out.push({ at: e.at, token: p.token, gallery: p.name, email, who, what });
      }
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, n);
}

export type FeedGroup = { email: string; who: string; at: string; summary: string };

/** The feed as one line per client, newest client first: "opened 12, picked 4, downloaded 3", with the latest time. Counts add across galleries. */
export function groupFeed(items: FeedItem[]): FeedGroup[] {
  const by = new Map<string, FeedGroup & { n: [number, number, number, number] }>();
  for (const i of items) {
    const g = by.get(i.email) ?? { email: i.email, who: i.who, at: i.at, summary: "", n: [0, 0, 0, 0] };
    if (i.at > g.at) g.at = i.at;
    if (i.what === "opened") g.n[0]++;
    else if (i.what.startsWith("picked ")) g.n[1] += Number(i.what.slice(7)) || 1;
    else if (i.what === "sent selects") g.n[3]++;
    else g.n[2]++; // "saved <file>" and "downloaded all"
    by.set(i.email, g);
  }
  return [...by.values()]
    .map(({ n, ...g }) => ({
      ...g,
      summary: [n[0] && `opened ${n[0]}`, n[1] && `picked ${n[1]}`, n[2] && `downloaded ${n[2]}`, n[3] && "sent selects"].filter(Boolean).join(", "),
    }))
    .sort((a, b) => b.at.localeCompare(a.at));
}

/**
 * The picks contact sheet (`/admin/proofs/picks`): the selected frames in shot order, each with the number the client
 * saw (the gallery's order, as the receipt numbers them) and its Lightroom file name. Selects whose frame is gone are left out.
 */
export function picksSheet(p: Pick<Proof, "frames" | "order" | "selects">) {
  const seen = new Map(clientOrder(p.frames, p.order).map((f, i) => [f.id, i + 1]));
  const picked = new Set(p.selects);
  const rows = shotOrder(p.frames)
    .filter((f) => picked.has(f.id))
    .map((f) => ({ id: f.id, n: seen.get(f.id)!, file: f.file, w: f.w, h: f.h }));
  return { rows, total: p.frames.length };
}
