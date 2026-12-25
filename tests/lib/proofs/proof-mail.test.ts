import { describe, expect, it, vi } from "vitest";
import {
  alertLines,
  contractMail,
  deliveryMail,
  proofMail,
  proofUrl,
  receiptMail,
  reminderMail,
  sendClient,
  signedMail,
  webImages,
} from "@/lib/proofs/proof-mail";
import type { Proof } from "@/lib/proofs/proof-model";

/* The proof mails: what the client and Julian read, and the send that
   falls back to a plain copy when the inline frames are refused. */

const proof = (over: Partial<Proof> = {}): Proof => ({
  token: "tok123",
  name: "Nov 1 portraits",
  email: "kai@x.co",
  included: 10,
  price: 25,
  days: 14,
  createdAt: "2026-11-01T00:00:00Z",
  frames: [
    { id: "a", file: "A.jpg", w: 1, h: 1 },
    { id: "b", file: "B.jpg", w: 1, h: 1 },
    { id: "c", file: "C.jpg", w: 1, h: 1 },
  ],
  selects: [],
  notes: {},
  views: 0,
  ...over,
});

describe("proofMail", () => {
  it("links the gallery, counts the frames and escapes the note", () => {
    const m = proofMail(proof({ note: "<script>x</script>", closesAt: "2026-11-20T20:00:00Z" }), [{ id: "a", bytes: new Uint8Array([1]) }]);
    expect(proofUrl("tok123")).toBe("https://juliangigola.com/proof/tok123");
    expect(m.text).toContain("All 3 frames are up. Select the ten you want");
    expect(m.text).toContain("Open until: Fri, Nov 20");
    expect(m.text).toContain("Open proofs: https://juliangigola.com/proof/tok123");
    expect(m.html).not.toContain("<script>x");
    expect(m.attachments.map((a) => a.contentId)).toEqual(["f-a"]);
  });
});

describe("the name", () => {
  it("shows once, in the signature, on every client mail", () => {
    const c = { id: "c1", to: { name: "Ana Reyes" }, text: "The terms." };
    const signed = { name: "Ana Reyes", at: "2026-11-20T20:00:00.000Z", hash: "abc", email: "ana@x.co" };
    for (const m of [
      proofMail(proof(), []),
      deliveryMail(proof()),
      reminderMail(proof(), "proofs"),
      receiptMail(proof({ selects: ["a"] })),
      contractMail(c),
      signedMail({ ...c, signed }),
    ]) {
      expect(m.html, m.subject).not.toContain('alt="Julian Gigola"');
      expect(m.html.match(/>Julian Gigola</g), m.subject).toHaveLength(1);
    }
  });
});

describe("the button", () => {
  it("sits on the right in every client mail that has one", () => {
    const c = { id: "c1", to: { name: "Ana Reyes" }, text: "The terms." };
    for (const m of [proofMail(proof(), []), deliveryMail(proof()), deliveryMail(proof(), 2), reminderMail(proof(), "proofs"), reminderMail(proof(), "finals"), contractMail(c)])
      expect(m.html, m.subject).toMatch(/<td align="right" style="text-align:right;[^>]*><a href="https:[^>]*class="mono cta"/);
  });
});

describe("contractMail", () => {
  const text =
    "Agreement\n\nType of services: Portrait <session>\nDate, time and location: Saturday, January 16, 2027, Baker Beach\n\nTotal payment: $650\nDeposit: $150";
  const mail = (t: string) => contractMail({ id: "abc", to: { name: "Ana Reyes" }, text: t });

  it("greets by first name and states the shoot as the contract does", () => {
    const m = mail(text);
    expect(m.text).toContain("Hi Ana,\n\nThank you for booking with me.");
    expect(m.text).toContain("Shoot: Portrait <session>\nWhen and where: Saturday, January 16, 2027, Baker Beach\nTotal: $650\n");
    expect(m.text).toContain("Read and sign: https://juliangigola.com/contract/abc");
    expect(m.html).toMatch(/<td align="right"[^>]*><a href="https:\/\/juliangigola\.com\/contract\/abc"/); // mail apps keep the attribute
    expect(m.html).not.toContain("<session>");
    expect(m.html).toContain('href="https://juliangigola.com/contract/abc"');
  });
  it("drops a row whose line is empty or gone, and never reads the next line for it", () => {
    const m = mail(text.replace("Portrait <session>", "").replace(/Total payment.*\n/, ""));
    expect(m.text).not.toContain("Shoot:");
    expect(m.text).not.toContain("Total:");
    expect(m.text).toContain("When and where: Saturday");
    expect(mail("My own terms.").text).toContain("when you're ready.\n\nRead and sign:");
  });
  it("sends the headline inline, and links it when inline parts are refused", async () => {
    const m = mail(text);
    expect(m.attachments.map((a) => a.contentId)).toEqual(["contract-ink", "contract-w"]);
    for (const a of m.attachments) expect(m.html).toContain(`cid:${a.contentId}`);
    expect(webImages(m.html, "https://x.co")).toContain('src="https://x.co/email-contract-ink.png"');
    expect(webImages(m.html)).not.toContain("cid:");
  });
});

describe("receiptMail", () => {
  it("lists the selects by proof number, never the Lightroom names, and what was paid", () => {
    const m = receiptMail(proof({ selects: ["b", "a"], notes: { b: "brighter" }, paid: { session: "cs_test_1", amount: 2550, at: "" } }));
    expect(m.text).toContain("I have your 2 frames and your notes.");
    expect(m.text).toContain("Paid: $25.50");
    expect(m.text).toContain("001\n002");
    expect(m.text).not.toContain(".jpg");
  });

  it("numbers the selects by Julian's order when he set one, as the gallery showed them", () => {
    // c is first in his order, so it is proof 001 in the receipt.
    expect(receiptMail(proof({ selects: ["c", "a"], order: ["c", "a", "b"] })).text).toContain("001\n002");
    expect(receiptMail(proof({ selects: ["a"], order: ["b", "c", "a"] })).text).toContain("003");
  });

  it("leaves Paid out when nothing was owed", () => {
    expect(receiptMail(proof({ selects: ["a"] })).text).not.toContain("Paid");
  });
});

describe("alertLines", () => {
  it("does the extras sum and says a bank payment is still clearing", () => {
    const sel = Array.from({ length: 12 }, (_, i) => `f${i}`);
    const a = alertLines(
      proof({ selects: sel, submittedBy: "kai@x.co", balance: 200, paid: { session: "s", amount: 25000, at: "", pending: true } }),
    );
    expect(a.subject).toBe("Selects in: Nov 1 portraits (12, $250 paid by bank, clearing in about 4 business days)");
    expect(a.lines).toContain("Shoot balance: $200.");
    expect(a.lines).toContain("10 included · 2 extra × $25 = $50.");
  });
});

describe("sendClient", () => {
  const m = {
    subject: "S",
    text: "t",
    html: '<img src="cid:name-ink"><tr><td style="padding-bottom:30px"><table>frames</table></td></tr>',
    attachments: [],
  };

  it("leaves attachments off a mail that has none", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    await sendClient({ send } as never, "a@b.c", m);
    expect(send.mock.calls[0][0]).not.toHaveProperty("attachments");
  });
  it("is false with no mailer", async () => {
    expect(await sendClient(undefined, "a@b.c", m)).toBe(false);
  });
  it("sends again without the inline parts when the first send is refused", async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error("inline refused")).mockResolvedValueOnce(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sendClient({ send } as never, "a@b.c", m)).toBe(true);
    const second = send.mock.calls[1][0];
    expect(second).not.toHaveProperty("attachments");
    expect(second.html).not.toContain("frames");
    expect(second.html).toContain("https://juliangigola.com/email-name-ink.png");
  });
  it("is false when both sends fail", async () => {
    const send = vi.fn().mockRejectedValue(new Error("down"));
    expect(await sendClient({ send } as never, "a@b.c", m)).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe("webImages", () => {
  it("points the wordmark's inline parts at the site, under a base when given", () => {
    const html = '<img src="cid:name-ink"><img src="cid:name-w"><img src="cid:f-a">';
    expect(webImages(html)).toBe('<img src="/email-name-ink.png"><img src="/email-name-w.png"><img src="cid:f-a">');
    expect(webImages(html, "https://x.co")).toContain('src="https://x.co/email-name-ink.png"');
  });
});
