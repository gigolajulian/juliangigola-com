"use client";

import type { Shell } from "@/components/enquiry/flow";
import { clockLabel } from "@/lib/booking/clock";
import type { Answers } from "@/lib/booking/call-questions";

/* Shared by the time picker and its cards (time-picker.tsx). */

export const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
/** How far ahead times are asked for. */
export const AHEAD = 120;

/** `includes`: what the session gets, two of them repeated on the deposit step. */
export type StepsSkin = {
  shell: Shell;
  name: string;
  from: number | null;
  includes?: string[];
  /** How long the pictures take ("1 week"). */
  turnaround?: string;
  /** What was answered before the calendar (`components/booking/call-questions.tsx`): sent with the call. */
  answers?: Answers;
};
/** The time picked: its day, minutes after midnight, and the start as sent. */
export type PickedTime = { date: string; min: number; start: string };

export const fromIso = (s: string) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export const minutesOf = (start: string) => +start.slice(11, 13) * 60 + +start.slice(14, 16);
/** Where the session happens, per event: the choices, and what to ask after one. An event
    with a single choice asks nothing; one not listed gets a plain text box. */
export const WHERE: Record<string, [label: string, ask?: string][]> = {
  graduation: [["On campus", "Which campus?"], ["In studio"]],
  portraits: [["Studio"], ["Outdoor", "Where?"], ["Your location", "Where?"]],
  headshots: [["Studio"], ["On location", "Address"]],
  digitals: [["Studio"]],
  "model-test": [["Studio"]],
};
/** Under the place asked for outside the studio, before the deposit (Julian, 2026-12-27). */
export const TRAVEL_NOTE =
  "The first 10 miles from downtown San Jose are included. Farther out, I confirm a travel fee with you before the shoot.";
/** The studio is a room in my home: said before the deposit, and nowhere else (Julian, 2026-12-27). */
export const STUDIO_NOTE = "The studio is at my home in San Jose. I send the address when I confirm with you after you book.";
export const LIGHTS_NOTE = "I bring my lights to you.";
export const PHONE_BAD = "Check your phone number. Add the country code if it is not a US number.";

/** The zone's short name ("PDT", or PST by the date); no city (Julian,
    2026-10-16). */
export const zoneAbbr = (start: string, tz: string) => {
  return (
    new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" })
      .formatToParts(new Date(start))
      .find((p) => p.type === "timeZoneName")?.value ?? tz.replace(/_/g, " ")
  );
};
/** The time `start` reads on a clock in `zone` ("1:00 PM"), or null when that clock reads the same as `start`'s own. */
export const clockIn = (start: string, zone: string) => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", hourCycle: "h23" }).formatToParts(
    new Date(start),
  );
  const n = (t: string) => +(parts.find((p) => p.type === t)?.value ?? 0);
  const m = (n("hour") % 24) * 60 + n("minute");
  return m === minutesOf(start) ? null : clockLabel(m);
};
/** A phone number as +E.164: a US number without its country code gets +1. */
export const e164 = (raw: string) => {
  const digits = raw.replace(/\D/g, "");
  if (raw.trim().startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : "";
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits[0] === "1") return `+${digits}`;
  return "";
};
/** `clockLabel` split in two: ["1:05", "PM"]. */
export const clock = (m: number) => clockLabel(m).split(" ") as [string, string];

export type Step = "pick" | "form" | "sending" | "check" | "pay" | "done";
/** Which of the three steps (pick, details, pay) each step is, in order; the progress marks handle "done" where they differ. */
export const STEP_AT: Record<Step, number> = { pick: 0, form: 1, sending: 1, check: 1, pay: 2, done: 3 };
