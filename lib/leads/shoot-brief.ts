/* ── the shoot brief ──────────────────────────────────────────────
 * What a visitor taps on the contact form's planner (components/contact/plan-form.tsx), and what the server makes of it:
 * lines in the stored message, so the inbox, the lead and the email all carry them, and the lead's Shoot plan
 * (lib/leads/brief-plan.ts, server only: this file ships to the browser).
 * Every answer is one of the lists below or it is dropped: nothing typed reaches the plan but the Cosmos link.
 * ─────────────────────────────────────────────────────────────── */
export const UNSURE = "Not sure yet";
export const STUDIO = "San Jose studio";
export const PRESSKIT = "Artist press kit";
/** A call, not a shoot: it asks nothing more, they pick a time. */
export const TALK = "Consultation";
export const ASKS = {
  session: { label: "Session", options: ["Portraits", "Headshots", "Graduation", "Studio digitals", PRESSKIT, "Weddings", TALK] },
  place: { label: "Location", options: [STUDIO, "Outdoors", "In the city", UNSURE] },
  wear: { label: "Wardrobe", options: ["Clean and simple", "All black", "Texture and fur", "Costume", UNSURE] },
  looks: { label: "Looks", options: ["One", "Two", "Three or more", UNSURE] },
  when: { label: "Date", options: ["In the next month", "In two or three months", "Later on", "Flexible"] },
} as const;
/** A few share links, whole: the field stops where the server does. */
export const LINK_MAX = 1000;
export type Ask = keyof typeof ASKS;
export const WEDDING_PLACES = ["City hall", "Outdoors", "A venue", UNSURE] as const;
export type Answers = Partial<Record<Ask, string>>;
export type ShootBrief = Answers & { link?: string };

/** The questions a session asks, in order: a call has none, a wedding has no wardrobe or looks, digitals are always in my studio. */
export const asksFor = (session?: string): Ask[] =>
  session === TALK
    ? ["session"]
    : session === "Weddings"
      ? ["session", "place", "when"]
      : session === "Studio digitals"
        ? ["session", "when"]
        : (Object.keys(ASKS) as Ask[]);

export const optionsFor = (k: Ask, session?: string): readonly string[] =>
  k === "place" && session === "Weddings" ? WEDDING_PLACES : ASKS[k].options;

/** An answer as the brief says it: "Studio, San Jose", "Two looks". */
export const said = (k: Ask, v = ""): string =>
  v === STUDIO ? "Studio, San Jose" : k === "looks" && v && v !== UNSURE ? `${v} look${v === "One" ? "" : "s"}` : v;

/** The posted brief, checked: only questions this session asks, only answers they offer. Undefined when nothing is left. */
export function takeBrief(raw: string): ShootBrief | undefined {
  let x: unknown;
  try {
    x = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!x || typeof x !== "object") return undefined;
  const o = x as Record<string, unknown>;
  const session = ASKS.session.options.find((s) => s === o.session);
  const out: ShootBrief = {};
  for (const k of asksFor(session)) {
    const v = optionsFor(k, session).find((a) => a === o[k]);
    if (v) out[k] = v;
  }
  const link = typeof o.link === "string" ? o.link.replace(/\s+/g, " ").trim().slice(0, LINK_MAX) : "";
  if (link) out.link = link;
  return Object.keys(out).length ? out : undefined;
}

/** The brief as lines, for the message. */
export const briefLines = (b: ShootBrief): string =>
  [
    ...asksFor(b.session).flatMap((k) => (b[k] ? [`${ASKS[k].label}: ${said(k, b[k])}`] : [])),
    ...(b.link ? [`Links: ${b.link}`] : []),
  ].join("\n");
