/* ── the desk's search, with filters (lib/flags/leadkeys.ts) ──────
 * `stage:quoted source:ig is:late` as typed words, mixed with free text. A word is a filter only when both its name and
 * its value are known; anything else is searched as written. Every free word has to be somewhere in the row.
 * ─────────────────────────────────────────────────────────────── */
import { listStage, STAGES, type LeadSummary } from "@/lib/leads/leads";

export type Filters = { stage?: string; source?: "ig" | "site"; is?: "late" };
/** What a row answers a filter with. A row without facts (a page, an action) is out once any filter is on. */
export type Facts = { stage?: string; source?: "ig" | "site"; late?: boolean };

/** The names people type for where a lead came from. */
const SOURCES: [string, "ig" | "site"][] = [
  ["ig", "ig"],
  ["instagram", "ig"],
  ["site", "site"],
  ["website", "site"],
];

/** The chips under the search field. */
export const CHIPS = ["stage:quoted", "stage:inquiry", "source:ig", "source:site", "is:late"] as const;

/** One word as a filter, or null. Half a value is enough, so the list does not empty while it is typed. */
function filterOf(word: string): Filters | null {
  const [, key, value] = /^(stage|source|is):(.+)$/i.exec(word)?.map((s) => s.toLowerCase()) ?? [];
  if (!key) return null;
  if (key === "stage") return STAGES.some((s) => s.toLowerCase().startsWith(value)) ? { stage: value } : null;
  if (key === "is") return "late".startsWith(value) ? { is: "late" } : null;
  const source = SOURCES.find(([name]) => name.startsWith(value))?.[1];
  return source ? { source } : null;
}

const wordsOf = (query: string) => query.trim().split(/\s+/).filter(Boolean);

/** The filters in a query (the last of a kind wins) and the words left over, in lower case. */
export function parseFind(query: string): { filters: Filters; words: string[] } {
  const filters: Filters = {};
  const words: string[] = [];
  for (const w of wordsOf(query)) {
    const f = filterOf(w);
    if (f) Object.assign(filters, f);
    // "stage:" with nothing after it yet is a filter being typed, not a word to find.
    else if (!/^(stage|source|is):$/i.test(w)) words.push(w.toLowerCase());
  }
  return { filters, words };
}

/** A chip is on while the query holds its filter, however it was typed. */
export const chipOn = (query: string, chip: string) => {
  const on = parseFind(query).filters;
  return Object.entries(filterOf(chip)!).every(([k, v]) => on[k as keyof Filters] === v);
};

/** The query with a chip's filter put in, in place of another of its kind, or taken out. */
export function toggleChip(query: string, chip: string): string {
  const kind = Object.keys(filterOf(chip)!)[0];
  const rest = wordsOf(query).filter((w) => !(kind in (filterOf(w) ?? {})));
  const next = chipOn(query, chip) ? rest : [...rest, chip];
  return next.length ? `${next.join(" ")} ` : "";
}

/** Whether a row answers the query: `text` is everything it can be found by. */
export function answers({ filters, words }: ReturnType<typeof parseFind>, text: string, facts?: Facts): boolean {
  if (Object.keys(filters).length) {
    if (!facts) return false;
    if (filters.stage && !facts.stage?.toLowerCase().startsWith(filters.stage)) return false;
    if (filters.source && facts.source !== filters.source) return false;
    if (filters.is && !facts.late) return false;
  }
  const t = text.toLowerCase();
  return words.every((w) => t.includes(w));
}

/** A lead's own facts, but for `late`: the source as the Leads list's Website and Instagram switch has it. */
export const factsOf = (l: LeadSummary): Facts => ({ stage: listStage(l), source: l.dm ? "ig" : "site" });
