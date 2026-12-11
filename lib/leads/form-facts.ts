/**
 * What their form says that the lead's own fields miss: the shoot a service page's Inquire names
 * (it posts type "session" with the shoot in `detail`), an event date and a phone number written in
 * the message. Read at display time and shown as theirs: nothing is written over what Julian typed.
 */
import type { Enquiry } from "@/lib/leads/enquiry";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NAMED = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/i;
const NUMERIC = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/;
// US numbers, with or without +1, brackets, dots, dashes or spaces.
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/;

const ymd = (y: number, m: number, d: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : undefined;

/** The first date written as "Sep 25, 2027", "September 25th 2027" or "9/25/2027", as YYYY-MM-DD. */
export function writtenDate(text: string): string | undefined {
  const n = NAMED.exec(text);
  if (n) return ymd(+n[3], MONTHS.indexOf(n[1].toLowerCase()) + 1, +n[2]);
  const d = NUMERIC.exec(text);
  return d ? ymd(+d[3], +d[1], +d[2]) : undefined;
}

export function formFacts(m: Pick<Enquiry, "type" | "detail" | "message"> | null | undefined) {
  if (!m) return {};
  const text = `${m.detail ?? ""}\n${m.message ?? ""}`;
  const shoot = m.type === "session" ? m.detail?.split(",")[0].trim() || undefined : undefined;
  return { shoot, date: writtenDate(text), phone: PHONE.exec(text)?.[0].trim() };
}

/** "Sat, Sep 25, 2027" for a YYYY-MM-DD the form gave: a calendar day, so no time zone moves it. */
export const formDateLabel = (ymdDate: string) =>
  new Date(`${ymdDate}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
