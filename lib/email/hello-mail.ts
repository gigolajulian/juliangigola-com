/* Mail to hello@ from the site: deposits, proofs, booking changes. */

const MAIL_TO = "hello@juliangigola.com";
const MAIL_FROM = "enquiries@notifications.juliangigola.com";

// Bytes, never a base64 string: `send()` mails a string as-is, so the picture arrives as text.
export type Attachment = { content: ArrayBuffer; filename: string; type: string; disposition: "attachment" };

type Who = { name: string; email: string };

/* Alerts never put the client in Reply-To: a reply from Gmail then sent them the alert, quoted, with its source,
   pages read and admin link (seen 2026-12-09). Instead the alert opens with a mailto that starts a
   fresh mail to them from hello@, nothing quoted. Plain text: the URL on its own line so Gmail links it. */
export const replyLines = (who: Who, re: string) => [
  `Reply to ${who.name.trim().split(/\s+/)[0] || who.email}:`,
  `mailto:${who.email}?subject=${encodeURIComponent(re)}`,
];

/** True once hello@ has it. `who` is the client it is about, `re` the subject a reply to them starts with. Reply-To is hello@ itself. */
export async function alertHello(
  email: CloudflareEnv["EMAIL"] | undefined,
  subject: string,
  lines: string[],
  { who, re = "Your session", attachments = [] }: { who?: Who; re?: string; attachments?: Attachment[] } = {},
): Promise<boolean> {
  if (!email) return false;
  try {
    await email.send({
      to: MAIL_TO,
      from: { name: "Julian Gigola website", email: MAIL_FROM },
      subject,
      text: [...(who?.email ? [...replyLines(who, re), ""] : []), ...lines, "", "Inbox: https://juliangigola.com/admin"].join("\n"),
      replyTo: MAIL_TO,
      ...(attachments.length ? { attachments } : {}),
    });
    return true;
  } catch (e) {
    // The error only: its heading can name the client.
    console.error("hello mail", String(e));
    // Images can push a mail past the size limit: the mail matters more, so it goes again without them.
    if (attachments.length)
      return alertHello(
        email,
        subject,
        [...lines, "", `${attachments.length} reference image(s) were too large to attach. Ask the client to email them.`],
        { who, re },
      );
    return false;
  }
}
