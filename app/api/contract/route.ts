import { sealedGate } from "@/lib/admin/gate";
import { mailable } from "@/lib/leads/lead-crm";
import type { InboxKV } from "@/lib/kv";
import type { Sealer } from "@/lib/seal";
import { readLead } from "@/lib/leads/lead-store";
import { FROM_KEY, type InvoiceFrom } from "@/lib/leads/invoice";
import {
  cleanContractTemplates,
  cleanDraft,
  allContracts,
  contractOf,
  contractUrl,
  deleteContract,
  leadContractKey,
  copyName,
  draft,
  contractFill,
  isComplete,
  isLocked,
  signerKey,
  signersOf,
  signersUnnamed,
  claimFinal,
  voidContract,
  fillSecond,
  fromLines,
  readContract,
  rowOf,
  signedCopy,
  writeContract,
  CONTRACT_TEMPLATES,
  type Contract,
} from "@/lib/contracts/contract";
import { contractStep } from "@/lib/contracts/contract-lead";
import { cleanFields, depositOver, fillText, sameWords, UNSET, type Filled } from "@/lib/contracts/fields";
import { ANSWERS_SEP } from "@/lib/booking/call-questions";
import { isSession, LENGTH, SESSIONS } from "@/lib/booking/catalog";
import { DIGITALS_GETS, EXTRA_MINUTES } from "@/lib/booking/extras";
import { duration } from "@/lib/booking/rules";
import { isOwnId } from "@/lib/leads/own";
import { getOwn } from "@/lib/leads/own-store";
import { BOTH, ownRate, pairPaper, SITE_RATES, sessionWord, siteRateOf, type DeskRate } from "@/lib/leads/rates";
import { isEarlier, termsOf, thisJob } from "@/lib/proofs/terms";
import { readLog } from "@/lib/leads/activity-log";
import { contractMail, sendClient, signedMail, voidedMail } from "@/lib/proofs/proof-mail";
import { confirmNeeds } from "@/lib/leads/job";
import { yesAsked } from "@/lib/leads/deal-rules";
import { quoteOk, WON, type Lead, type LeadEvent } from "@/lib/leads/leads";
import { attachment } from "@/lib/proofs/delivery-serve";
import { bodyOf, json, NO_STORE } from "@/lib/http";
import { isRecord, parseOr } from "@/lib/json";
import { logged } from "@/lib/utils";

/* ── contracts, Julian's side ─────────────────────────────────────
 * Behind the /admin gate. GET ?templates, ?lead=<lead id>
 * (its contract), ?copy=<contract id> (the signed copy as an HTML file),
 * ?link=<contract id> (a sent one's link, to copy again).
 * PUT {templates}. POST {lead, template, rate?, fresh?}: a contract filled from the lead and a rate, their session's own unless
 * `rate` names one; `fresh` refuses when they have one not signed yet, instead of writing over it.
 * PATCH {id, fields}: some of a draft's values, its text written again; refused once it is out or its words were edited by hand.
 * PATCH {id, to, text, second?, send?: "mail" | "link"}: the draft saved, then sent
 * by mail or marked sent when he copies the link himself. `second` {name, email, role} adds a second signer (null takes
 * them off); a mail send mails them their own link too. PATCH {id, resend: "second"}: their link mailed again.
 * PATCH {id, void: true}: a half-signed one voided, whoever signed told.
 * With lib/flags/leadrules.ts or leadlook.ts on (`yesAsked`), sending one and copying its link wait
 * for a yes to the quote (`quoteOk`); making and editing one never do.
 * A change with no yes closes a link already sent (`shut`), until he sends it again.
 * DELETE {id} (or ?id=): a draft the client never saw, gone for good; refused once it is sent or signed, or when it is not the lead's contract.
 * ─────────────────────────────────────────────────────────────── */

export const dynamic = "force-dynamic";

const TEMPLATES_KEY = "leads:contract-templates";

/** A contract that is there but will not open (a rotated LEADS_KEY): `logged`, then `broken()`, never "Gone". */
const broken = () => json({ error: "That contract cannot be opened. LEADS_KEY may have changed." }, 500);

/** A sealed read: its value (null when missing), or the `refused` answer when it is there but will not open, logged under `label`. */
async function openOr<T>(label: string, read: Promise<T>, refused = broken): Promise<T | Response> {
  const v = await read.catch(logged(label));
  return v === undefined ? refused() : v;
}

/** The lead a contract is for, or the answer when it is gone or will not open. */
async function leadFor(kv: InboxKV, s: Sealer, id: string) {
  const lead = await openOr("contract lead", readLead(kv, s, id), () =>
    json({ error: "That lead cannot be opened. LEADS_KEY may have changed." }, 500),
  );
  return lead ?? json({ error: "Gone." }, 404);
}

/** Why this lead's contract cannot go to the client yet, or null. */
async function notYet(kv: InboxKV, s: Sealer, id: string) {
  if (!yesAsked()) return null;
  const lead = await leadFor(kv, s, id);
  if (lead instanceof Response) return lead;
  return quoteOk(lead) ? null : json({ error: "They haven't said yes to the quote yet." }, 409);
}

/** The contract with its link closed: the client's page and the signature both ask for `sentAt`. */
const shut = (c: Contract): Contract => ({ ...c, sentAt: undefined });

/** The desk's sealed gate with this route's messages for a missing INBOX and LEADS_KEY. */
const contractGate = (request: Request) =>
  sealedGate(request, {
    noInbox: "This build has no inbox attached.",
    refused: () => json({ error: "Contracts need LEADS_KEY on the Worker." }, 503),
  });

const templates = async (kv: InboxKV) => {
  const saved = parseOr<unknown>(await kv.get(TEMPLATES_KEY), null);
  return saved ? cleanContractTemplates(saved) : CONTRACT_TEMPLATES;
};

export async function GET(request: Request) {
  const g = await contractGate(request);
  if (g.error) return g.error;
  const q = new URL(request.url).searchParams;
  if (q.has("templates")) return json({ templates: await templates(g.kv) });
  if (q.has("all")) {
    const all = await allContracts(g.kv, g.s);
    // A lead he erased or put in the trash takes its contract off the list too.
    const leads = await Promise.all(all.map((c) => readLead(g.kv, g.s, c.lead).catch(logged("contract's lead", c.id))));
    return json({ contracts: all.filter((_, i) => leads[i] && !leads[i].trashedAt) });
  }
  const copy = q.get("copy");
  if (copy) {
    const c = await openOr("contract copy", readContract(g.kv, g.s, copy));
    if (c instanceof Response) return c;
    if (!c) return json({ error: "Gone." }, 404);
    // An attachment that cannot run on this origin: the client's typed name is in it.
    return new Response(signedCopy(c), {
      headers: {
        ...NO_STORE,
        "content-type": "text/html; charset=utf-8",
        "content-disposition": attachment(copyName(c)),
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
      },
    });
  }
  const link = q.get("link");
  if (link) {
    const c = await openOr("contract link", readContract(g.kv, g.s, link));
    if (c instanceof Response) return c;
    if (!c) return json({ error: "Gone." }, 404);
    if (!c.sentAt) return json({ error: "This contract has not been sent yet." }, 409);
    const theirs = q.get("as") === "second";
    if (theirs && !c.second) return json({ error: "This contract has no second signer." }, 404);
    return (await notYet(g.kv, g.s, c.lead)) ?? json({ url: contractUrl(theirs ? c.second!.token : c.id) });
  }
  const lead = q.get("lead");
  if (!lead) return json({ error: "Unknown." }, 400);
  const c = await openOr("contract of lead", contractOf(g.kv, g.s, lead));
  if (c instanceof Response) return c;
  // Two people signing at the same moment can each miss the other: the lead catches up here, each time it needs to.
  if (c?.second && isComplete(c)) {
    const l = await readLead(g.kv, g.s, lead).catch(logged("contract lead catch up"));
    if (l && l.contract !== "Signed")
      await contractStep(g.kv, g.s, lead, "Signed", { at: c.second.signed!.at, kind: "contract", ref: `signed:${c.id}`, note: c.signed!.name });
  }
  // If neither sign saw the other, nobody got the final copy: it goes now, once (the mark stays, whatever the lead's status does later).
  if (c?.second && isComplete(c) && (await claimFinal(g.kv, c.id, new Date().toISOString()))) {
    await Promise.all(
      signersOf(c).map((x) =>
        sendClient(g.env.CLIENT_EMAIL, x.signed!.email, signedMail(c, { html: signedCopy(c, x.slot), filename: copyName(c) }, x.slot)),
      ),
    );
  }
  return json({ contract: c, url: c ? contractUrl(c.id) : null });
}

export async function PUT(request: Request) {
  const g = await contractGate(request);
  if (g.error) return g.error;
  const b = await bodyOf(request);
  if (!b || !Array.isArray(b.templates)) return json({ error: "Not JSON." }, 400);
  const t = cleanContractTemplates(b.templates);
  await g.kv.put(TEMPLATES_KEY, JSON.stringify(t));
  return json({ templates: t });
}

/**
 * What this client was promised for this job, over what the rate says today: their site booking's terms, and for a client from
 * before the terms changed the photo count their gallery gives them (`lib/proofs/terms.ts`). Undefined for anyone else.
 */
function bookedTerms(lead: Lead, log: LeadEvent[], rate: DeskRate): Partial<Filled> | undefined {
  const { all, job } = thisJob(lead, log);
  const off = new Set(all.filter((e) => e.kind === "cancel").map((e) => e.ref));
  const last = job.events.findLast((x) => x.kind === "booking" && !off.has(`cancel:${x.ref}`));
  const e = last && sessionWord(last.note?.split(ANSWERS_SEP)[0]) === sessionWord(rate.name) ? last : undefined;
  const earlier = isEarlier(job, []);
  if (!e && !earlier) return undefined;
  const count = e?.photos ?? (earlier && e?.total == null ? termsOf(job, []).included : undefined);
  const said = Number(rate.photos?.match(/^\d+/)?.[0]);
  // "25 or more" is what the rate promises today, not what another count was sold as.
  const photos = rate.photos && count && said && count !== said ? rate.photos.replace(/^\d+( or more)?/, String(count)) : undefined;
  const extras = e?.note?.split(ANSWERS_SEP).slice(1).join(" ") ?? "";
  const pair = rate.id === "studio-digitals" ? pairPaper(e?.note) : undefined;
  return {
    // Two prices on the lead, and nothing says which stands: he picks. None: today's is not what an earlier client agreed to.
    fee: e?.total === undefined || lead.quote === undefined || e.total === lead.quote ? (lead.quote ?? e?.total) : undefined,
    ...(e ? { due: "After the shoot" } : {}),
    ...(photos ? { photos } : {}),
    ...(/more minutes/i.test(extras) && isSession(rate.id) ? { length: duration(LENGTH[rate.id] + EXTRA_MINUTES) } : {}),
    ...(/48 hours/i.test(extras) ? { back: "48 hours" } : {}),
    // Two kinds of photos in one visit: the unretouched digitals and the counted portraits, each with its own delivery.
    ...(pair && pair !== BOTH
      ? {
          name: pair.name,
          length: pair.length,
          photos: `${pair.photos}, and the digitals`,
          back: `${rate.back} (digitals) or ${SESSIONS["model-test"].turnaround} (model test)`,
        }
      : pair
        ? {
            name: BOTH.name,
            length: BOTH.length,
            photos: `${BOTH.photos}, and ${DIGITALS_GETS}`,
            back: `${rate.back} (digitals) or ${SESSIONS.portraits.turnaround} (portraits)`,
          }
        : {}),
  };
}

/** A contract from a template, filled from the lead. Replaces an unsigned one; a signed one stays and a new one starts. */
export async function POST(request: Request) {
  const g = await contractGate(request);
  if (g.error) return g.error;
  const b = await bodyOf(request);
  if (typeof b?.lead !== "string") return json({ error: "Not JSON." }, 400);
  const lead = await leadFor(g.kv, g.s, b.lead);
  if (lead instanceof Response) return lead;
  const t = (await templates(g.kv)).find((x) => x.id === b.template) ?? (await templates(g.kv))[0];
  if (!t) return json({ error: "Add a contract template first." }, 400);
  const before = await openOr("contract before new", contractOf(g.kv, g.s, b.lead));
  if (before instanceof Response) return before;
  if (before && isLocked(before) && !isComplete(before))
    return json({ error: "One of them has signed this contract. Wait for the other signature before starting a new one." }, 409);
  if (b.fresh && before && !isComplete(before)) return json({ error: "They already have a contract that is not signed. Open that one." }, 409);
  const own = siteRateOf(lead.kind);
  let rate = own;
  if (typeof b.rate === "string") {
    const mine = isOwnId(b.rate) ? await getOwn(g.kv, g.s, "rate", b.rate) : null;
    rate = SITE_RATES.find((r) => r.id === b.rate && r.group === "Sessions") ?? (mine ? ownRate(mine) : undefined);
    if (!rate) return json({ error: "That rate is gone. Pick another." }, 404);
  }
  const theirs = !!rate && rate.id === own?.id;
  // The whole log: a lead keeps only its last 50 events. One that will not open stops here, so no contract gets the wrong terms.
  const log = await openOr("contract log", readLog(g.kv, g.s, b.lead));
  if (log instanceof Response) return log;
  const email = mailable(lead.email) ? lead.email : "";
  // A call's time, or the last job's day, is not this shoot's: {date} stays to be set.
  const l = yesAsked() && !WON.includes(lead.stage) && confirmNeeds(lead).date ? { ...lead, when: undefined } : lead;
  const filled = contractFill(t.body, l, { rate, own: theirs, booked: rate && theirs ? bookedTerms(lead, log, rate) : undefined });
  const c = draft(
    before && isLocked(before) ? null : before,
    b.lead,
    {
      to: { name: lead.name, email },
      // The signer it keeps, from the contract this one replaces.
      text: fillSecond(fillText(filled), before && !isLocked(before) ? before.second : undefined),
      filled,
      template: t.id,
    },
    new Date().toISOString(),
  );
  if ("error" in c) return json(c, 409);
  const made = yesAsked() && !quoteOk(lead) ? shut(c) : c;
  if (made.sentAt && UNSET.test(made.text)) return json({ error: "This contract is already with the client. Edit it instead." }, 409);
  const unnamed = made.sentAt ? signersUnnamed(made) : null;
  if (unnamed) return json({ error: unnamed }, 400);
  await writeContract(g.kv, g.s, made);
  return json({ contract: made, url: contractUrl(made.id), row: rowOf(made) });
}

export async function PATCH(request: Request) {
  const g = await contractGate(request);
  if (g.error) return g.error;
  const b = await bodyOf(request);
  if (!b) return json({ error: "Not JSON." }, 400);
  const before = typeof b.id === "string" ? await openOr("contract save", readContract(g.kv, g.s, b.id)) : null;
  if (before instanceof Response) return before;
  if (!before) return json({ error: "Gone." }, 404);
  if (isRecord(b.fields)) {
    if (isLocked(before) || before.sentAt) return json({ error: "It is already with the client. Edit it on the lead's page." }, 409);
    if (!sameWords(before)) return json({ error: "Its words were edited by hand. Edit it on the lead's page." }, 409);
    const f = cleanFields(b.fields);
    if ("error" in f) return json(f, 400);
    const filled = { ...before.filled, ...f };
    const next = { ...before, filled, text: fillText(filled), updatedAt: new Date().toISOString() };
    await writeContract(g.kv, g.s, next);
    return json({ row: rowOf(next) });
  }
  // Half-signed and stuck (the other never signs, or the text must change): void it. Whoever signed is told; a new one follows.
  if (b.void === true) {
    if (!isLocked(before) || isComplete(before)) return json({ error: "Only a contract that one of them has signed can be voided." }, 409);
    const at = new Date().toISOString();
    const gone = await voidContract(g.kv, before, at);
    const who = signersOf(before).filter((x) => x.signed);
    const lead = await contractStep(g.kv, g.s, before.lead, "Not sent", {
      at,
      kind: "contract",
      ref: `void:${before.id}`,
      note: `Voided, signed by ${who.map((x) => x.signed!.name).join(" and ")}`,
    });
    const mailed = await Promise.all(who.map((x) => sendClient(g.env.CLIENT_EMAIL, x.signed!.email, voidedMail(before, x.slot))));
    return json({ contract: null, url: null, voided: rowOf(gone), mailed: mailed.every(Boolean), ...(lead ? { lead } : {}) });
  }
  if (b.resend === "second") {
    const sec = before.second;
    if (!sec || sec.signed || !before.sentAt) return json({ error: "There is no second signer waiting on this contract." }, 409);
    if (!sec.email) return json({ error: "Add their email to send it." }, 400);
    const wait = await notYet(g.kv, g.s, before.lead);
    if (wait) return wait;
    const mailed = await sendClient(g.env.CLIENT_EMAIL, sec.email, contractMail(before, "second"));
    return mailed ? json({ contract: before, url: contractUrl(before.id), mailed }) : json({ error: "The mail did not go out. Copy their link instead." }, 502);
  }
  const d = cleanDraft(b);
  if ("error" in d) return json(d, 400);
  // The desk may not have seen their signature yet: a change that would retire their link waits, so it is never orphaned.
  const was = before.second;
  if (was && (d.second === null || (d.second && (d.second.name !== was.name || d.second.email !== was.email))) && (await g.kv.get(signerKey(was.token))))
    return json({ error: "Signed contracts are locked." }, 409);
  const at = new Date().toISOString();
  let c = draft(before, before.lead, d, at);
  if ("error" in c) return json(c, 409);
  const send = b.send === "mail" || b.send === "link" ? b.send : null;
  // Sent means the client can sign it, so a plain save is held too.
  if ((send || c.sentAt) && UNSET.test(c.text)) return json({ error: 'Fill in every line marked "to be set" first.' }, 400);
  if ((send || c.sentAt) && sameWords(c) && depositOver(c.filled)) return json({ error: "The deposit is more than the price. Change one of them first." }, 400);
  const unnamed = send || c.sentAt ? signersUnnamed(c) : null;
  if (unnamed) return json({ error: unnamed }, 400);
  if (send === "mail" && !c.to.email) return json({ error: "Add the client's email to send it." }, 400);
  const wait = await notYet(g.kv, g.s, before.lead);
  if (wait && send) return wait;
  if (wait) c = shut(c);
  if (send) {
    const raw = await g.kv.get(FROM_KEY);
    const from = raw ? ((await g.s.open<InvoiceFrom>(raw).catch(logged("contract: sender block"))) ?? null) : null;
    c = { ...c, from: fromLines(from).length ? fromLines(from) : ["Julian Gigola", "hello@juliangigola.com"], sentAt: c.sentAt ?? at };
  }
  await writeContract(g.kv, g.s, c);
  let mailed: boolean | undefined;
  let second: boolean | undefined;
  if (send === "mail") mailed = await sendClient(g.env.CLIENT_EMAIL, c.to.email, contractMail(c));
  // Their own link, once the client's went out. No email: he copies their link from the desk.
  if (send === "mail" && mailed && c.second?.email) second = await sendClient(g.env.CLIENT_EMAIL, c.second.email, contractMail(c, "second"));
  // The lead as it stands after the send: the page takes it, so its next change is not an old version's.
  let lead: Lead | null = null;
  if (send && (send === "link" || mailed)) {
    lead = await contractStep(
      g.kv,
      g.s,
      c.lead,
      "Sent",
      send === "mail"
        ? { at, kind: "mail", note: "Your contract", mail: { to: "client", kind: "contract" } }
        : { at, kind: "mail", note: "Contract link copied", mail: { to: "client", kind: "contract-link" } },
    );
  }
  if (mailed === false)
    return json({ contract: c, url: contractUrl(c.id), error: "Saved, but the mail did not go out. Copy the link instead." }, 502);
  return json({
    contract: c,
    url: contractUrl(c.id),
    ...(mailed ? { mailed } : {}),
    ...(lead ? { lead } : {}),
    ...(second === false ? { error: `Sent to ${c.to.email}, but the mail to ${c.second!.name} did not go out. Copy their link instead.` } : {}),
  });
}

/** A draft that never left the desk, removed. Sent or signed stays: the client may have it. */
export async function DELETE(request: Request) {
  const g = await contractGate(request);
  if (g.error) return g.error;
  const b = await bodyOf(request);
  const id = typeof b?.id === "string" ? b.id : new URL(request.url).searchParams.get("id");
  const c = id ? await openOr("contract delete", readContract(g.kv, g.s, id)) : null;
  if (c instanceof Response) return c;
  if (!c) return json({ error: "Gone." }, 404);
  const out = json({ error: "It is already with the client. Only a draft that was never sent can be deleted." }, 409);
  // Signed by either side (a second signer's old signature, `resign`, counts), sent, or voided: all stay on record.
  if (isLocked(c) || c.second?.resign || c.sentAt || c.voidedAt) return out;
  if ((await g.kv.get(leadContractKey(c.lead))) !== c.id) return json({ error: "That is not the lead's contract now." }, 409);
  // A link closed since (`shut`) clears sentAt, not what the client saw: any send logged on the lead since it began counts.
  const log = await openOr("contract delete log", readLog(g.kv, g.s, c.lead));
  if (log instanceof Response) return log;
  const sent = (e: LeadEvent) => (e.mail?.kind === "contract" || e.mail?.kind === "contract-link") && e.at >= c.createdAt;
  if (log.some(sent)) return out;
  // A draft made after a signed one: the lead shows the signed one again.
  const signed = (await allContracts(g.kv, g.s)).find((r) => r.lead === c.lead && r.signedAt && r.id !== c.id);
  await deleteContract(g.kv, c, signed?.id ?? null);
  const back = signed ? await readContract(g.kv, g.s, signed.id).catch(logged("contract restored", signed.id)) : null;
  return json({ deleted: c.id, contract: back ?? null, url: back ? contractUrl(back.id) : null });
}
