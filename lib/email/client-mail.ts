/* ── who client mail is from, and where replies go ────────────────
 * Every site mail to a client (booking confirmations, "got your note",
 * proofs, contracts) goes out from book@ through CLIENT_EMAIL.
 * Replies go to hello@ until book@ is a Google Group with a collaborative
 * inbox (Julian, 2026-12-10: "1 yes, 2a"). Flip BOOK_INBOX in its own PR once
 * the Group exists and a test mail lands in its queue; one constant keeps the
 * site and the booking Worker in step.
 * hello@ stays a Group member with every mail delivered, under a "Booking"
 * label, so the reply desk still sees booking replies: `viaBookGroup` and
 * `realFrom` read them as the client's mail, not as mail from book@.
 * ─────────────────────────────────────────────────────────────── */

export const BOOK = "book@juliangigola.com";
export const HELLO = "hello@juliangigola.com";
export const CLIENT_FROM = { name: "Julian Gigola", email: BOOK };

/** Off until the book@ Group exists: replies to client mail then land in its queue. */
export const BOOK_INBOX = false;
export const clientReplyTo = (on = BOOK_INBOX) => (on ? BOOK : HELLO);

type Header = (lowercaseName: string) => string;
const ADDRESS = /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/;

/** Mail the book@ Group passed on to hello@: Google Groups stamps its List-Id. */
export const viaBookGroup = (h: Header) => /(^|[<\s])book\.juliangigola\.com>?$/i.test(h("list-id").trim());

/**
 * The From line to read a mail by. Groups rewrites From to book@ ("Ana via Bookings")
 * for senders whose domain has a strict DMARC policy, keeping the real address in
 * X-Original-Sender and Reply-To. Any other mail: its own From.
 */
export function realFrom(h: Header): string {
  const from = h("from");
  if (!viaBookGroup(h) || ADDRESS.exec(from)?.[0].toLowerCase() !== BOOK) return from;
  const real = (ADDRESS.exec(h("x-original-sender")) ?? ADDRESS.exec(h("reply-to")))?.[0];
  if (!real || /@juliangigola\.com$/i.test(real)) return from;
  const name = from
    .replace(/<[^>]*>/, "")
    .replace(/\s+via\s+.*$/i, "")
    .replace(/['"]/g, "")
    .trim();
  return name && !name.includes("@") ? `"${name}" <${real}>` : real;
}
