/* ── the proof mails ──────────────────────────────────────────────
 * Light by default, dark where the mail app supports
 * it (prefers-color-scheme; Gmail ignores it and stays light). Same table layout and Plex Mono as the booking mail
 * (`lib/booking/confirm.ts`), from book@ through CLIENT_EMAIL (`lib/email/client-mail.ts`).
 * Never sent from Lightroom: only when he hits Send in /admin Leads.
 * ─────────────────────────────────────────────────────────────── */

import { TZ } from "@/lib/time-zone";
import { CONTRACT_INK, CONTRACT_SIZE, CONTRACT_W } from "@/lib/email/contract-headline";
import { CLIENT_FROM, clientReplyTo } from "@/lib/email/client-mail";
import { SIG_DARK, SIG_HTML, SIG_TEXT } from "@/lib/email/email-signature";
import { clientOrder, extraFrames, isTestEmail, publicId, type Proof, type ViewerEvent } from "@/lib/proofs/proof-model";
import { byCodeUnit } from "@/lib/utils";

const FROM = CLIENT_FROM;
const REPLY_TO = clientReplyTo();
const SITE = "https://juliangigola.com";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const longDay = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "long", day: "numeric" }).format(new Date(iso));
const day = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
export const proofUrl = (token: string) => `${SITE}/proof/${token}`;

const C = { bg: "#ebedef", fg: "#141211", mu: "#515354", ac: "#007a7b", rule: "border-top:1px solid rgba(0,0,0,0.12)" };
const label = `font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:${C.ac}`;

type Inline = { content: Uint8Array; filename: string; type: string; disposition: "inline"; contentId: string };
/** A file the client keeps, like the signed contract. */
type Attached = { content: Uint8Array; filename: string; type: string; disposition: "attachment" };
const png = (id: string, b64: string): Inline => ({
  content: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)),
  filename: `${id}.png`,
  type: "image/png",
  disposition: "inline",
  contentId: id,
});
const DARK = `@media (prefers-color-scheme: dark){body,.page{background:#0b0a09!important}.fg{color:#f1f0ed!important}.mu{color:#92908d!important}.ac{color:#50b7b7!important}.rule{border-color:rgba(255,255,255,0.11)!important}.cta{background:#f1f0ed!important;color:#0b0a09!important}.ink-l{display:none!important}.ink-d{display:block!important}${SIG_DARK}}`;

// Spacers after the preheader, so inbox previews stop there instead of running into the body text.
const PAD = "&#847;&zwnj;&nbsp;".repeat(80);

/** `close`: the line above the signature, `above` px under the body. */
function page(title: string, preheader: string, body: string, close = "Questions? Reply to this email.", above = 40) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>body{margin:0;padding:0;background:${C.bg}}.mono{font-family:'IBM Plex Mono',ui-monospace,Menlo,Consolas,monospace}.ink-d{display:none}${DARK}</style>
</head><body>
<div style="display:none;max-height:0;overflow:hidden">${esc(preheader)}${PAD}</div>
<table class="page" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px" class="mono">
${body}
<tr><td class="mono mu" style="font-size:12px;line-height:1.65;color:${C.mu};padding-top:${above}px">${close}<br>${SIG_HTML}</td></tr>
</table></td></tr></table></body></html>`;
}

const rows = (r: [string, string][]) =>
  `<tr><td class="rule" style="${C.rule}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="mono" style="font-size:13px;line-height:1.5">${r
    .map(
      ([k, v], i) =>
        `<tr><td class="mu rule" style="color:${C.mu};padding:12px 16px 12px 0;width:38%;vertical-align:top;white-space:nowrap${i ? `;${C.rule}` : ""}">${k}</td><td class="fg rule" style="color:${C.fg};padding:12px 0;overflow-wrap:anywhere;word-break:break-word${i ? `;${C.rule}` : ""}">${esc(v)}</td></tr>`,
    )
    .join("")}</table></td></tr>`;

/** The mail's one button, on the right edge of the text (`align` too: some mail apps drop the style). `above` px under what precedes it. */
const button = (url: string, text: string, above: number) =>
  `<tr><td align="right" style="text-align:right;padding:${above}px 0 30px"><a href="${url}" class="mono cta" style="display:inline-block;padding:14px 20px;background:${C.fg};color:${C.bg};text-decoration:none;font-size:12px;font-weight:500;letter-spacing:0.12em;text-transform:uppercase">${text}</a></td></tr>`;

/** The "Your proofs are ready" mail. `strip` is up to four frames sent inline. */
export function proofMail(p: Proof, strip: { id: string; bytes: Uint8Array }[]) {
  const url = proofUrl(publicId(p));
  const closes = p.closesAt ? day(p.closesAt) : "";
  const n = p.frames.length;
  const lead = `Thanks again for the shoot. All ${n} frames are up. Select the ${p.included === 10 ? "ten" : p.included} you want and I’ll retouch them.`;
  const terms: [string, string][] = [
    ["Frames", String(n)],
    ["Included", `${p.included} retouched`],
    ["Extra frames", `$${p.price} each`],
    ...(closes ? [["Open until", closes] as [string, string]] : []),
  ];
  const imgs = strip.length
    ? `<tr><td style="padding-bottom:30px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${strip
        .map(
          (f) =>
            `<td width="25%" style="padding:0 2px"><img src="cid:f-${f.id}" width="126" alt="" style="display:block;width:100%;height:auto;border:0"></td>`,
        )
        .join("")}</tr></table></td></tr>`
    : "";
  const html = page(
    "Your proofs are ready",
    `${n} frames. Select ${p.included}${closes ? `, open until ${closes}` : ""}.`,
    `<tr><td class="mono ac" style="${label};padding-bottom:10px">Proofs</td></tr>
<tr><td class="mono fg" style="font-size:22px;line-height:1.3;color:${C.fg};padding-bottom:16px">Your proofs are ready.</td></tr>
<tr><td class="mono mu" style="font-size:13px;line-height:1.65;color:${C.mu};padding-bottom:${p.note ? 18 : 30}px">${esc(lead)}</td></tr>
${p.note ? `<tr><td class="mono fg rule" style="font-size:13px;line-height:1.65;color:${C.fg};padding:0 0 30px 14px;border-left:1px solid ${C.ac}">${esc(p.note)}</td></tr>` : ""}
${imgs}
${rows(terms)}
${button(url, "Open proofs", 28)}
<tr><td class="mono mu" style="font-size:13px;line-height:1.9;color:${C.mu}">1. Tap the ring on a frame to select it. Tap the photo to see it large.<br>2. Hit Send selects. Extras are paid at checkout.<br>3. I retouch your selects and email you the finals.</td></tr>`,
  );
  const text = [
    "Your proofs are ready.",
    "",
    lead,
    ...(p.note ? ["", p.note] : []),
    "",
    ...terms.map(([k, v]) => `${k}: ${v}`),
    "",
    `Open proofs: ${url}`,
    "",
    "Questions? Reply to this email.",
    SIG_TEXT,
  ].join("\n");
  const attachments: Inline[] = strip.map((f) => ({
    content: f.bytes,
    filename: `${f.id}.jpg`,
    type: "image/jpeg",
    disposition: "inline",
    contentId: `f-${f.id}`,
  }));
  return { subject: "Your proofs are ready", html, text, attachments };
}

export const deliveryUrl = (id: string) => `${SITE}/delivery/${id}`;

/** The "Your photos are ready" mail at Send finals. No photos inline: the finals are the client's to open. */
/** `added`: the "new photos" mail for finals added after delivery, same gallery and link. */
export function deliveryMail(p: Proof, added = 0) {
  const url = deliveryUrl(publicId(p));
  const n = p.finals?.length ?? 0;
  const closes = p.closesAt ? day(p.closesAt) : "";
  const title = added ? "New photos added" : "Your photos are ready";
  const lead = added
    ? `I added ${added} ${added === 1 ? "photo" : "photos"} to your gallery, full size. It now holds ${n}.`
    : `Thanks again for the shoot. Your ${n} finished ${n === 1 ? "photo is" : "photos are"} ready, full size. Save them one by one or all at once.${
        p.finals?.some((f) => f.model) ? " Each model has its own zip on the gallery, much quicker than Download all." : ""
      }`;
  const terms: [string, string][] = [
    ["Photos", String(n)],
    ["Format", "JPEG, full size"],
    ...(closes ? [["Open until", closes] as [string, string]] : []),
  ];
  const html = page(
    title,
    `Your photos at full resolution.${p.closesAt ? ` Save them by ${longDay(p.closesAt)}.` : ""}`,
    `<tr><td class="mono ac" style="${label};padding-bottom:10px">Finals</td></tr>
<tr><td class="mono fg" style="font-size:22px;line-height:1.3;color:${C.fg};padding-bottom:16px">${title}.</td></tr>
<tr><td class="mono mu" style="font-size:13px;line-height:1.65;color:${C.mu};padding-bottom:${p.note ? 18 : 30}px">${esc(lead)}</td></tr>
${p.note ? `<tr><td class="mono fg rule" style="font-size:13px;line-height:1.65;color:${C.fg};padding:0 0 30px 14px;border-left:1px solid ${C.ac}">${esc(p.note)}</td></tr>` : ""}
${rows(terms)}
${button(url, "See your photos", 28)}
<tr><td class="mono mu" style="font-size:13px;line-height:1.9;color:${C.mu}">Save a copy somewhere safe. The link closes${closes ? ` on ${closes}` : ""}.</td></tr>`,
  );
  const text = [
    `${title}.`,
    "",
    lead,
    ...(p.note ? ["", p.note] : []),
    "",
    ...terms.map(([k, v]) => `${k}: ${v}`),
    "",
    `See your photos: ${url}`,
    "",
    "Questions? Reply to this email.",
    SIG_TEXT,
  ].join("\n");
  return { subject: title, html, text, attachments: [] };
}

const shortDay = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" }).format(new Date(iso));

/** The one reminder: plain, no sales voice. Proofs count the client's own picks so far; finals only say when. */
export function reminderMail(p: Proof, stage: "proofs" | "finals") {
  const finals = stage === "finals";
  const url = (finals ? deliveryUrl : proofUrl)(publicId(p));
  const by = p.closesAt ? longDay(p.closesAt) : "";
  const subject = `Your ${finals ? "photos" : "proofs"} close${p.closesAt ? ` ${shortDay(p.closesAt)}` : " soon"}`;
  const picked = (p.email && p.viewers?.[p.email.trim().toLowerCase()]?.picks.length) || 0;
  const lead = finals
    ? `Your photos at full resolution.${by ? ` Save them by ${by}.` : ""}`
    : `Pick your ${p.included} ${p.included === 1 ? "frame" : "frames"}${by ? ` by ${by}` : ""} and I’ll start editing.${picked ? ` You have ${picked} so far.` : ""}`;
  const cta = finals ? "See your photos" : "Open proofs";
  const html = page(
    subject,
    lead,
    `<tr><td class="mono ac" style="${label};padding-bottom:10px">${finals ? "Finals" : "Proofs"}</td></tr>
<tr><td class="mono fg" style="font-size:22px;line-height:1.3;color:${C.fg};padding-bottom:16px">${esc(subject)}.</td></tr>
<tr><td class="mono mu" style="font-size:13px;line-height:1.65;color:${C.mu};padding-bottom:30px">${esc(lead)}</td></tr>
${button(url, cta, 0)}`,
  );
  const text = [`${subject}.`, "", lead, "", `${cta}: ${url}`, "", "Questions? Reply to this email.", SIG_TEXT].join("\n");
  return { subject, html, text, attachments: [] };
}

// The client's copy names frames by proof number, as the gallery does; Lightroom names stay Julian's.
const numberList = (p: Proof) => {
  const order = clientOrder(p.frames, p.order).map((f) => f.id);
  return p.selects.map((id) => String(order.indexOf(id) + 1).padStart(3, "0")).sort(byCodeUnit);
};

const fileList = (p: Proof) =>
  p.selects.map((id) => {
    const f = p.frames.find((x) => x.id === id);
    return `${f?.file ?? id}${p.notes[id] ? ` · ${p.notes[id]}` : ""}`;
  });

/** The receipt the client gets when they send. */
export function receiptMail(p: Proof) {
  const x = extraFrames(p.selects.length, p.included, p.price);
  const files = numberList(p);
  const paid = p.paid ? `$${(p.paid.amount / 100).toFixed(2)}` : "";
  const summary: [string, string][] = [
    ["Selected", String(p.selects.length)],
    ["Included", String(p.included)],
    ["Extra", String(x.n)],
    ...(paid ? [["Paid", paid] as [string, string]] : []),
  ];
  const lead = `I have your ${p.selects.length} ${p.selects.length === 1 ? "frame" : "frames"}${Object.keys(p.notes).length ? " and your notes" : ""}. I’ll email you when the finals are ready.`;
  const html = page(
    "Selects are in",
    `${p.selects.length} selected.${p.paid ? ` Paid ${paid}.` : ""}`,
    `<tr><td class="mono ac" style="${label};padding-bottom:10px">Sent</td></tr>
<tr><td class="mono fg" style="font-size:22px;line-height:1.3;color:${C.fg};padding-bottom:16px">Selects are in.</td></tr>
<tr><td class="mono mu" style="font-size:13px;line-height:1.65;color:${C.mu};padding-bottom:30px">${esc(lead)}</td></tr>
${rows(summary)}
<tr><td class="mono fg rule" style="${C.rule};font-size:12px;line-height:1.9;color:${C.fg};padding-top:18px">${files.map(esc).join("<br>")}</td></tr>`,
  );
  const text = [
    "Selects are in.",
    "",
    lead,
    "",
    summary.map(([k, v]) => `${k}: ${v}`).join(" · "),
    "",
    ...files,
    "",
    "Questions? Reply to this email.",
    SIG_TEXT,
  ].join("\n");
  return { subject: "Selects are in", html, text, attachments: [] };
}

/** Julian's alert to hello@: plain lines for `alertHello()` in `lib/email/hello-mail.ts`. */
export function alertLines(p: Proof): { subject: string; lines: string[] } {
  const paid = p.paid
    ? `, $${(p.paid.amount / 100).toFixed(0)} paid${p.paid.pending ? " by bank, clearing in about 4 business days" : ""}`
    : "";
  return {
    subject: `Selects in: ${p.name} (${p.selects.length}${paid})`,
    lines: [
      `${p.submittedBy ?? p.email ?? "The client"} sent ${p.selects.length} selects for ${p.name}${paid}.`,
      ...(p.balance ? [`Shoot balance: $${p.balance}.`] : []),
      `${Math.min(p.selects.length, p.included)} included${p.selects.length > p.included ? ` · ${p.selects.length - p.included} extra × $${p.price} = $${(p.selects.length - p.included) * p.price}` : ""}.`,
      ...(p.message ? ["", `Message: ${p.message}`] : []),
      "",
      ...fileList(p),
      "",
      "In Lightroom: Library > Plug-in Extras > Sync with proof.",
    ],
  };
}

/** What a client did, as it happens, for a gallery on "each". Open, send and download only. */
export function actionAlert(p: Proof, who: string, kind: "open" | "download", id?: string): { subject: string; lines: string[] } {
  const name = p.viewers?.[who.toLowerCase()]?.name;
  const by = name ? `${name} (${who})` : who;
  const file = id === "all" ? "all photos as one zip" : (p.finals?.find((f) => f.id === id)?.file ?? id ?? "a photo");
  const what = kind === "open" ? `opened ${p.deliveredAt ? "the delivery" : "the proofs"}` : `downloaded ${file}`;
  return {
    subject: `${kind === "open" ? "Opened" : "Downloaded"}: ${p.name}`,
    lines: [`${by} ${what} of ${p.name}.`, "", (p.deliveredAt ? deliveryUrl : proofUrl)(publicId(p))],
  };
}

const COUNTED = { open: "opened", pick: "picked", send: "sent selects", download: "downloaded" } as const;
type Counted = keyof typeof COUNTED;

/**
 * The daily summary for galleries on "daily": who opened, picked, sent and downloaded between `since` and `until`.
 * Null when nothing happened, so a quiet day sends nothing. Test addresses (QA) never count.
 */
export function digestMail(proofs: Proof[], since: string, until: string): { subject: string; lines: string[] } | null {
  const out: string[] = [];
  let total = 0;
  for (const p of proofs) {
    if (p.notify !== "daily") continue;
    const rows: string[] = [];
    for (const [who, v] of Object.entries(p.viewers ?? {})) {
      if (isTestEmail(who)) continue;
      const n: Partial<Record<Counted, number>> = {};
      for (const e of v.events)
        if (e.at > since && e.at <= until && e.kind in COUNTED) n[e.kind as Counted] = (n[e.kind as Counted] ?? 0) + 1;
      const said = (Object.keys(COUNTED) as Counted[])
        .filter((k) => n[k])
        .map((k) => (k === "send" ? COUNTED[k] : `${COUNTED[k]} ${n[k]}${k === "open" ? (n[k] === 1 ? " time" : " times") : ""}`));
      if (said.length) rows.push(`  ${v.name ? `${v.name} (${who})` : who}: ${said.join(", ")}`);
    }
    if (!rows.length) continue;
    total += rows.length;
    out.push(`${p.name}`, ...rows, `  ${(p.deliveredAt ? deliveryUrl : proofUrl)(publicId(p))}`, "");
  }
  if (!out.length) return null;
  return {
    subject: `Galleries today: ${total} ${total === 1 ? "visitor" : "visitors"}`,
    lines: ["Since yesterday's summary:", "", ...out.slice(0, -1)],
  };
}

/** Whether this open or download is worth a mail: not a test address, and not the same thing again within `gap` minutes. */
export function worthMail(events: ViewerEvent[], kind: "open" | "download", at: string, gap: number): boolean {
  const before = events.filter((e) => e.kind === kind && e.at < at).at(-1);
  return !before || Date.parse(at) - Date.parse(before.at) > gap * 60_000;
}

/** Julian's own subject for a proof or delivery mail: one line, control characters out, 150 at most; empty keeps the default. */
export function subjectOr(given: unknown, fallback: string): string {
  const v =
    typeof given === "string"
      ? given
          .replace(/[\x00-\x1f\x7f]+/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 150)
      : "";
  return v || fallback;
}

/** The inline pictures of type (the contract headline, and the wordmark in older mail) as the site's files, under `base`. */
export const webImages = (html: string, base = "") => html.replace(/cid:(name|contract)-(ink|w)\b/g, `${base}/email-$1-$2.png`);

/** `cc`: the other people on the lead with "copy on gallery mail" ticked (`copiesFor` in lib/leads/lead-store). */
export async function sendClient(
  mailer: CloudflareEnv["CLIENT_EMAIL"] | undefined,
  to: string,
  m: { subject: string; html: string; text: string; attachments: (Inline | Attached)[] },
  cc: string[] = [],
): Promise<boolean> {
  if (!mailer) return false;
  // Plain addresses: Cloudflare refuses an EmailAddress without a name, which fails every client mail.
  const head = { to, from: FROM, replyTo: REPLY_TO, ...(cc.length ? { cc } : {}) };
  const { attachments, ...plain } = m;
  try {
    await mailer.send({ ...head, ...plain, ...(attachments.length ? { attachments } : {}) });
    return true;
  } catch (e) {
    // The error only: the mail's heading names the client.
    console.error("proof mail", String(e));
    // Inline parts refused: send without the frames, the headline linked.
    try {
      await mailer.send({
        ...head,
        subject: m.subject,
        text: m.text,
        html: webImages(m.html.replace(/<tr><td style="padding-bottom:30px"><table[\s\S]*?<\/table><\/td><\/tr>/, ""), SITE),
      });
      return true;
    } catch (e2) {
      console.error("proof mail, plain", String(e2));
      // A copy address refused must not stop the client's own mail.
      if (!cc.length) return false;
      return sendClient(mailer, to, m);
    }
  }
}

/* ── contracts: the link to sign, and the signed copy ── */

type SigIn = { name: string; at: string; hash: string; email: string };
type ContractMailIn = {
  id: string;
  to: { name: string };
  text: string;
  signed?: SigIn;
  second?: { token: string; name: string; role: string; signed?: SigIn };
};
const contractLink = (id: string) => `${SITE}/contract/${id}`;
const first = (name: string) => name.split(/\s+/)[0] ?? "";

/** The shoot as the contract states it, read from its own lines so the mail matches what they sign. A missing line drops its row. */
const shootRows = (text: string): [string, string][] =>
  (
    [
      ["Shoot", "Type of services"],
      ["When and where", "Date, time and location"],
      ["Total", "Total payment"],
    ] as const
  ).flatMap(([k, line]): [string, string][] => {
    const v = text.match(new RegExp(`^${line}:[ \\t]*(\\S.*)$`, "m"))?.[1].trim();
    return v ? [[k, v]] : [];
  });

/**
 * "Your contract": the link to read and sign it, to the client or (`as` "second") to the second signer with their own link.
 * The headline is a picture of the site's Inter Tight: Gmail drops web fonts.
 */
export function contractMail(c: ContractMailIn, as: "client" | "second" = "client") {
  const them = as === "second" ? c.second : undefined;
  const url = contractLink(them ? them.token : c.id);
  const hi = `Hi ${first(them ? them.name : c.to.name)},`;
  const lead = them
    ? `Here is the contract for the shoot with ${c.to.name}. You sign it as ${them.role}. Please take your time reading it, and sign online when you're ready.`
    : "Thank you for booking with me. Here is the contract for your shoot. Please take your time reading it, and sign online when you're ready.";
  const ask = "If you have any questions, or you want something changed, please let me know before you sign. You can reply to this email.";
  const shoot = shootRows(c.text);
  const said = (t: string, below: number) =>
    `<tr><td class="mono fg" style="font-size:13px;line-height:1.65;color:${C.fg};padding-bottom:${below}px">${esc(t)}</td></tr>`;
  const headline = (mode: "l" | "d", cid: string, color: string) =>
    `<img class="ink-${mode}" src="cid:${cid}" width="${CONTRACT_SIZE.w}" height="${CONTRACT_SIZE.h}" alt="Your contract" style="${mode === "l" ? "display:block;" : ""}border:0;color:${color};font:900 32px Helvetica,Arial,sans-serif">`;
  const html = page(
    "Your contract",
    "Read and sign the contract online.",
    `<tr><td style="padding-bottom:22px">${headline("l", "contract-ink", C.fg)}${headline("d", "contract-w", "#f1f0ed")}</td></tr>
${said(hi, 12)}
${said(lead, 28)}
${shoot.length ? rows(shoot) : ""}
${button(url, "Read and sign", shoot.length ? 28 : 0)}
${said(ask, 0)}`,
    `<span class="fg" style="font-size:13px;color:${C.fg}">Thanks again,</span>`,
    14,
  );
  const text = [
    hi,
    "",
    lead,
    ...(shoot.length ? ["", ...shoot.map(([k, v]) => `${k}: ${v}`)] : []),
    "",
    `Read and sign: ${url}`,
    "",
    ask,
    "",
    "Thanks again,",
    SIG_TEXT,
  ].join("\n");
  return { subject: "Your contract", html, text, attachments: [png("contract-ink", CONTRACT_INK), png("contract-w", CONTRACT_W)] };
}

/** To whoever signed a contract Julian then voided: it is cancelled, nothing to do, a new one is coming. */
export function voidedMail(c: ContractMailIn, as: "client" | "second") {
  const name = as === "second" && c.second ? c.second.name : c.to.name;
  const hi = `Hi ${first(name)},`;
  const lead =
    as === "second"
      ? `I cancelled the contract for the shoot with ${c.to.name} that you signed. You don't need to do anything. I'll send you a new one to sign.`
      : "I cancelled the contract you signed. You don't need to do anything. I'll send you a new one to sign.";
  const said = (t: string, below: number) =>
    `<tr><td class="mono fg" style="font-size:13px;line-height:1.65;color:${C.fg};padding-bottom:${below}px">${esc(t)}</td></tr>`;
  const html = page("Contract cancelled", "I'll send a new one to sign.", `${said(hi, 12)}\n${said(lead, 0)}`);
  const text = [hi, "", lead, "", SIG_TEXT].join("\n");
  return { subject: "Contract cancelled", html, text, attachments: [] as Attached[] };
}

/**
 * A signer's copy: the whole text and the signature record, with the signed copy (and the drawn signatures) attached. `as` is whose
 * copy it is, for their own link. With a second signer it lists each one; until everyone has signed it says who it waits on.
 */
export function signedMail(c: ContractMailIn, copy?: { html: string; filename: string }, as: "client" | "second" = "client") {
  const when = (at: string) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, dateStyle: "long", timeStyle: "short" }).format(new Date(at));
  const all = [{ role: "Client", name: c.to.name, s: c.signed }, ...(c.second ? [{ role: c.second.role, name: c.second.name, s: c.second.signed }] : [])];
  const mine = (as === "second" ? c.second?.signed : c.signed)!;
  const waits = all.filter((x) => !x.s);
  const record: [string, string][] = c.second
    ? [...all.map((x): [string, string] => [x.role, x.s ? `${x.s.name}, ${when(x.s.at)}` : `${x.name}, not signed yet`]), ["SHA-256", mine.hash]]
    : [
        ["Signed by", mine.name],
        ["Signed at", when(mine.at)],
        ["SHA-256", mine.hash],
      ];
  const link = contractLink(as === "second" && c.second ? c.second.token : c.id);
  const lead = waits.length
    ? `Thanks for signing. I'll email you the final copy once ${waits.map((x) => x.name).join(" and ")} signs. The same link opens it any time.`
    : copy
      ? all.length > 1
        ? "Everyone has signed. Your signed copy is attached and below. The same link opens it any time."
        : "Thanks for signing. Your signed copy is attached and below. The same link opens it any time."
      : "Thanks for signing. Your copy is below. The same link opens it any time.";
  const html = page(
    "Contract signed",
    "Thanks for signing. Your copy is inside.",
    `<tr><td class="mono ac" style="${label};padding-bottom:10px">Signed</td></tr>
<tr><td class="mono fg" style="font-size:22px;line-height:1.3;color:${C.fg};padding-bottom:16px">Contract signed.</td></tr>
<tr><td class="mono mu" style="font-size:13px;line-height:1.65;color:${C.mu};padding-bottom:30px">${esc(lead)} <a href="${link}" style="color:inherit;word-break:break-all">${link}</a></td></tr>
${rows(record)}
<tr><td class="mono fg rule" style="${C.rule};font-size:12px;line-height:1.7;color:${C.fg};padding-top:18px;white-space:pre-wrap">${esc(c.text)}</td></tr>`,
  );
  const text = [
    "Contract signed.",
    "",
    lead,
    link,
    "",
    ...record.map(([k, v]) => `${k}: ${v}`),
    "",
    c.text,
    "",
    SIG_TEXT,
  ].join("\n");
  const file: Attached[] = copy
    ? [{ content: new TextEncoder().encode(copy.html), filename: copy.filename, type: "text/html", disposition: "attachment" }]
    : [];
  return { subject: "Contract signed", html, text, attachments: file };
}
