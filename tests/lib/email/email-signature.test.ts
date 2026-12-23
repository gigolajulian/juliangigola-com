import { expect, it } from "vitest";
import { SIG_DARK, SIG_HTML, SIG_TEXT } from "@/lib/email/email-signature";
import { PLAIN_SIGNATURE, SIGNATURE_FALLBACK } from "@/lib/leads/mail/html";

it("the site's mail signs off with the same signature as his Gmail", () => {
  expect(SIG_HTML.replace(/ class="[^"]*"/g, "")).toBe(`<br>${SIGNATURE_FALLBACK}`);
  expect(SIG_TEXT).toBe(`\n${PLAIN_SIGNATURE}`);
});

it("every color in it has one for a dark mail app", () => {
  const classes = new Set(SIG_HTML.match(/(?<=class=")[^"]+/g));
  for (const c of classes) expect(SIG_DARK).toContain(`.${c}{`);
  for (const tag of SIG_HTML.match(/<[^>]*color:#[^>]*>|<[^>]*solid #[^>]*>/g)!) expect(tag).toContain("class=");
});
