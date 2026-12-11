import { describe, expect, it } from "vitest";
import { BOOK_INBOX, clientReplyTo, realFrom, viaBookGroup } from "@/lib/email/client-mail";
import { skipMail } from "@/lib/leads/reply/sort";
import { mailChanges, type Msg } from "@/lib/leads/sync/gmail-sync";

const hs = (o: Record<string, string>) => Object.entries(o).map(([name, value]) => ({ name, value }));
const get = (o: Record<string, string>) => (n: string) => hs(o).find((x) => x.name.toLowerCase() === n)?.value ?? "";
const LIST = "Bookings <book.juliangigola.com>";

describe("client Reply-To", () => {
  it("ships off: replies still go to hello@", () => {
    expect(BOOK_INBOX).toBe(false);
    expect(clientReplyTo()).toBe("hello@juliangigola.com");
  });
  it("on, replies go to the book@ Group", () => expect(clientReplyTo(true)).toBe("book@juliangigola.com"));
});

describe("mail passed on by the book@ Group", () => {
  it("knows the Group by its List-Id", () => {
    expect(viaBookGroup(get({ "List-Id": LIST }))).toBe(true);
    expect(viaBookGroup(get({ "List-Id": "<book.juliangigola.com>" }))).toBe(true);
    expect(viaBookGroup(get({ "List-Id": "<news.example.com>" }))).toBe(false);
    expect(viaBookGroup(get({}))).toBe(false);
  });

  it("reads a DMARC-rewritten From as the client", () => {
    const h = get({
      From: "'Ana Ruiz' via Bookings <book@juliangigola.com>",
      "X-Original-Sender": "ana@yahoo.com",
      "Reply-To": "Ana Ruiz <ana@yahoo.com>",
      "List-Id": LIST,
    });
    expect(realFrom(h)).toBe('"Ana Ruiz" <ana@yahoo.com>');
  });

  it("falls back to Reply-To, and keeps From when the Group left it alone", () => {
    expect(realFrom(get({ From: "book@juliangigola.com", "Reply-To": "ana@yahoo.com", "List-Id": LIST }))).toBe("ana@yahoo.com");
    expect(realFrom(get({ From: "Ana <ana@gmail.com>", "List-Id": LIST }))).toBe("Ana <ana@gmail.com>");
  });

  it("never turns the site's own mail into a client's", () => {
    // A site alert: from book@ with Reply-To hello@, no Group List-Id.
    expect(realFrom(get({ From: "Julian Gigola website <book@juliangigola.com>", "Reply-To": "hello@juliangigola.com" }))).toContain(
      "book@juliangigola.com",
    );
    // Through the Group but pointing back at hello@: still not a client.
    expect(realFrom(get({ From: "book@juliangigola.com", "Reply-To": "hello@juliangigola.com", "List-Id": LIST }))).toBe(
      "book@juliangigola.com",
    );
  });

  it("the reply desk keeps Group mail but still skips newsletters and no-reply senders", () => {
    const group = {
      From: "Ana <ana@gmail.com>",
      "List-Id": LIST,
      "List-Unsubscribe": "<mailto:x>",
      Precedence: "list",
      Subject: "Re: portraits",
    };
    expect(skipMail(hs(group))).toBe(false);
    expect(skipMail(hs({ ...group, "List-Id": "<news.example.com>" }))).toBe(true);
    expect(skipMail(hs({ ...group, From: "no-reply@stripe.com" }))).toBe(true);
    expect(skipMail(hs({ ...group, "Auto-Submitted": "auto-replied" }))).toBe(true);
  });

  it("puts a rewritten client mail on the client's lead", () => {
    const m: Msg = {
      id: "g1",
      labelIds: ["INBOX", "Label_booking"],
      internalDate: "1765400000000",
      payload: {
        headers: hs({
          From: "'Ana Ruiz' via Bookings <book@juliangigola.com>",
          "Reply-To": "ana@yahoo.com",
          "List-Id": LIST,
          To: "book@juliangigola.com",
          Subject: "Re: Booked",
        }),
      },
    };
    const [{ email, c }] = mailChanges(m);
    expect(email).toBe("ana@yahoo.com");
    expect(c).toMatchObject({ name: "Ana Ruiz", event: { kind: "wrote" } });
  });
});
