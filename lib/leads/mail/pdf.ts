import { googleApi } from "@/lib/google";
import { cleanFile, GMAIL, type MailFile } from "./build";

/* ── the PDF on a Gmail draft or a sent mail ─────────────────────
 * A paper's mail always carries its PDF: an update keeps the one that is there (`saveDraft`), and the send route asks for it
 * before a paper goes out.
 * ─────────────────────────────────────────────────────────────── */

type Part = { filename?: string; mimeType?: string; body?: { attachmentId?: string; data?: string }; parts?: Part[] };
type Message = { id: string; payload?: Part };

const PART = "filename,mimeType,body(attachmentId,data)";
const PARTS = `payload(${PART},parts(${PART},parts(${PART},parts(${PART}))))`;

const isPdf = (p: Part) => !!p.filename && (p.mimeType === "application/pdf" || /\.pdf$/i.test(p.filename));
const pdfIn = (p?: Part): Part | undefined => (!p || isPdf(p) ? p : p.parts?.map(pdfIn).find(Boolean));

const draftMail = (secret: string | undefined, draftId: string) =>
  googleApi<{ message: Message }>(secret, `${GMAIL}/drafts/${encodeURIComponent(draftId)}?format=full&fields=id,message(id,${PARTS})`).then((d) => d.message);

/** Whether a draft carries a PDF, and in which version of it. */
export async function draftPdf(secret: string | undefined, draftId: string): Promise<{ messageId: string; pdf: boolean }> {
  const m = await draftMail(secret, draftId);
  return { messageId: m.id, pdf: !!pdfIn(m.payload) };
}
/** Whether a sent mail carried a PDF; undefined when Gmail's answer does not say. */
export async function sentPdf(secret: string | undefined, id: string): Promise<boolean | undefined> {
  const { payload } = await googleApi<Message>(secret, `${GMAIL}/messages/${encodeURIComponent(id)}?format=full&fields=id,${PARTS}`);
  return payload?.mimeType ? !!pdfIn(payload) : undefined;
}

/** The PDF on a draft, to put on its next version. Throws when there is one and it cannot be kept, so a save never drops it.
    shortcut: the first PDF only, a mail built here holds one file; more once a mail can. */
export async function keptPdf(secret: string | undefined, draftId: string): Promise<MailFile | undefined> {
  const m = await draftMail(secret, draftId);
  const p = pdfIn(m.payload);
  if (!p) return undefined;
  const { attachmentId, data } = p.body ?? {};
  const url64 = attachmentId
    ? (await googleApi<{ data?: string }>(secret, `${GMAIL}/messages/${encodeURIComponent(m.id)}/attachments/${encodeURIComponent(attachmentId)}`)).data
    : data;
  const b64 = (url64 ?? "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  const file = cleanFile({ name: p.filename, data: b64.padEnd(Math.ceil(b64.length / 4) * 4, "=") });
  if (!file) throw new Error("The PDF on this draft could not be kept, so nothing was saved. Change it in Gmail.");
  return file;
}
