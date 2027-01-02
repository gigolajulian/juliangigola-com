/* ── contracts, signed online ─────────────────────────────────────
 * A contract is a text
 * body, the client's name, email and address, Send or Copy URL, and the
 * client signs at /contract/<id>. Templates are plain text with fields
 * (`fields.ts`) filled from the lead and a rate; he
 * edits the result, then sends it.
 *
 * One `contract:<id>` record per contract in INBOX, sealed with LEADS_KEY
 * like proofs and leads, and `leadcontract:<lead id>` pointing at the
 * lead's latest one. The id is 16 base62 characters (`newToken`, about 95
 * bits): the only secret on the public page.
 *
 * Signing keeps who and when: the typed name, the email, IP, user agent,
 * and a SHA-256 of the exact text. The page posts back the hash it showed,
 * so a text he changed while the page was open is never signed blind.
 * Once anyone signs, the text is locked and a second signature on the same slot is refused.
 *
 * A second signer (a model who is not the paying client) is optional: `second` holds their name, email, role and their own
 * link's token. Each signer has their own link, in either order. The second signer's signature lives in its own sealed
 * record, `contractsigner:<token>`, that only their link writes: KV has no compare-and-swap, so two people signing at the same
 * moment must never write the same key. `readContract` merges it in; `writeContract` never writes it back.
 * ─────────────────────────────────────────────────────────────── */

import { TZ } from "@/lib/time-zone";
import { askPaidTotal, depositOfLead, paidUpFront, type InvoiceFrom } from "@/lib/leads/invoice";
import { takesDeposit } from "@/lib/leads/deposit-terms";
import type { Lead } from "@/lib/leads/leads";
import { sessionIso } from "@/lib/leads/shoot-day";
import { everyKey, type InboxKV as KV } from "@/lib/kv";
import type { Seal } from "@/lib/seal";
import { isEmail, logged } from "@/lib/utils";
import { newToken, sha256Hex } from "@/lib/token";
import { asRecord } from "@/lib/json";
import { fillText, fromRate, type Filled } from "./fields";
import type { DeskRate } from "@/lib/leads/rates";

export type ContractTemplate = { id: string; name: string; body: string };

/** A starting point only: Julian pastes his own terms (from Format) over it in Templates. */
export const CONTRACT_TEMPLATES: ContractTemplate[] = [
  {
    id: "shoot",
    name: "Photography Services Agreement",
    body: "Photography Services Agreement\n\nThis Agreement is made on {today} between:\nPhotographer: Julian Gigola\nClient: {client}\n\n1. Scope of Work\nThe Photographer agrees to provide the following photography services:\nType of services: {rate}\nDate, time and location: {date}, {location}\nSession length: {length}\nDeliverables: {photos}\nThe Photographer selects, edits and grades the final images in his own style. Unedited and RAW files are not delivered. Time beyond the agreed session length is added only if both parties agree in writing, at a rate set before it starts.\n\n2. Compensation\nTotal payment: {fee}\nDeposit: {deposit}, paid to hold the date and credited toward the total. The date is held only once the deposit is paid.\nFinal payment due: {due}\nAdditional costs: none, unless agreed in writing beforehand.\nFinal images are delivered only after payment in full. A payment more than 14 days late may delay delivery or cancel the services, and any amounts already paid stay with the Photographer as payment for work done.\nThe Client agrees not to dispute or charge back payments for services that were provided under this Agreement.\n\n3. Delivery\nDelivery date: {delivery}\nMethod of delivery: online gallery\nThe Client should download the files once delivered. The Photographer keeps a backup for 90 days after delivery and is not responsible for files after that.\n\n4. Copyright and Image Usage\nThe Photographer owns the copyright in all images taken. Once paid in full, the Client receives a limited, non-exclusive, non-transferable license for the following use:\nUsage granted: {usage}\nAny other use, including commercial use, advertising, resale, sublicensing, contest entries or training artificial intelligence, needs the Photographer's written permission.\nRestrictions on use: The Client may not edit, alter, or apply filters to any images without the Photographer's prior written consent. Cropping to fit a platform is allowed.\nAttribution: When posting on social media or public platforms, the Client must credit the Photographer as @juliangigola.\n\n5. Client Responsibilities\nThe Client is responsible for access to the location, any permits, and venue or location fees, unless agreed otherwise in writing.\nThe session starts at the agreed time. Late arrival does not extend it. If the Client is more than 30 minutes late without notice, the session counts as a no-show.\nThe Client confirms that everyone they bring to the session agrees to be photographed. Anyone under 18 attends only with a parent or guardian present.\n\n6. Cancellation and Rescheduling\nCancellation or rescheduling is made from the link in the booking confirmation, or in writing by email.\nCanceled by the Client 48 hours or more before the session: 90% of the deposit is refunded and 10% is kept as a booking fee.\nCanceled by the Client under 48 hours but 24 hours or more before the session: 70% of the deposit is refunded and 30% is kept.\nCanceled by the Client under 24 hours before, or a no-show: the deposit is kept.\nRescheduling: with at least 24 hours' notice, the session moves up to two times to another open date and the deposit carries over. A later change is a cancellation.\nCanceled by the Photographer: the Client chooses a new date or a full refund of everything paid. This refund is the Photographer's only obligation.\nOutdoor sessions may move to a new date for unsafe weather, at no cost to either party.\n\n7. Model Release\nThe Client grants the Photographer the right to use images from the session for promotional purposes, including the Photographer's portfolio, website, social media and marketing materials. The Client may opt out by writing to the Photographer before the session. The Photographer will not license the Client's likeness to a third party for advertising without the Client's written consent.\n\n8. Safety and Conduct\nThe Photographer may end the session early if conditions become unsafe or if anyone present behaves in a threatening or harassing way. In that case, payments already made are kept.\n\n9. Liability and Force Majeure\nThe Photographer will take all reasonable precautions to ensure the safety and quality of the session. The Photographer is not liable for:\n- Loss or damage due to circumstances beyond his control, such as natural disasters, illness, equipment failure or file corruption.\n- Injury or damage to persons or property during the session, except where caused by his gross negligence.\n- Indirect, incidental or consequential damages of any kind.\nThe Photographer's total liability under this Agreement is limited to the amounts the Client has paid.\nIn the event of force majeure, both parties will work to reschedule the session or agree on an alternative. If that is not possible, the Client receives a refund of amounts paid for work not yet done.\n\n10. Governing Law and Disputes\nThis Agreement is governed by the laws of the State of California. Any dispute will be heard in the courts of Santa Clara County, California, including small claims court.\n\n11. Entire Agreement\nThis Agreement is the entire understanding between the Photographer and the Client and replaces any prior agreements. Changes must be agreed in writing by both parties; email counts as writing. If any part of this Agreement is found unenforceable, the rest still applies. Notices go to the email addresses each party uses for this booking.\n\n12. Signatures\nThe Photographer agrees to these terms by sending this Agreement. The Client agrees by signing online below. Both parties agree that this electronic signature is as binding as a handwritten one. The name, signature, email and time of signing are recorded with this exact text.",
  },
];

export { UNSET } from "./fields";

/** `mark`: the drawn signature as SVG path data in a 600 x 200 box. `typed`: they chose to sign with the typed name (keyboard only). */
export type Signature = { name: string; email: string; ip: string; ua: string; at: string; hash: string; mark?: string; typed?: true };

/** Path data from the pad: M, L and Q with plain numbers, nothing that could run or link. */
export const isMark = (v: string): boolean =>
  v.length >= 8 && v.length <= 40000 && /^M[\d\s.,MLQ-]+$/.test(v) && (v.match(/\d+(\.\d+)?/g)?.length ?? 0) >= 4;
/**
 * The signing page's headline: the shoot as the contract names it ("Portraits, Sunday, January 3."), read from its own
 * "Type of services" and "Date, time and location" lines. Null when it names no shoot.
 */
export function shootTitle(text: string): string | null {
  const line = (k: string) => text.match(new RegExp(`^${k}:[ \\t]*(\\S.*)$`, "m"))?.[1].trim();
  const type = line("Type of services")?.replace(/[.\s]+$/, "");
  if (!type || /\bto be set\b/i.test(type)) return null;
  const day = line("Date, time and location")?.match(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), ([A-Z][a-z]+ \d{1,2})\b/);
  return day ? `${type}, ${day[1]}, ${day[2]}.` : `${type}.`;
}

/** First and last name at least: two words with letters in them. */
export const isFullName = (n: string) => n.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length >= 2;
/** The drawn mark as an inline SVG. Only ever given path data that passed `isMark`. */
export const markSvg = (d: string, attrs = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 200" ${attrs}><path d="${d}" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** A second person who signs: their name, email (may be empty), role ("Model") and their link's token. `signed` is merged in on read. */
/** `resign`: when they signed an older text, a desk edit that missed their signature having changed it since. */
export type Second = { token: string; name: string; email: string; role: string; signed?: Signature; resign?: string };

export type Contract = {
  id: string;
  /** The lead's KV id (`lead:<id>`). */
  lead: string;
  /** The template it started from, for the desk. */
  template?: string;
  to: { name: string; email: string; address?: string };
  /** His business details at send time: name, address lines, email. Never the bank or EIN. */
  from?: string[];
  text: string;
  /** What the text was written from (`fields.ts`). None on one from before 2026-12-29. */
  filled?: Filled;
  createdAt: string;
  updatedAt: string;
  sentAt?: string;
  /** Voided by Julian while only one had signed: its links stop working, the signature stays on record, and a new contract takes its place. */
  voidedAt?: string;
  /** The client's signature. Set once; the text is locked from here. */
  signed?: Signature;
  second?: Second;
};

/** Anyone has signed: the text and the signers are locked. */
export const isLocked = (c: Pick<Contract, "signed" | "second">) => !!c.signed || !!c.second?.signed;
/** Everyone has signed: the contract is Signed. */
export const isComplete = (c: Pick<Contract, "signed" | "second">) =>
  !!c.signed && (!c.second || (!!c.second.signed && c.second.signed.hash === c.signed.hash));
/** When the last one signed. */
export const doneAt = (c: Pick<Contract, "signed" | "second">) =>
  isComplete(c) ? [c.signed!.at, c.second?.signed?.at ?? ""].sort().at(-1) : undefined;
/** Who signs this link: the client, or the second signer. */
export type Slot = "client" | "second";

export const contractKey = (id: string) => `contract:${id}`;
/** Not under `contract:`, which `allContracts` lists. */
export const signerKey = (token: string) => `contractsigner:${token}`;
/** A second signer's link before they sign: token to contract id, plain (ids only, never a name). */
const pendingKey = (token: string) => `contractlink:${token}`;
/** Set once the final copies went out, so a second read or sign never mails them again. */
const finalKey = (id: string) => `contractfinal:${id}`;
/** Set when Julian voids it: its own key, so a late write of the contract (a stale sign) never undoes it. */
const voidKey = (id: string) => `contractvoid:${id}`;

/** True for the one caller that gets to mail the final copies. KV has no compare-and-swap: two in the same second can both win. */
export async function claimFinal(kv: KV, id: string, at: string): Promise<boolean> {
  if (await kv.get(finalKey(id))) return false;
  await kv.put(finalKey(id), at);
  return true;
}

/** `{second}` and `{role}` in a contract's text, filled from its second signer. */
export const fillSecond = (text: string, second?: Pick<Second, "name" | "role">) =>
  second ? text.replaceAll("{second}", second.name).replaceAll("{role}", second.role) : text;
export const leadContractKey = (lead: string) => `leadcontract:${lead}`;
export const isContractId = (v: string): boolean => /^[0-9A-Za-z]{16}$/.test(v);
export const contractUrl = (id: string) => `https://juliangigola.com/contract/${id}`;

const longDay = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(iso));

/** Jobs a client books for themselves. Anything else (brand, editorial, music, a type he typed) says its usage or waits for him. */
const PERSONAL = /^(portraits?|headshots?|graduation|(studio-)?digitals|model-test|session|weddings?(: .*)?|wedding-call)$/;

type ForContract = Pick<Lead, "name" | "when" | "quote" | "licence"> & Partial<Pick<Lead, "shootOn" | "kind" | "deposit" | "events" | "paidInFull" | "quotes">>;
/**
 * What a new contract is filled with. Their own terms come first: a price he quoted (a site booking sets one too), a deposit paid,
 * and what the booking promised (`booked`). A rate fills the rest. A value nobody knows is left out, and holds the send (`UNSET`).
 */
export function contractFill(body: string, l: ForContract, { today = new Date().toISOString(), rate, own = false, booked }: { today?: string; rate?: DeskRate; /** The rate is their session's own. */ own?: boolean; booked?: Partial<Filled> } = {}): Filled {
  // A service page stores its name as the kind: "Portraits".
  const kind = l.kind?.trim().toLowerCase() ?? "";
  const usage = l.licence
    ? `${l.licence.use || "Licensed use"}, until ${new Date(`${l.licence.end}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}`
    : PERSONAL.test(kind) || takesDeposit(kind)
      ? "Personal use"
      : undefined;
  // The site takes deposits on listed sessions only. On any other kind, a deposit on the lead was paid for an earlier job.
  const paid = !kind && (l.deposit || l.events?.some((e) => e.kind === "payment" && e.note === "Deposit"));
  // A deposit link paid is the deposit (with the session's, if that was paid too): `paidUpFront`.
  const links = askPaidTotal(l);
  const theirs = links ? paidUpFront({ ...l, kind }) : paid || takesDeposit(kind) ? depositOfLead({ ...l, kind }) : undefined;
  const shoot = sessionIso(l);
  const base = rate && fromRate(rate);
  return {
    body,
    client: l.name,
    today: longDay(today),
    date: shoot && longDay(shoot),
    usage,
    ...base,
    fee: l.quote ?? base?.fee,
    // 0 is a quote from his own lines with no deposit set yet (`newQuote`): left open for him, never filled as $0.
    deposit: rate && !own ? base?.deposit : theirs === 0 ? undefined : (theirs ?? base?.deposit),
    ...(booked ? { ...booked, terms: "booked" as const } : l.quote !== undefined ? { terms: "quoted" as const } : {}),
    // A gift paid for this session: what it cost is not on the lead, so he sets it.
    ...(l.paidInFull ? { fee: undefined, deposit: undefined, terms: "booked" as const } : {}),
  };
}
/** A template's fields filled from a lead alone, as text. */
export const fillContract = (body: string, l: ForContract, today?: string) => fillText(contractFill(body, l, { today }));

/** Templates as he saved them, or the starting one; anything malformed is dropped. */
export function cleanContractTemplates(v: unknown): ContractTemplate[] {
  if (!Array.isArray(v)) return CONTRACT_TEMPLATES;
  return v
    .filter((t): t is ContractTemplate => !!t && typeof t === "object" && typeof t.name === "string" && typeof t.body === "string")
    .slice(0, 20)
    .map((t, i) => ({
      id: typeof t.id === "string" && t.id ? t.id.slice(0, 40) : `c${i}`,
      name: t.name.slice(0, 60),
      body: t.body.slice(0, 20000),
    }));
}

/** The business block on the contract: name, address and email from the invoice details. */
export const fromLines = (f: Partial<InvoiceFrom> | null | undefined) =>
  [f?.name, f?.a1, f?.a2, f?.a3, f?.email].filter((x): x is string => !!x?.trim()).map((x) => x.trim());

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** A second signer as the desk sent it: null takes them off, undefined leaves them as they are. */
export type SecondIn = { name: string; email: string; role: string } | null | undefined;
function cleanSecond(v: unknown): SecondIn | { error: string } {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const r = asRecord(v);
  const name = clip(r.name, 120);
  if (!name) return { error: "The second signer's name, please." };
  const email = clip(r.email, 200);
  if (email && !isEmail(email)) return { error: "The second signer's email does not look right." };
  return { name, email, role: clip(r.role, 40) || "Model" };
}

/** What the desk may set on a contract, checked. `{second}` and `{role}` in the text become the second signer's name and role. */
export function cleanDraft(given: Record<string, unknown>): { to: Contract["to"]; text: string; template?: string; second?: SecondIn } | { error: string } {
  const to = asRecord(given.to);
  const text = typeof given.text === "string" ? given.text.replace(/\r\n/g, "\n").slice(0, 20000) : "";
  if (!text.trim()) return { error: "The contract has no text." };
  const name = clip(to.name, 120);
  if (!name) return { error: "The client's name, please." };
  const email = clip(to.email, 200);
  if (email && !isEmail(email)) return { error: "That email does not look right." };
  const second = cleanSecond(given.second);
  if (second && "error" in second) return second;
  return {
    to: { name, email, ...(clip(to.address, 300) ? { address: clip(to.address, 300) } : {}) },
    text: fillSecond(text, second ?? undefined),
    ...(typeof given.template === "string" ? { template: given.template.slice(0, 40) } : {}),
    ...(second !== undefined ? { second } : {}),
  };
}

/** Why the text and the signers do not match yet, or null: a second signer the text never names, or `{second}` left with nobody. */
export const signersUnnamed = (c: Pick<Contract, "text" | "second">): string | null =>
  c.second && !c.text.includes(c.second.name)
    ? `Name ${c.second.name} in the contract text, or put {second} where they sign.`
    : !c.second && /\{(second|role)\}/.test(c.text)
      ? "The text has {second}, but there is no second signer. Add one or take it out."
      : null;

/** A new contract, or the draft changed. One anyone has signed never changes. A second signer whose name or email changed gets a new link: the old one stops working. */
export function draft(
  c: Contract | null,
  lead: string,
  { second, ...d }: { to: Contract["to"]; text: string; template?: string; filled?: Filled; second?: SecondIn },
  at: string,
): Contract | { error: string } {
  if (c && isLocked(c)) return { error: "Signed contracts are locked." };
  const was = c?.second;
  const next = second === undefined ? was : second === null ? undefined : { ...second, token: was && was.name === second.name && was.email === second.email ? was.token : newToken() };
  const out: Contract = { ...(c ?? { id: newToken(), lead, createdAt: at, to: d.to, text: d.text }), ...d, updatedAt: at };
  if (next) out.second = next;
  else delete out.second;
  return out;
}

/** A signature on one slot (the client's unless `as` says), or why it was refused. `seen` is the hash the page showed them. */
export async function sign(
  c: Contract,
  by: { name: unknown; email: unknown; agree: unknown; seen: unknown; mark?: unknown; typed?: unknown; ip: string; ua: string },
  at: string,
  as: Slot = "client",
): Promise<Contract | { error: string; status: number }> {
  if (as === "second" && !c.second) return { error: "This contract is not available.", status: 404 };
  if (as === "client" ? c.signed : c.second?.signed) return { error: "This contract is already signed.", status: 409 };
  const name = clip(by.name, 120);
  if (!isFullName(name)) return { error: "Type your first and last name.", status: 400 };
  const typed = by.typed === true;
  if (!typed && (typeof by.mark !== "string" || !isMark(by.mark))) return { error: "Sign in the box.", status: 400 };
  if (typeof by.email !== "string" || !isEmail(by.email)) return { error: "That email does not look right.", status: 400 };
  if (by.agree !== true) return { error: 'Check "I agree" to sign.', status: 400 };
  const hash = await sha256Hex(c.text);
  if (by.seen !== hash) return { error: "This contract changed since you opened it. Reload the page to read the new text.", status: 409 };
  const signed: Signature = {
    name,
    email: by.email.trim(),
    ip: by.ip.slice(0, 64),
    ua: by.ua.slice(0, 400),
    at,
    hash,
    ...(typed ? { typed: true as const } : { mark: by.mark as string }),
  };
  return as === "client" ? { ...c, signed } : { ...c, second: { ...c.second!, signed } };
}

/** `text` is what they signed, kept with the signature. */
type SignerRecord = { contract: string; token: string; signed: Signature; text: string };

/** The second signer's signature, in its own record: only their link writes it. */
export async function writeSigner(kv: KV, s: Seal, c: Contract): Promise<void> {
  const sec = c.second;
  if (!sec?.signed) return;
  await kv.put(signerKey(sec.token), await s.seal({ contract: c.id, token: sec.token, signed: sec.signed, text: c.text } satisfies SignerRecord));
}

/** What a link opens: the client's contract id, or a second signer's token. Null for anything else, or a token a change retired. */
export async function openSigning(kv: KV, s: Seal, id: string): Promise<{ c: Contract; as: Slot } | null> {
  const c = await readContract(kv, s, id);
  if (c) return c.voidedAt ? null : { c, as: "client" };
  if (!isContractId(id)) return null;
  const rec = await kv.get(signerKey(id));
  const ptr = rec ? await s.open<Partial<SignerRecord>>(rec) : await kv.get(pendingKey(id)).then((v: string | null) => (v ? { contract: v } : null));
  if (!ptr?.contract) return null;
  const to = await readContract(kv, s, ptr.contract);
  return to?.second?.token === id && !to.voidedAt ? { c: to, as: "second" } : null;
}

/** One contract, opened. Null for a malformed id or a missing record; throws when the record is there but cannot be opened (a rotated LEADS_KEY), like `readLead`. */
export async function readContract(kv: KV, s: Seal, id: string): Promise<Contract | null> {
  if (!isContractId(id)) return null;
  const raw = await kv.get(contractKey(id));
  if (!raw) return null;
  const opened = await s.open<Contract>(raw);
  const voided = await kv.get(voidKey(id));
  const c = voided ? { ...opened, voidedAt: voided } : opened;
  if (!c.second) return c;
  const rec = await kv.get(signerKey(c.second.token));
  const theirs = rec ? await s.open<SignerRecord>(rec) : null;
  if (theirs?.contract !== c.id) return c;
  // A desk edit that missed their signature (a stale read) changed the text under it: it no longer signs this text, so they sign again.
  return theirs.signed.hash === (await sha256Hex(c.text))
    ? { ...c, second: { ...c.second, signed: theirs.signed } }
    : { ...c, second: { ...c.second, resign: theirs.signed.at } };
}

/** Contracts where `who` is the second signer, by the email the desk gave or the one they signed with. For their data export. */
export async function contractsAsSecond(kv: KV, s: Seal, who: (email?: string) => boolean): Promise<Contract[]> {
  const ids: string[] = [];
  for await (const k of everyKey(kv, contractKey(""))) ids.push(k.name.slice(contractKey("").length));
  const all = await Promise.all(ids.map((id) => readContract(kv, s, id).catch(logged("contract skipped", id))));
  return all.filter((c): c is Contract => !!c?.second && (who(c.second.email) || who(c.second.signed?.email)));
}

/** Voided: kept on record under its own key, off the lead, so the lead's next contract starts fresh. */
export async function voidContract(kv: KV, c: Contract, at: string): Promise<Contract> {
  await kv.put(voidKey(c.id), at);
  if ((await kv.get(leadContractKey(c.lead))) === c.id) await kv.delete(leadContractKey(c.lead));
  return { ...c, voidedAt: at };
}

/** Sealed whole, without the second signer's signature (theirs is in its own record); the lead's pointer is plain (an id, never a name). */
export async function writeContract(kv: KV, s: Seal, c: Contract): Promise<void> {
  const own = { ...c, ...(c.second ? { second: { ...c.second } } : {}) };
  delete own.second?.signed;
  delete own.second?.resign;
  delete own.voidedAt;
  await kv.put(contractKey(c.id), await s.seal(own));
  // A voided one never goes back on the lead, even from a late write.
  if (await kv.get(voidKey(c.id))) return;
  await kv.put(leadContractKey(c.lead), c.id);
  if (c.second) await kv.put(pendingKey(c.second.token), c.id);
}

/**
 * A draft gone for good, so `allContracts` no longer lists it and a second signer's token opens nothing. The lead's pointer goes back to `back` (its signed one, when
 * it has one) or goes too, so `contractOf` never finds the draft. The record first: a failed second step leaves no orphan.
 */
export async function deleteContract(kv: KV, c: Contract, back: string | null): Promise<void> {
  await kv.delete(contractKey(c.id));
  // Its second signer's link goes with it, so the token opens nothing.
  if (c.second) await Promise.all([kv.delete(pendingKey(c.second.token)), kv.delete(signerKey(c.second.token))]);
  if (back) await kv.put(leadContractKey(c.lead), back);
  else await kv.delete(leadContractKey(c.lead));
}

/** One contract in the list of all of them: never the signature's IP or browser. */
export type ContractRow = Pick<Contract, "id" | "lead" | "text" | "filled" | "updatedAt" | "sentAt"> & {
  name: string;
  /** When the last one signed: only once everyone has. */
  signedAt?: string;
  /** Some have signed, not all: "1 of 2". */
  signs?: string;
};

export const rowOf = (c: Contract): ContractRow => ({
  id: c.id,
  lead: c.lead,
  name: c.to.name,
  text: c.text,
  filled: c.filled,
  updatedAt: c.updatedAt,
  sentAt: c.sentAt,
  signedAt: doneAt(c),
  ...(isLocked(c) && !isComplete(c) ? { signs: "1 of 2" } : {}),
});

/** Every contract, newest first. One that will not open is logged and left out. */
export async function allContracts(kv: KV, s: Seal): Promise<ContractRow[]> {
  const ids: string[] = [];
  for await (const k of everyKey(kv, contractKey(""))) ids.push(k.name.slice(contractKey("").length));
  const all = await Promise.all(ids.map((id) => readContract(kv, s, id).catch(logged("contract skipped", id))));
  return all
    .filter((c): c is Contract => !!c && !c.voidedAt)
    .map(rowOf)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function contractOf(kv: KV, s: Seal, lead: string): Promise<Contract | null> {
  const id = await kv.get(leadContractKey(lead));
  return id ? readContract(kv, s, id) : null;
}

/** Everyone who signs, in order, with what the page may show of each. */
export const signersOf = (c: Pick<Contract, "to" | "signed" | "second">) => [
  { slot: "client" as Slot, name: c.to.name, role: "Client", signed: c.signed },
  ...(c.second ? [{ slot: "second" as Slot, name: c.second.name, role: c.second.role, signed: c.second.signed }] : []),
];
const shown = (s?: Signature) => (s ? { name: s.name, at: s.at, hash: s.hash, mark: s.mark ?? null } : null);

/** What the signing page gets, for the one whose link it is: no lead id, and a second signer never sees the client's email, address or link. */
export const publicContract = async (c: Contract, as: Slot = "client") => ({
  to: as === "client" ? c.to : { name: c.to.name, email: "" },
  from: c.from ?? [],
  text: c.text,
  hash: await sha256Hex(c.text),
  as,
  /** Their own email, to fill the field. */
  email: as === "client" ? c.to.email : (c.second?.email ?? ""),
  role: as === "client" ? "Client" : (c.second?.role ?? ""),
  /** Their own signature. */
  signed: shown(as === "client" ? c.signed : c.second?.signed),
  /** With a second signer: each one, in order. Empty for a contract only the client signs. */
  signers: c.second ? signersOf(c).map((x) => ({ name: x.name, role: x.role, signed: shown(x.signed) })) : [],
  sentAt: c.sentAt ?? null,
});
export type PublicContract = Awaited<ReturnType<typeof publicContract>>;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const stamp = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, dateStyle: "long", timeStyle: "long" }).format(new Date(iso));

/**
 * The signed copy: one self-contained page, printable to PDF. Everything a signer typed is escaped. `for` is whose copy it is:
 * their own link, and only their own IP and device ("desk": everyone's, his copy).
 */
export function signedCopy(c: Contract, forWho: Slot | "desk" = "desk"): string {
  const all = signersOf(c);
  const two = all.length > 1;
  const sigs = all.filter((x) => x.signed);
  const rows: [string, string][] = sigs.length
    ? [
        ...sigs.flatMap(({ slot, role, signed: s }): [string, string][] => [
          [two ? `Signed by (${role})` : "Signed by", s!.name],
          ...(forWho === "desk" || forWho === slot
            ? ([
                ["Email", s!.email],
                ["Signed at", stamp(s!.at)],
                ["IP address", s!.ip],
                ["Device", s!.ua],
              ] as [string, string][])
            : ([["Signed at", stamp(s!.at)]] as [string, string][])),
        ]),
        ...(two ? all.filter((x) => !x.signed).map((x): [string, string] => [`${x.role}`, `${x.name}, not signed yet`]) : []),
        ...(c.sentAt ? ([["Sent by", `Julian Gigola, ${stamp(c.sentAt)}`]] as [string, string][]) : []),
        ...(new Set(sigs.map((x) => x.signed!.hash)).size > 1
          ? sigs.map(({ role, signed: s }): [string, string] => [`SHA-256 of the text (${role})`, s!.hash])
          : ([["SHA-256 of the text", sigs[0].signed!.hash]] as [string, string][])),
        ["Contract", contractUrl(forWho === "second" && c.second ? c.second.token : c.id)],
      ]
    : [["Status", "Not signed yet"]];
  const mark = (s: Signature) =>
    s.mark && isMark(s.mark) ? markSvg(s.mark, 'width="300" height="100" role="img" aria-label="Signature"') : `<i>${esc(s.name)}</i>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Contract, ${esc(c.to.name)}</title>
<style>body{margin:0;background:#fff;color:#141211;font:14px/1.6 ui-monospace,Menlo,Consolas,monospace}main{max-width:680px;margin:0 auto;padding:48px 24px}h1{font-size:13px;letter-spacing:.14em;text-transform:uppercase;margin:0 0 24px}.who{display:flex;gap:48px;flex-wrap:wrap;margin-bottom:32px;color:#515354}.text{white-space:pre-wrap;border-top:1px solid #ddd;padding-top:24px}.sigs{display:flex;gap:40px;flex-wrap:wrap}.sigs p{margin:8px 0 0;color:#515354;font-size:12px}.sig{margin-top:40px;padding-bottom:6px;border-bottom:1px solid #141211;width:300px;color:#141211}.sig svg{display:block}.sig i{font:italic 28px/1.6 Georgia,serif}table{border-collapse:collapse;width:100%;margin-top:40px;font-size:12px}td{border-top:1px solid #ddd;padding:8px 0;vertical-align:top;word-break:break-all}td:first-child{color:#515354;width:34%}</style>
</head><body><main><h1>Contract</h1>
<div class="who"><div>${(c.from ?? ["Julian Gigola"]).map(esc).join("<br>")}</div><div>${(forWho === "second" ? [c.to.name] : [c.to.name, c.to.email, c.to.address ?? ""]).filter(Boolean).map(esc).join("<br>")}</div></div>
<div class="text">${esc(c.text)}</div>
<div class="sigs">${sigs.map(({ role, signed: s }) => `<div><div class="sig">${mark(s!)}</div>${two ? `<p>${esc(s!.name)}, ${esc(role)}<br>${esc(stamp(s!.at))}</p>` : ""}</div>`).join("")}</div>
<table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</table>
</main></body></html>`;
}

export const copyName = (c: Contract) => `Contract - ${c.to.name.replace(/[\\/:*?"<>|]/g, "").trim() || "client"}.html`;
