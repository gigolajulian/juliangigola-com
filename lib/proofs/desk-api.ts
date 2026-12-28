/* ── proofs, Julian's side: the gate and one handler per job ───────
 * Server only. `/api/proof` answers every job on one path for Lightroom
 * (the publish service): create, pulled, settings, frames, finals and
 * deletes. The /admin desk calls the sub-routes, one per job:
 *
 *   GET    /api/proof/list[?all=1]       every gallery, opened; archived ones only with `all`
 *   GET    /api/proof/gallery?token=X    one gallery in full, selects included
 *   POST   /api/proof/gallery {name, email, day?}  new gallery, returns token + url
 *   PATCH  /api/proof/gallery {token, ...settings}  name, email, note, included, price, days, watermark, password
 *   DELETE /api/proof/gallery?token=X    the gallery and its web copies
 *   GET    /api/proof/preview?token=X    the proof mail as it would go out
 *   GET    /api/proof/remind?token=X     the reminder as it would go out, with who gets it
 *   POST   /api/proof/action {action, token, ...}  send, deliver, remind, relink, forget, reopen, extend, pulled
 *
 * Both take the /admin gate: the Cloudflare Access sign-in. The client's side
 * is `/api/proof/[token]`.
 * ─────────────────────────────────────────────────────────────── */

import { sealedGate } from "@/lib/admin/gate";
import { copiesFor, dropProofOpens, recordLead } from "@/lib/leads/lead-store";
import { HAND_PAY, PAY_METHODS } from "@/lib/leads/leads";
import {
  cardKey,
  clientOrder,
  closesAt,
  proofClosesAt,
  cleanOrder,
  cleanSettings,
  DEFAULTS,
  DELIVERY_DAYS,
  finalKeys,
  frameKey,
  frameKeys,
  aliasKey,
  isFrameId,
  isModel,
  isToken,
  LIGHTROOM_PRICES,
  orderLock,
  placeFrames,
  proofKey,
  publicId,
  remindState,
  shootDay,
  viewerKey,
  viewsKey,
  type Proof,
} from "@/lib/proofs/proof-model";
import { termsFor } from "@/lib/proofs/terms";
import { isEmail, logged } from "@/lib/utils";
import { forDesk, hashPass, listProofs, nextProofId, readProof, writeProof, writeViews } from "@/lib/proofs/proof-store";
import { deliveryMail, deliveryUrl, proofMail, proofUrl, reminderMail, webImages } from "@/lib/proofs/proof-mail";
import { MAX_FINAL, storeFinal } from "@/lib/proofs/delivery";
import { deliveryCardKeys } from "@/lib/proofs/delivery-card";
import { checkPaid, finalize, settleTransfer } from "@/lib/proofs/submit";
import { deliverFinals, dropKeys, mailAdded, relinkProof, resendMail, sendProofs, sendReminder } from "@/lib/proofs/actions";
import { bodyOf, json, type Refused } from "@/lib/http";

/** A Lightroom export at ~2000px is well under this. */
const MAX_FRAME = 8 * 1024 * 1024;

const UNBOUND = "Proofs need INBOX, PROOFS and LEADS_KEY on this build.";
const unbound = () => json({ error: UNBOUND }, 503);

/** The desk's sealed gate with this route's message, then PROOFS. */
async function proofGate(request: Request) {
  // The Lightroom key opens /api/proof itself (publishing proofs and finals), never the desk's sub-routes.
  const g = await sealedGate(request, { noInbox: UNBOUND, refused: unbound, lightroom: new URL(request.url).pathname === "/api/proof" });
  if (g.error) return { error: g.error };
  if (!g.env.PROOFS) return { error: unbound() };
  return { ...g, r2: g.env.PROOFS };
}

type Gated = Exclude<Awaited<ReturnType<typeof proofGate>>, { error: Response }>;

/** A route handler behind the proofs gate: `h` runs only once the caller and the bindings are in. */
export const gated =
  (h: (g: Gated, request: Request) => Promise<Response>) =>
  async (request: Request): Promise<Response> => {
    const g = await proofGate(request);
    return g.error ? g.error : h(g, request);
  };

/** The request's JSON body as an object, or an empty one. */
export const bodyIn = async (request: Request) => (await bodyOf(request)) ?? {};

/** One query parameter of the request. */
export const param = (request: Request, name: string) => new URL(request.url).searchParams.get(name);

/** A workflow's outcome as the answer: the refusal with its status, or the record (for the desk) and the rest. */
const answer = (r: { proof: Proof; url?: string } | Refused) =>
  "error" in r ? json({ error: r.error }, r.status) : json({ ...r, proof: forDesk(r.proof) });

const noGallery = () => json({ error: "No such gallery." }, 404);

/** One gallery: null when it is not there, or a JSON 500 when it is there but will not open (a rotated LEADS_KEY), logged. */
async function openProof(g: Gated, token: string): Promise<Proof | null | Response> {
  const p = await readProof(g.kv, g.s, token).catch(logged("proof open", token));
  return p === undefined ? json({ error: "That gallery cannot be opened. LEADS_KEY may have changed." }, 500) : p;
}

/** Every gallery, opened in full: the desk needs each address to match leads, and galleries are few.
    One that will not open is logged and left out, so one bad record never empties the list. */
export async function listGalleries(g: Gated, withArchived = false) {
  const all = await Promise.all(
    (await listProofs(g.kv)).map(async (x) => {
      const p = await readProof(g.kv, g.s, x.token).catch(logged("proof list", x.token));
      if (!p) return p;
      // A Checkout the client paid but never came back from locks here (one Stripe call per open checkout), as the gallery page does.
      const key = g.env.STRIPE_SECRET_KEY;
      const ok = key && p.checkout && !p.submittedAt ? await checkPaid(key, p, p.checkout) : null;
      if (ok && ok !== "down") return finalize(g.env, g.kv, g.s, p, ok);
      // Bank payments still settling are checked each time the desk opens.
      return settleTransfer(g.env, g.kv, g.s, p);
    }),
  );
  return json({
    proofs: all
      .filter((p): p is Proof => !!p && (withArchived || !p.archivedAt))
      .map((p) => ({ ...forDesk(p), url: (p.deliveredAt ? deliveryUrl : proofUrl)(publicId(p)) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  });
}

/** One gallery in full, selects included. */
export async function oneGallery(g: Gated, token: unknown) {
  if (!isToken(token)) return json({ error: "Which gallery?" }, 400);
  const p = await openProof(g, token);
  if (p instanceof Response) return p;
  if (!p) return noGallery();
  return json({ proof: forDesk(p), url: proofUrl(publicId(p)) });
}

/** A mail as it would go out, with the inline parts pointed at the site so a browser can show it.
    `kind`: "finals" the Send finals mail, "added" the new-photos mail; anything else the proof mail. */
export async function previewMail(g: Gated, token: unknown, kind?: unknown) {
  if (!isToken(token)) return json({ error: "Which gallery?" }, 400);
  const p = await openProof(g, token);
  if (p instanceof Response) return p;
  if (!p) return noGallery();
  if (kind === "finals" || kind === "added") {
    const d = p.deliveredAt ? p : { ...p, closesAt: closesAt(DELIVERY_DAYS) };
    // The same count the mail sends: an added final since removed is not news.
    const added = p.added?.filter((id) => p.finals?.some((f) => f.id === id)).length ?? 0;
    const m = deliveryMail(d, kind === "added" ? added : 0);
    return json({ html: webImages(m.html), subject: m.subject, to: p.email ?? null });
  }
  const sent = p.sentAt ? p : { ...p, closesAt: proofClosesAt(p) };
  const m = proofMail(
    sent,
    clientOrder(p.frames, p.order)
      .slice(0, 4)
      .map((f) => ({ id: f.id, bytes: new Uint8Array() })),
  );
  const { subject } = m;
  const html = webImages(m.html).replace(/cid:f-([0-9A-Za-z_-]+)/g, (_, id) => `/proof/${publicId(p)}/f/${id}`);
  return json({ html, subject, to: p.email ?? null });
}

/** The reminder for the gallery's stage as it would go out, with who gets it. */
export async function remindPreview(g: Gated, token: unknown) {
  if (!isToken(token)) return json({ error: "Which gallery?" }, 400);
  const p = await openProof(g, token);
  if (p instanceof Response) return p;
  if (!p) return noGallery();
  const r = remindState(p);
  if (!r.stage) return json({ error: "Not sent yet." }, 409);
  const m = reminderMail(p, r.stage);
  const html = webImages(m.html);
  return json({
    html,
    subject: m.subject,
    to: p.email ?? null,
    cc: p.email ? ((await copiesFor(g.kv, g.s, p.email).catch(logged("proof desk: copies"))) ?? []) : [],
    remind: r,
  });
}

/** A typed email that fails isEmail is refused, so a save never clears the stored one; a blank one still clears it. */
const badEmail = (v: unknown) => typeof v === "string" && v.trim() !== "" && !isEmail(v);

/** A new gallery. The shoot day from Lightroom (earliest capture date) names it; a plugin that sends none gets today.
    What he typed no number for follows the client (`termsFor`). `lightroom`: its form sends 10 photos at $25 on every gallery ($15 before),
    so those two from there are its untouched defaults, not numbers Julian typed. */
export async function createGallery(g: Gated, b: Record<string, unknown>, lightroom = false) {
  if (badEmail(b.email)) return json({ error: "That email does not look right." }, 400);
  const set = cleanSettings(b);
  if (lightroom && set.included === DEFAULTS.included) delete set.included;
  if (lightroom && LIGHTROOM_PRICES.includes(set.price)) delete set.price;
  const terms = await termsFor(g.kv, g.s, set.email);
  const p: Proof = {
    token: await nextProofId(g.kv, shootDay(b.day) ?? undefined),
    name: set.name ?? "Proofs",
    ...DEFAULTS,
    ...terms,
    ...set,
    ...(set.price === undefined ? { stockPrice: true } : {}),
    ...(set.included === undefined ? { stockIncluded: true } : {}),
    createdAt: new Date().toISOString(),
    frames: [],
    selects: [],
    notes: {},
    views: 0,
  };
  await writeProof(g.kv, g.s, p);
  return json({ token: p.token, url: proofUrl(p.token) }, 201);
}

/** What an archived gallery refuses until Restore: anything that would mail the client or open the link again. */
const SHUT_WHILE_ARCHIVED = new Set([
  "send",
  "deliver",
  "remind",
  "marked",
  "resend",
  "added",
  "extend",
  "reopen",
  "relink",
  "close",
  "archive",
]);
const archivedRefusal = () => json({ error: "This gallery is archived. Restore it first." }, 409);

/** One job on one gallery, by `action`: each answers the request on its own. */
const ACTIONS: Record<string, (g: Gated, p: Proof, b: Record<string, unknown>, request: Request) => Promise<Response>> = {
  /** The Lightroom plugin has the sent selects: they are back in Lightroom. Stamped once; a gallery not sent yet stays unstamped. */
  async pulled(g, p) {
    if (!p.submittedAt || p.pulledAt) return json({ pulledAt: p.pulledAt ?? null });
    const pulledAt = new Date().toISOString();
    await writeProof(g.kv, g.s, { ...p, pulledAt });
    return json({ pulledAt });
  },
  async send(g, p, b, request) {
    return answer(await sendProofs(g, p, b.subject, request.url));
  },
  async deliver(g, p, b) {
    return answer(await deliverFinals(g, p, b.subject));
  },
  async remind(g, p) {
    return answer(await sendReminder(g, p));
  },
  /** The link went out by hand: stamp it sent (delivered, when it holds finals) with no mail and the same link, so the clock and reminders run. */
  async marked(g, p) {
    if (p.deliveredAt || (p.sentAt && !p.finals?.length)) return json({ proof: forDesk(p) });
    if (!p.finals?.length && !p.frames.length) return json({ error: "Publish frames or finals from Lightroom first." }, 400);
    const now = Date.now();
    const at = new Date(now).toISOString();
    const next: Proof = p.finals?.length
      ? { ...p, deliveredAt: at, closesAt: closesAt(DELIVERY_DAYS, now) }
      : { ...p, sentAt: at, closesAt: proofClosesAt(p, now) };
    await writeProof(g.kv, g.s, next);
    return json({ proof: forDesk(next) });
  },
  /** The stage's mail again to the address on the gallery now. */
  async resend(g, p, b, request) {
    return answer(await resendMail(g, p, b.subject, request.url));
  },
  /** Mail the finals added since the delivery. */
  async added(g, p, b) {
    return answer(await mailAdded(g, p, b.subject));
  },
  /** Paid outside Stripe: `{amount, method}` in dollars. Counts toward what the client owes at Send, and lands on their lead as a hand payment. */
  async handPaid(g, p, b) {
    const amount = Math.round(Number(b.amount) * 100);
    if (!(amount > 0 && amount <= 2_000_000)) return json({ error: "Bad amount." }, 400);
    if (!(PAY_METHODS as readonly unknown[]).includes(b.method) || b.method === "Stripe")
      return json({ error: "Pick how it was paid." }, 400);
    const at = new Date().toISOString();
    const ref = `${HAND_PAY}${crypto.randomUUID().slice(0, 8)}`;
    const next: Proof = { ...p, handPaid: [...(p.handPaid ?? []), { amount, at, how: b.method as string, ref }] };
    await writeProof(g.kv, g.s, next);
    if (p.email)
      await recordLead(g.env, p.email, { event: { at, kind: "payment", ref, amount: amount / 100, note: `${b.method}, ${p.name}` } });
    return json({ proof: forDesk(next) });
  },
  /** Take one hand payment back, by its ref, here and on the lead. */
  async handUndo(g, p, b) {
    const hit = p.handPaid?.find((x) => x.ref === b.ref);
    if (!hit) return json({ error: "No such payment." }, 404);
    const rest = p.handPaid!.filter((x) => x !== hit);
    const next: Proof = { ...p, handPaid: rest.length ? rest : undefined };
    await writeProof(g.kv, g.s, next);
    // Same shape as the Leads desk's own undo (lead-patch.ts): a negative payment, so the lead's paid total drops back.
    if (p.email)
      await recordLead(g.env, p.email, {
        event: {
          at: new Date().toISOString(),
          kind: "payment",
          amount: -hit.amount / 100,
          ref: `undo:${hit.ref}`,
          note: `Undone: ${hit.how}, ${p.name}`,
        },
      });
    return json({ proof: forDesk(next) });
  },
  /** Archive: off every list but its own, the client's link shut now. `ARCHIVE_DAYS` later the daily job takes its files off R2. */
  async archive(g, p) {
    const now = new Date().toISOString();
    // The clock ends too, so a Restore brings it back closed and Extend is what opens it.
    const shut = p.closesAt && p.closesAt < now ? p.closesAt : now;
    const next: Proof = { ...p, archivedAt: now, closesAt: shut };
    await writeProof(g.kv, g.s, next);
    return json({ proof: forDesk(next) });
  },
  /** Back on the lists, still closed. Once the files are gone it stays a record. */
  async restore(g, p) {
    if (!p.archivedAt) return json({ proof: forDesk(p) });
    if (p.purgedAt) return json({ error: "Its photos are already off the server. It stays as a record." }, 409);
    const next: Proof = { ...p, archivedAt: undefined };
    await writeProof(g.kv, g.s, next);
    return json({ proof: forDesk(next) });
  },
  /** Close now: the clock ends here. Extend opens it again. */
  async close(g, p) {
    if (!p.sentAt && !p.deliveredAt) return json({ error: "A draft has no clock: Close draft removes it." }, 409);
    const now = new Date().toISOString();
    const next: Proof = { ...p, closesAt: now, closedByHand: now };
    await writeProof(g.kv, g.s, next);
    return json({ proof: forDesk(next) });
  },
  async relink(g, p) {
    return answer(await relinkProof(g, p));
  },
  /** Drop one visitor's record and its line in Leads (Julian's own test visits). */
  async forget(g, p, b) {
    const who = typeof b.email === "string" ? viewerKey(b.email) : "";
    if (!who || !p.viewers?.[who]) return json({ error: "No visit from that address." }, 404);
    const viewers = { ...p.viewers };
    delete viewers[who];
    const next: Proof = { ...p, viewers };
    await writeProof(g.kv, g.s, next);
    // Visits live in their own key (`readViews`): drop it there too, or the read would bring it back.
    await writeViews(g.kv, g.s, next);
    // The open also put a "proofs" line on their lead.
    await dropProofOpens(g.kv, g.s, who, p.token);
    return json({ proof: forDesk(next) });
  },
  /** Make lead: one guest of the gallery onto the Leads desk, with their first open and the name they gave at the gate. */
  async lead(g, p, b) {
    const who = typeof b.email === "string" ? viewerKey(b.email) : "";
    const v = who ? p.viewers?.[who] : undefined;
    if (!v) return json({ error: "No visit from that address." }, 404);
    const r = await recordLead(g.env, who, {
      event: { at: v.first, kind: "proofs", ref: p.token, note: p.deliveredAt ? `${p.name}, finals` : p.name },
      name: v.name,
    });
    if (r.status === "failed" || r.status === "skipped") return json({ error: "Leads could not be written. Try again." }, 503);
    return json({ status: r.status });
  },
  /** Unlock the selects. */
  async reopen(g, p) {
    const next: Proof = { ...p, submittedAt: undefined, pulledAt: undefined };
    await writeProof(g.kv, g.s, next);
    return json({ proof: forDesk(next) });
  },
  /** Add days to the clock. */
  async extend(g, p, b) {
    const days = Math.min(90, Math.max(1, Math.round(Number(b.days) || 7)));
    const from = Math.max(Date.now(), p.closesAt ? Date.parse(p.closesAt) : Date.now());
    const next: Proof = { ...p, closesAt: closesAt(days, from), closedByHand: undefined };
    await writeProof(g.kv, g.s, next);
    return json({ proof: forDesk(next) });
  },
};

/** `{action, token, ...}` on one gallery. */
export async function galleryAction(g: Gated, b: Record<string, unknown>, request: Request) {
  if (!isToken(b.token)) return json({ error: "Which gallery?" }, 400);
  const p = await openProof(g, b.token);
  if (p instanceof Response) return p;
  if (!p) return noGallery();
  const act = typeof b.action === "string" && Object.hasOwn(ACTIONS, b.action) ? ACTIONS[b.action] : undefined;
  if (act && p.archivedAt && SHUT_WHILE_ARCHIVED.has(b.action as string)) return archivedRefusal();
  return act ? act(g, p, b, request) : json({ error: "Unknown action." }, 400);
}

/** `{token, ...settings}`: name, email, note, included, price, days, watermark, password. `lightroom`: as on `createGallery`. */
export async function saveSettings(g: Gated, b: Record<string, unknown>, lightroom = false) {
  if (!isToken(b.token)) return json({ error: "Which gallery?" }, 400);
  const token = b.token;
  const p = await openProof(g, token);
  if (p instanceof Response) return p;
  if (!p) return noGallery();
  if (p.archivedAt) return archivedRefusal();
  if (badEmail(b.email)) return json({ error: "That email does not look right." }, 400);
  const set = cleanSettings(b);
  // Lightroom sends its untouched price ($25, or an older $15) and 10 again on every publish: neither changes a gallery (the desk can set both).
  if (lightroom && LIGHTROOM_PRICES.includes(set.price)) delete set.price;
  if (lightroom && set.included === DEFAULTS.included) delete set.included;
  // The client's address came after the gallery was made: the defaults follow their shoot, until the proofs go out.
  // The desk sends both numbers with every save: only one that moved is typed.
  const stockIncluded = p.stockIncluded && (set.included ?? p.included) === p.included ? p.stockIncluded : undefined;
  // A gallery with no mark (made before 2026-12-28, or its 10 typed) can go up from its 10, never down.
  const plainTen = !p.stockIncluded && p.included === DEFAULTS.included && (set.included ?? p.included) === DEFAULTS.included;
  const stockPrice = p.stockPrice && (set.price ?? p.price) === p.price ? p.stockPrice : undefined;
  if (!p.sentAt && set.email && set.email !== p.email && (stockIncluded || plainTen || stockPrice)) {
    const terms = await termsFor(g.kv, g.s, set.email);
    if (stockIncluded) set.included = terms.included;
    else if (plainTen) set.included = Math.max(terms.included, DEFAULTS.included);
    if (stockPrice) set.price = terms.price;
  }
  // The client's order: the desk sends every frame id, or null for shot order.
  const order = "order" in b ? cleanOrder(b.order, p.frames) : undefined;
  // Lightroom's Custom Order after each publish: published photo ids in order, kept as each frame's place.
  const placed = "positions" in b ? placeFrames(p.frames, b.positions) : undefined;
  if ("order" in b || "positions" in b) {
    if (("order" in b && order === undefined) || ("positions" in b && !placed)) return json({ error: "Bad order." }, 400);
    const lock = orderLock(p);
    if (lock) return json({ error: lock }, 409);
  }
  // The gate's password: hashed here, never stored or answered plain. An empty one takes it off.
  if (typeof b.password === "string" && b.password && (b.password.length < 4 || b.password.length > 200))
    return json({ error: "A password is 4 to 200 characters." }, 400);
  const pass = typeof b.password === "string" ? { pass: b.password ? await hashPass(b.password) : undefined } : {};
  const next: Proof = {
    ...p,
    ...set,
    stockPrice,
    stockIncluded,
    ...pass,
    ...("order" in b ? { order: order ?? undefined } : {}),
    ...(placed ? { frames: placed } : {}),
  };
  // A new preview pick redraws the card of the frame it leaves and the one it lands on.
  if ("card" in set)
    await g.r2.delete(
      [...new Set([p.card?.id, next.card?.id, p.frames[0]?.id])].filter((id): id is string => !!id).map((id) => cardKey(token, id)),
    );
  await writeProof(g.kv, g.s, next);
  return json({ proof: forDesk(next) });
}

/**
 * One frame from Lightroom (`?token&id&file&w&h`), or one final with `&final=1[&model=<label>&top=1]` (the Delivery service).
 * shortcut: read, add, write is not atomic, so the plugin uploads one frame at a time; a Durable Object if uploads ever run in parallel.
 */
export async function putFrame(g: Gated, request: Request) {
  const q = new URL(request.url).searchParams;
  const token = q.get("token"),
    id = q.get("id"),
    file = (q.get("file") ?? "").slice(0, 120);
  const w = Number(q.get("w")) || 0,
    h = Number(q.get("h")) || 0;
  // Capture time from Lightroom, Unix seconds; anything implausible is dropped, not refused.
  const t = Math.round(Number(q.get("t")));
  if (!isToken(token) || !isFrameId(id) || !file) return json({ error: "token, id and file are required." }, 400);
  if (!(request.headers.get("content-type") ?? "").startsWith("image/jpeg")) return json({ error: "Send a JPEG." }, 415);
  if (q.get("final") === "1") {
    // Full size: streamed to R2, never held in the Worker.
    const length = Number(request.headers.get("content-length"));
    if (!request.body || !(length > 0)) return json({ error: "Send the file with its length." }, 411);
    if (length > MAX_FINAL) return json({ error: "Final is over 95 MB." }, 413);
    const before = await openProof(g, token);
    if (before instanceof Response) return before;
    if (!before) return noGallery();
    if (before.archivedAt) return archivedRefusal();
    const { bytes, crc } = await storeFinal(g.env, token, id, request.body, length);
    // Read again after the upload: a long upload must not write back a record from before it.
    const p = await openProof(g, token);
    if (p instanceof Response) return p;
    if (!p) return noGallery();
    const model = q.get("model")?.trim().replace(/\s+/g, " ");
    const final = {
      id,
      file,
      w,
      h,
      bytes,
      crc,
      ...(t > 0 && t < 4e9 ? { t } : {}),
      ...(isModel(model) ? { model } : {}),
      ...(q.get("top") === "1" ? { top: true } : {}),
    };
    const finals = [...(p.finals ?? []).filter((f) => f.id !== id), final];
    // After delivery a new final waits for "Mail new photos"; a replaced one is not news.
    const fresh = p.deliveredAt && !p.finals?.some((f) => f.id === id) && !p.added?.includes(id);
    await writeProof(g.kv, g.s, { ...p, finals, ...(fresh ? { added: [...(p.added ?? []), id] } : {}) });
    return json({ ok: true, finals: finals.length, url: deliveryUrl(publicId(p)) });
  }
  const bytes = await request.arrayBuffer();
  if (!bytes.byteLength || bytes.byteLength > MAX_FRAME) return json({ error: "Frame is empty or over 8 MB." }, 413);
  const p = await openProof(g, token);
  if (p instanceof Response) return p;
  if (!p) return noGallery();
  if (p.archivedAt) return archivedRefusal();
  if (p.deliveredAt) return json({ error: "This gallery was delivered. Publish to the Delivery collection instead." }, 409);
  await g.r2.put(frameKey(token, id), bytes, { httpMetadata: { contentType: "image/jpeg" } });
  // A replaced frame is watermarked again, and its card redrawn, on the next fetch.
  await g.r2.delete(frameKeys(token, id).slice(1));
  const i = p.frames.findIndex((f) => f.id === id);
  // A replaced frame keeps its place in Lightroom's order; a new one gets its place after the publish.
  const pos = i < 0 ? undefined : p.frames[i].pos;
  const frame = { id, file, w, h, ...(t > 0 && t < 4e9 ? { t } : {}), ...(pos ? { pos } : {}) };
  const frames = i < 0 ? [...p.frames, frame] : p.frames.map((f, j) => (j === i ? frame : f));
  await writeProof(g.kv, g.s, { ...p, frames });
  return json({ ok: true, frames: frames.length, url: proofUrl(publicId(p)) });
}

/** The DELETE query: `?token` the gallery, `&id` or `&ids` (comma list) its frames, `&final=1` finals. */
export function dropQuery(request: Request) {
  const q = new URL(request.url).searchParams;
  // `ids` (comma list) drops several frames in one write: KV takes one write per
  // key per second, so Lightroom removing frames one request each hit a 429 (500).
  const ids = q.get("ids")?.split(",") ?? (q.get("id") !== null ? [q.get("id")!] : null);
  return { token: q.get("token"), ids, final: q.get("final") === "1" };
}

/** Drop finals, frames, or (no `ids`) the whole gallery. Only web previews go, never an original. */
export async function dropFiles(g: Gated, { token, ids, final }: { token: string | null; ids: string[] | null; final: boolean }) {
  if (!isToken(token)) return json({ error: "Which gallery?" }, 400);
  const p = await openProof(g, token);
  if (p instanceof Response) return p;
  if (!p) return json({ ok: true });
  if (final) {
    // Lightroom's Delivery service: finals out of the gallery. The record stays; the proof side owns it.
    if (!ids?.length || ids.length > 1000 || !ids.every(isFrameId)) return json({ error: "Bad frame id." }, 400);
    const keys = [...ids.flatMap((id) => finalKeys(token, id)), ...deliveryCardKeys(p, ids)];
    await dropKeys(g.r2, keys);
    const gone = new Set(ids);
    await writeProof(g.kv, g.s, { ...p, finals: (p.finals ?? []).filter((f) => !gone.has(f.id)) });
    return json({ ok: true });
  }
  // Unpublishing the proof collection must not take the client's finals with it.
  if (p.deliveredAt)
    return json({ error: "This gallery was delivered. Its finals stay until you remove them from the Delivery collection." }, 409);
  if (ids) {
    if (!ids.length || ids.length > 1000 || !ids.every(isFrameId)) return json({ error: "Bad frame id." }, 400);
    const keys = ids.flatMap((id) => frameKeys(token, id));
    await dropKeys(g.r2, keys);
    const gone = new Set(ids);
    const notes = { ...p.notes };
    for (const id of ids) delete notes[id];
    const order = p.order?.filter((id) => !gone.has(id));
    const next = {
      ...p,
      frames: p.frames.filter((f) => !gone.has(f.id)),
      selects: p.selects.filter((s) => !gone.has(s)),
      notes,
      order: order?.length ? order : undefined,
      // A removed cover goes back to the first frame.
      card: p.card && gone.has(p.card.id) ? undefined : p.card,
    };
    await writeProof(g.kv, g.s, next);
    // The picks so far live in the visitors' key until sent: trim them there too.
    if (!p.submittedAt) await writeViews(g.kv, g.s, next);
    return json({ ok: true });
  }
  // Finals published but not sent yet: dropping the record would orphan them in R2 and lose the delivery.
  if (p.finals?.length) return json({ error: "This gallery holds finals. Remove them from the Delivery collection first." }, 409);
  // The whole gallery: Lightroom's "delete published collection".
  const keys = p.frames.flatMap((f) => frameKeys(token, f.id));
  await dropKeys(g.r2, keys);
  if (p.link) await g.kv.delete(aliasKey(p.link));
  await g.kv.delete(proofKey(token));
  await g.kv.delete(viewsKey(token));
  return json({ ok: true });
}
