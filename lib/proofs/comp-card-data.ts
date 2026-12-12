/* ── comp card data, per delivery ─────────────────────────────────
 * Server only: a client's sizes and contact reach the page as props after
 * the gate, never in the public JS bundle. Import it from server files only.
 * ─────────────────────────────────────────────────────────────── */

import { LAYOUT_KEYS, slotsOf, type CompData, type LayoutKey } from "@/lib/proofs/comp-card";
import type { Proof } from "@/lib/proofs/proof-model";

/* Yves's card, set here before the desk had a form (his picks and metric sizes). Every other digitals gallery
   takes its card from the desk (`fromDesk`). Keyed by the delivery's id: its link, or its storage token. */
const COMP_CARDS: Record<string, CompData> = {
  // Yves Kole, studio digitals 2026-12-04, comp card design paid (Julian, 2026-12-12).
  "12072026-8csxa2db": {
    name: "YVES KOLE",
    role: "Model",
    stats: [
      ["Height", "5′9″"],
      ["Chest", "38″"],
      ["Waist", "30″"],
      ["Inseam", "31″"],
      ["Neck", "15″"],
      ["Suit", "39R"],
      ["Sleeve", "33″"],
      ["Shoe", "8 US"],
      ["Hair", "Black"],
      ["Eyes", "Brown"],
    ],
    cm: { Height: "175 cm", Chest: "97 cm", Waist: "76 cm", Inseam: "79 cm" },
    email: "yvesrolandnangokole@yahoo.fr",
    ig: "@kyron_1959",
    credit: "Photos by Julian Gigola",
    date: "Dec 2026",
    picks: {
      A: ["PLC00052", "PLC00133", "PLC00064", "PLC00055"],
      B: ["PLC00050", "PLC00052", "PLC00133", "PLC00064", "PLC00055"],
      C: ["PLC00140", "PLC00050", "PLC00052", "PLC00064", "PLC00055", "PLC00133"],
      D: ["PLC00050", "PLC00133", "PLC00140", "PLC00064", "PLC00055"],
      E: ["PLC00050", "PLC00133", "PLC00140", "PLC00064", "PLC00055"],
      F: ["PLC00052", "PLC00050", "PLC00133", "PLC00064", "PLC00055"],
    },
    ready: ["A", "B", "C", "D", "E", "F"],
  },
};

const stem = (file: string) => file.replace(/\.[a-z0-9]+$/i, "");

/** The delivery's comp card, picks turned into final ids, or null. A pick no longer delivered falls to the next unused final. */
/** A digitals gallery's card from what Julian typed on the desk: picks fall to the finals in order, every layout ready. */
function fromDesk(p: Pick<Proof, "kind" | "comp" | "email" | "createdAt" | "deliveredAt">): CompData | undefined {
  const c = p.comp;
  if (p.kind !== "digitals" || !c?.name) return undefined;
  const at = new Date(p.deliveredAt ?? p.createdAt);
  return {
    name: c.name.toUpperCase(),
    role: c.role ?? "Model",
    stats: c.stats,
    email: p.email ?? "",
    ig: c.ig ?? "",
    credit: "Photos by Julian Gigola",
    date: Number.isNaN(at.getTime())
      ? ""
      : at.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "America/Los_Angeles" }),
    picks: Object.fromEntries(LAYOUT_KEYS.map((k) => [k, []])) as unknown as Record<LayoutKey, string[]>,
    ready: [...LAYOUT_KEYS],
  };
}

export function compOf(p: Pick<Proof, "token" | "link" | "finals" | "kind" | "comp" | "email" | "createdAt" | "deliveredAt">) {
  const d = COMP_CARDS[p.link ?? ""] ?? COMP_CARDS[p.token] ?? fromDesk(p);
  const finals = p.finals ?? [];
  if (!d || !finals.length) return null;
  const picks = Object.fromEntries(
    LAYOUT_KEYS.map((k) => {
      const want = d.picks[k].map((s) => finals.find((f) => stem(f.file) === s)?.id);
      const spare = finals.map((f) => f.id).filter((id) => !want.includes(id));
      return [k, slotsOf(k).map((_, i) => want[i] ?? spare.shift() ?? finals[0].id)];
    }),
  ) as Record<LayoutKey, string[]>;
  return { ...d, picks };
}
export type Comp = NonNullable<ReturnType<typeof compOf>>;
