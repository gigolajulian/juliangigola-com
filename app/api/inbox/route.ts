import { SAFE_IMAGE, type Enquiry } from "@/lib/leads/enquiry";
import { inboxRows, putEnquiry, readEnquiry } from "@/lib/leads/inbox-store";
import { gate } from "@/lib/admin/gate";
import { bodyOf, json, NO_STORE } from "@/lib/http";

/* ── the inbox ───────────────────────────────────────────────────
 * The enquiries behind /admin's Inbox tab and a lead's first message:
 * - GET: the list, `?key=msg:...` one message, `?key=ref:msg:...` an image it came with.
 * - PATCH `{ key, read }`: a message read or unread.
 * - DELETE `{ key }`: a message and its images, for good.
 * The leads themselves are under /api/leads. Behind the /admin gate (`gate`, `lib/admin/gate.ts`).
 *
 * Not cached, anywhere, ever. `no-store` on every response and no
 * revalidation: this is somebody else's personal data and a shared cache is
 * the wrong place for it.
 * ─────────────────────────────────────────────────────────────── */

/** Never prerender, never cache: the answer depends on a header. */
export const dynamic = "force-dynamic";

/**
 * GET: the list, newest first.
 *
 * One `list` call and no reads: the summary each row shows travels sealed in KV's
 * metadata (`lib/leads/inbox-store.ts`). `?key=` fetches one message's body, which is
 * the only time the value itself is needed. Rows from before sealing read as they are.
 */
export async function GET(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;

  const wanted = new URL(request.url).searchParams.get("key");

  // One of the images an enquiry arrived with (`lib/leads/enquiry-action.ts`).
  if (wanted?.startsWith("ref:msg:")) {
    const got = await g.kv.getWithMetadata<{ type?: string }>(wanted, "arrayBuffer");
    if (got.value === null) return json({ error: "Gone." }, 404);
    // Anything stored before the check, or not a plain picture, goes out
    // as a download that cannot run (`SAFE_IMAGE`, lib/leads/enquiry.ts).
    const type = got.metadata?.type ?? "image/jpeg";
    const safe = SAFE_IMAGE.test(type);
    return new Response(got.value, {
      headers: {
        ...NO_STORE,
        "content-type": safe ? type : "application/octet-stream",
        "x-content-type-options": "nosniff",
        ...(safe ? {} : { "content-disposition": "attachment" }),
      },
    });
  }

  if (wanted) {
    if (!wanted.startsWith("msg:")) return json({ error: "Unknown." }, 400);
    const enquiry = await readEnquiry(g.kv, g.s, wanted).catch(() => "bad" as const);
    if (enquiry === null) return json({ error: "Gone." }, 404);
    if (enquiry === "bad") return json({ error: "Unreadable." }, 500);
    return json({ enquiry });
  }

  // Keys sort oldest first because the timestamp leads them, so a single
  // page of 400 kept the oldest and dropped the newest: read every page,
  // then the inbox reads the other way round.
  const rows = (await inboxRows(g.kv, g.s)).reverse();

  return json({ rows });
}

/** PATCH `{ key: "msg:...", read }`: an enquiry read or unread. */
export async function PATCH(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;

  const given = await bodyOf(request);
  if (!given) return json({ error: "Not JSON." }, 400);
  const key = typeof given.key === "string" ? given.key : "";
  const read = given.read;
  if (!key.startsWith("msg:") || typeof read !== "boolean") return json({ error: "Unknown." }, 400);

  // Written back sealed, so the box is needed even for a row from before sealing (which this seals).
  if (!g.s) return json({ error: "LEADS_KEY is not set, so the inbox cannot be changed." }, 503);
  const was = await readEnquiry(g.kv, g.s, key).catch(() => "bad" as const);
  if (was === null) return json({ error: "Gone." }, 404);
  // Unreadable stays as it is: a put of `{ read }` alone would wipe the enquiry.
  if (was === "bad") return json({ error: "Unreadable." }, 500);

  const next: Enquiry = { ...was, read };
  // Written back with its metadata, because a put without it drops what the
  // list reads: the row would go blank while the message stayed perfectly
  // intact, which is a confusing way to lose an enquiry.
  await putEnquiry(g.kv, g.s, key, next);
  return json({ ok: true });
}

/**
 * DELETE: remove one, for good.
 *
 * No bin and no undo, unlike a project in /admin. A project is work that took
 * a day to make and the files are ours; an enquiry is a message that has been
 * read and answered, and keeping somebody's name and email after it has been
 * dealt with is the wrong default. Answered then deleted is the intended
 * shape of this inbox.
 */
export async function DELETE(request: Request) {
  const g = await gate(request);
  if (g.error) return g.error;

  const given = await bodyOf(request);
  if (!given) return json({ error: "Not JSON." }, 400);
  const key = typeof given.key === "string" ? given.key : "";
  if (!key.startsWith("msg:")) return json({ error: "Unknown." }, 400);

  await g.kv.delete(key);
  // And the images it arrived with.
  const refs = await g.kv.list({ prefix: `ref:${key}:` });
  await Promise.all(refs.keys.map((k: { name: string }) => g.kv.delete(k.name)));
  return json({ ok: true });
}
