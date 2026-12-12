/* ── comp card data, per delivery ─────────────────────────────────
 * Server only: a client's sizes and contact reach the page as props after
 * the gate, never in the public JS bundle. Import it from server files only.
 * ─────────────────────────────────────────────────────────────── */

import { LAYOUT_KEYS, slotsOf, type CompData, type LayoutKey } from "@/lib/proofs/comp-card";
import type { Proof } from "@/lib/proofs/proof-model";

/* shortcut: keyed by the delivery's id (its link, or its storage token), not on the desk.
   Move it to the gallery record with a desk form once a second client buys a comp card. */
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
export function compOf(p: Pick<Proof, "token" | "link" | "finals">) {
  const d = COMP_CARDS[p.link ?? ""] ?? COMP_CARDS[p.token];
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
