import { describe, expect, it } from "vitest";
import { FakeEmail } from "../../backend/fakes";
import { cancelledSubject, confirmMail, confirmOf, sendCancelled, sendConfirm, timeRange, type Confirm } from "@/lib/booking/confirm";
import { depositPaid, type BookingRecord } from "@/lib/booking/engine";
import { SIG_DARK, SIG_HTML, SIG_TEXT } from "@/lib/email/email-signature";

/* The client's "You’re in." mail and the cancel note (`lib/booking/confirm.ts`),
   signed with Julian's one signature (`lib/email/email-signature.ts`). */

const base: Confirm = {
  name: "Ana Lee",
  email: "ana@example.com",
  session: "Portraits",
  start: "2026-11-21T18:00:00Z",
  end: "2026-11-21T19:00:00Z",
  uid: "abcdef1234567890",
  manage: { reschedule: "https://juliangigola.com/booking/t?do=reschedule", cancel: "https://juliangigola.com/booking/t?do=cancel" },
};

describe("timeRange", () => {
  it("writes Julian's time with the range spelled out", () => {
    expect(timeRange(base.start, base.end)).toBe("Sat, Nov 21, 10:00 to 11:00 AM PST");
    expect(timeRange(base.start)).toBe("Sat, Nov 21, 10:00 AM PST");
  });
});

describe("confirmMail", () => {
  it("subjects and leads a booking, with the length and a short booking ref", () => {
    const m = confirmMail(base);
    expect(m.subject).toBe("Booked: Portraits, Sat, Nov 21, 10:00 to 11:00 AM PST");
    expect(m.text).toContain("You’re in.");
    expect(m.text).toContain("Thanks, Ana.");
    expect(m.text).toContain("Your portrait session is booked.");
    expect(confirmMail({ ...base, session: "Headshots", kind: "reminder" }).text).toContain("your headshot session is tomorrow");
    expect(confirmMail({ ...base, session: "Graduation photos" }).text).toContain("Your graduation session is booked.");
    expect(m.text).toContain("When: Sat, Nov 21, 10:00 to 11:00 AM PST, 60 minutes");
    expect(m.text).toContain("Booking: abcdef12");
    expect(m.text).toContain("https://juliangigola.com/booking/t?do=reschedule");
    expect(m.html).not.toContain("<img");
    expect(m.html.match(/>Julian Gigola</g), "the name, in the signature only").toHaveLength(1);
  });

  it("escapes what the client typed", () => {
    const m = confirmMail({ ...base, where: "<script>x</script>" });
    expect(m.html).not.toContain("<script>x");
    expect(m.html).toContain("&#60;script&#62;");
  });

  it("leaves the links out while the site's own have no secret", () => {
    const m = confirmMail({ ...base, manage: null });
    expect(m.text).not.toContain("Reschedule:");
    expect(m.html).not.toContain(">Reschedule<");
  });

  it("writes the heads-up: the early refund's deadline, 48 hours before the time it is judged by", () => {
    const deposit = { ref: "pi_1234567890abc", at: "2026-11-01T18:00:00Z" };
    const fee = confirmMail({ ...base, kind: "headsup", deposit: { ...deposit, fee: 10 } });
    expect(fee.subject).toMatch(/^Coming up: Portraits, /);
    // The session is Sat, Nov 21, 10:00 AM PST: the deadline is Thu, Nov 19, 10:00 AM.
    expect(fee.text).toContain("Until Thu, Nov 19, 10:00 AM PST you can cancel for 90% back.");
    expect(confirmMail({ ...base, kind: "headsup", deposit }).text).toContain("you can cancel for a full refund.");
    // Moved out from an earlier first time: judged by that one.
    expect(confirmMail({ ...base, kind: "headsup", firstStart: "2026-11-20T18:00:00Z", deposit }).text).toContain(
      "Until Wed, Nov 18, 10:00 AM PST",
    );
  });

  it("words a mini's heads-up and moved-booking notes as a payment, a mini session", () => {
    const deposit = { ref: "pi_1234567890abc", at: "2026-11-01T18:00:00Z" };
    const full = { ...base, full: true, deposit: { ...deposit, fee: 10 } };
    const soon = confirmMail({ ...full, kind: "headsup" }).text;
    expect(soon).toContain("your mini session is on");
    expect(confirmMail({ ...full, firstStart: "2026-11-20T18:00:00Z", moves: 1 }).text).toContain("The payment moved with the new time.");
    expect(confirmMail(full).text).toContain(
      "Refundable up to 7 days before. After that, move your time once or send someone in your place.",
    );
    for (const t of [soon, confirmMail(full).text, confirmMail({ ...full, kind: "reminder" }).text])
      expect(t).not.toMatch(/deposit|balance/i);
    // A normal session keeps its words.
    expect(confirmMail({ ...base, kind: "headsup", deposit }).text).toContain("your");
    expect(confirmMail({ ...base, deposit }).text).toContain("the deposit moves with it.");
  });

  it("says a video call's link follows when none was made, and that the studio address comes separately", () => {
    const call = { ...base, call: true, where: undefined };
    expect(confirmMail({ ...call, via: "Video" }).text).toContain("I’ll email you the video link before the call.");
    expect(confirmMail({ ...call, via: "Phone" }).text).toContain("I’ll call you then.");
    const address = "I send the studio address myself, separately from this email.";
    expect(confirmMail({ ...base, where: "Studio" }).text).toContain(address);
    expect(confirmMail({ ...base, where: "Palo Alto" }).text).not.toContain(address);
  });

  it("writes the reminder and the deposit receipt", () => {
    const m = confirmMail({
      ...base,
      kind: "reminder",
      deposit: { ref: "pi_1234567890abc", at: "2026-11-01T18:00:00Z", card: "Visa 4242" },
    });
    expect(m.subject).toBe("Tomorrow: Portraits, 10:00 AM");
    expect(m.text).toContain("See you tomorrow.");
    expect(m.text).toContain("Ref: pi_12345678");
    expect(m.text).toContain("under 24 hours now");
  });

  it("says the code comes back for a gift booking, and shows a Gift code row instead of Card and Ref", () => {
    const deposit = { ref: "gift:JG-ABCD-EFGH:1", gift: "JG-ABCD-EFGH", at: "2026-11-01T18:00:00Z", amount: 250, fee: 10 };
    const bad = /\u2014|!|back to your card|Card:|Ref:|\d\d% back|70%|refund/i;
    const booked = confirmMail({ ...base, deposit }).text;
    expect(booked).toContain("Gift code: JG-ABCD-EFGH");
    expect(booked).toContain(
      "Paid with gift code JG-ABCD-EFGH. The balance is due after the shoot. Cancel 24 hours or more before and I restore the code. Under 24 hours it is used.",
    );
    expect(booked).toContain("the code moves with it.");
    const soon = confirmMail({ ...base, kind: "headsup", deposit }).text;
    expect(soon).toContain("Cancel 24 hours or more before and I restore the code. Under 24 hours it is used.");
    const remind = confirmMail({ ...base, kind: "reminder", deposit }).text;
    expect(remind).toContain("a cancellation does not restore the code.");
    const moved = confirmMail({ ...base, firstStart: "2026-11-20T18:00:00Z", deposit }).text;
    expect(moved).toContain("The code moved with the new date.");
    for (const t of [booked, soon, remind, moved]) expect(t).not.toMatch(bad);
  });

  it("says a full gift paid the whole session: Paid in full, nothing due on the day", () => {
    const deposit = {
      ref: "gift:JG-ABCD-EFGH:1",
      gift: "JG-ABCD-EFGH",
      at: "2026-11-01T18:00:00Z",
      amount: 650,
      fee: 10,
      paidInFull: true as const,
    };
    const m = confirmMail({ ...base, deposit });
    expect(m.text).toContain("Paid in full: $650.00");
    expect(m.text).toContain("Gift code: JG-ABCD-EFGH");
    expect(m.text).toContain(
      "Paid with gift code JG-ABCD-EFGH, in full. Nothing is due on the day. Cancel 24 hours or more before and I restore the code. Under 24 hours it is used.",
    );
    expect(m.text).not.toMatch(/balance is due|Deposit paid|\u2014|!|refund/i);
    expect(m.html).toContain("Paid in full");
    expect(confirmMail({ ...base, kind: "reminder", deposit }).text).toContain("Nothing is due on the day. It is under 24 hours now");
  });

  it("carries Julian's signature in both parts and its dark rules", () => {
    const m = confirmMail(base);
    expect(m.html).toContain(SIG_HTML);
    expect(m.html).toContain(SIG_DARK);
    expect(m.text.endsWith(SIG_TEXT)).toBe(true);
    expect(SIG_TEXT).toContain("hello@juliangigola.com");
  });
});

describe("sendConfirm", () => {
  it("sends nothing without a mailer or an address", async () => {
    expect(await sendConfirm(undefined, base)).toBe(null);
    expect(await sendConfirm(new FakeEmail() as never, { ...base, email: "" })).toBe(null);
  });

  it("sends from book@ to the client", async () => {
    const mail = new FakeEmail();
    expect(await sendConfirm(mail as never, base)).toBe(confirmMail(base).subject);
    expect(mail.sent[0]).toMatchObject({
      to: { email: "ana@example.com" },
      from: { email: "book@juliangigola.com" },
      replyTo: "hello@juliangigola.com",
    });
  });

  it("tries once more when the first send fails", async () => {
    const sent: Record<string, unknown>[] = [];
    const mailer = {
      send: async (m: Record<string, unknown>) => {
        sent.push(m);
        if (sent.length === 1) throw new Error("mail is down");
      },
    };
    expect(await sendConfirm(mailer as never, base)).toBe(confirmMail(base).subject);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
  });

  it("answers false when the mail cannot go at all", async () => {
    const mail = new FakeEmail();
    mail.broken = true;
    expect(await sendConfirm(mail as never, base)).toBe(null);
  });
});

describe("sendCancelled", () => {
  it("says what happened to the deposit", async () => {
    const mail = new FakeEmail();
    expect(await sendCancelled(mail as never, base, { refund: "kept", usd: 100, back: 70 })).toBe(true);
    expect(mail.sent[0].subject).toBe(cancelledSubject(base));
    expect(mail.sent[0].text).toContain("Hi Ana,");
    expect(mail.sent[0].text).toContain("is not refunded");
  });

  it("says payment, not deposit, for a mini on every refund line, and keeps deposit for a session", async () => {
    for (const refund of ["refunded", "early", "mine", "part", "kept"] as const) {
      const mini = new FakeEmail();
      await sendCancelled(mini as never, { ...base, full: true }, { refund, usd: 150, back: 105 });
      expect(mini.sent[0].text, refund).toContain("$150 payment");
      expect(mini.sent[0].text, refund).not.toMatch(/deposit/i);
      expect(mini.sent[0].text, refund).toContain("Your mini session on");
      const plain = new FakeEmail();
      await sendCancelled(plain as never, base, { refund, usd: 150, back: 105 });
      expect(plain.sent[0].text, refund).toContain("$150 deposit");
    }
  });

  it("says what became of a gift code, never a card refund", async () => {
    const g = { code: "JG-ABCD-EFGH", cents: 25000, expires: "2027-11-11T20:00:00Z", mine: false, sessionType: "portraits" };
    const say = async (state: "restored" | "expired" | "kept" | "late", mine = false) => {
      const mail = new FakeEmail();
      await sendCancelled(mail as never, base, { refund: "gift", usd: 0, back: 0, gift: { ...g, state, mine } });
      return mail.sent[0].text;
    };
    const restored = await say("restored");
    expect(restored).toContain(
      "Your gift code was restored, not refunded to a card. Code: JG-ABCD-EFGH, worth $250, good until November 11, 2027. It works for a portrait session at juliangigola.com/book.",
    );
    expect(await say("restored", true)).toContain(
      "I had to cancel this one, and I\u2019m sorry for the change. Your gift code was restored",
    );
    expect(await say("expired")).toContain(
      "I restored your gift code JG-ABCD-EFGH, but it expired on November 11, 2027, so it can no longer be used.",
    );
    expect(await say("kept")).toContain("so your gift code JG-ABCD-EFGH was used and is not restored.");
    expect(await say("late")).toContain("I\u2019ll restore it by hand and email you.");
    for (const state of ["restored", "expired", "kept", "late"] as const)
      expect(await say(state)).not.toMatch(/\u2014|!|deposit is refunded/);
  });

  it("leaves no empty line pairs when there is no deposit", async () => {
    const mail = new FakeEmail();
    await sendCancelled(mail as never, base, { refund: "none", usd: 0, back: 0 });
    expect(mail.sent[0].text).not.toMatch(/\n\n\n/);
  });
});

describe("confirmOf", () => {
  const rec: BookingRecord = {
    id: "abcdef1234567890",
    eventId: "ev",
    slug: "portraits",
    session: "Portraits",
    start: "2026-11-21T18:00:00Z",
    end: "2026-11-21T19:00:00Z",
    firstStart: "2026-11-21T18:00:00Z",
    timeZone: "America/Los_Angeles",
    name: "Ana Lee",
    email: "ana@example.com",
    where: "Studio",
    at: "2026-11-10T00:00:00Z",
  };
  const manage = base.manage;
  // The literal the booking route and the reminder cron built before `confirmOf`.
  const old = (r: BookingRecord): Confirm => ({
    name: r.name,
    email: r.email,
    session: r.session,
    call: r.call,
    start: r.start,
    end: r.end,
    where: r.where,
    uid: r.id,
    manage,
    firstStart: r.firstStart,
    ...(r.intent ? { deposit: { ref: r.intent, at: r.at, amount: depositPaid(r), fee: r.fee } } : {}),
  });
  const same = (a: Confirm, b: Confirm) => {
    const [x, y] = [confirmMail(a), confirmMail(b)];
    expect([y.subject, y.html, y.text]).toEqual([x.subject, x.html, x.text]);
  };

  it("mails a call booking as /api/book did", () => {
    const call = { ...rec, slug: "call", session: "Wedding call", call: true, where: "https://meet.google.com/x" };
    same(
      {
        name: call.name,
        email: call.email,
        session: call.session,
        call: true,
        start: call.start,
        end: call.end,
        where: call.where,
        uid: call.id,
        manage,
      },
      { ...confirmOf(call, manage), call: true },
    );
  });

  it("mails a deposit booking, its reminder and a reschedule as before", () => {
    const paid = { ...rec, intent: "pi_123456789012", deposit: 150, fee: 10 };
    same(old(paid), confirmOf(paid, manage));
    same({ kind: "reminder", ...old(paid) }, { kind: "reminder", ...confirmOf(paid, manage) });
    const moved = { ...paid, start: "2026-11-23T18:00:00Z", end: "2026-11-23T19:00:00Z", moves: 1 };
    same(old(moved), confirmOf(moved, manage));
    expect(confirmMail(confirmOf(moved, manage)).text).toContain("The deposit moved with the new date.");
  });
});
