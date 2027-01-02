import type * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DepositStep, LEFT_ROW, type DepositBody } from "@/components/booking/deposit-step";
import { GiftCard } from "@/components/booking/gift-card";
import { ManageBooking, type Managed } from "@/components/booking/manage-booking";
import { PageFoot } from "@/components/site/foot";
import { SESSIONS } from "@/lib/booking/catalog";
import { giftsOn } from "@/lib/flags/gifts";
import { DEPOSITS, EXTRAS, half, PRICES } from "@/tests/prices";

// The picker fetches times on its own; it is not what is under test here.
vi.mock("@/components/booking/picker/time-picker", () => ({ TimePicker: () => <p>picker</p> }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/book",
  useRouter: () => ({ push() {}, back() {} }),
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  history.replaceState({}, "", "/");
  delete window.Stripe;
  // jsdom never loads Stripe.js: fail a load left pending, so the module drops it.
  document.querySelectorAll<HTMLScriptElement>('script[src*="js.stripe.com"]').forEach((s) => {
    s.onerror?.(new Event("error"));
    s.remove();
  });
});

const body: DepositBody = {
  slug: "portraits",
  start: "2026-12-01T18:00:00Z",
  timeZone: "America/Los_Angeles",
  name: "Ana",
  email: "ana@example.com",
  phone: "+14085550100",
};
const rows: [string, string][] = [["Deposit today", `$${DEPOSITS.portraits}`]];
const shell = (p: { head: string; sub?: string; body: React.ReactNode; bar: React.ReactNode }) => (
  <div>
    <h2>{p.head}</h2>
    {p.body}
    {p.bar}
  </div>
);
const field = () => ({ mount() {}, on() {}, update() {}, destroy() {} });
/** Stripe.js stands in (jsdom loads no scripts); `confirm` is what a card payment would call. */
const stripe = (confirm = vi.fn()) => {
  // jsdom has no canvas: the colour probe reads one black pixel.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillRect() {},
    getImageData: () => ({ data: [0, 0, 0, 255] }),
  } as never);
  window.Stripe = (() => ({ elements: () => ({ create: field }), confirmCardPayment: confirm, confirmPayment: confirm })) as never;
  return confirm;
};
const step = (onBooked = vi.fn()) =>
  render(<DepositStep shell={shell} body={body} rows={rows} onBooked={onBooked} onTaken={() => {}} onBack={() => {}} />);

describe("the gift flag", () => {
  it("is off unless the build var or ?gifts=1 says so", () => {
    expect(giftsOn()).toBe(false);
    history.replaceState({}, "", "/book?gifts=1");
    expect(giftsOn()).toBe(true);
    history.replaceState({}, "", "/book?gifts=0");
    expect(giftsOn()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    expect(giftsOn()).toBe(true);
  });

  it("off: no card, no footer link, no code field", () => {
    const a = render(<GiftCard />);
    expect(a.container.innerHTML).toBe("");
    a.unmount();
    render(<PageFoot bare />);
    expect(screen.queryByRole("link", { name: "Give a session" })).toBeNull();
    cleanup();
    step();
    expect(screen.queryByText("Have a gift code?")).toBeNull();
  });
});

describe("Give a session card and footer link (on)", () => {
  it("shows the card with its anchor and the footer link to it", () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    render(<GiftCard />);
    expect(screen.getByRole("heading", { name: "Give a session" })).toBeTruthy();
    expect(document.getElementById("gift")).toBeTruthy();
    cleanup();
    render(<PageFoot bare />);
    expect(screen.getByRole("link", { name: "Give a session" }).getAttribute("href")).toBe("/book#gift");
  });

  const buy = (amount = DEPOSITS.portraits * 100) => {
    const sent = vi.fn<typeof fetch>(async () =>
      Response.json({
        clientSecret: "pi_1_secret_x",
        intentId: "pi_1",
        amount,
        currency: "usd",
        sessionType: "portraits",
        kind: "deposit",
      }),
    );
    vi.stubGlobal("fetch", sent);
    return sent;
  };
  const fill = () => {
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Sam" } });
    fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "sam@example.com" } });
  };

  it("posts the picked session, kind and buyer's details to /api/gift", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    const sent = buy();
    render(<GiftCard />);
    fireEvent.click(screen.getByRole("button", { name: "Give a session" }));
    fill();
    fireEvent.change(screen.getByLabelText("A note (optional)"), { target: { value: "For you" } });
    fireEvent.click(screen.getByRole("button", { name: `Continue to pay $${DEPOSITS.portraits}` }));
    await waitFor(() => expect(sent).toHaveBeenCalled());
    const [url, init] = sent.mock.calls[0];
    expect(url).toBe("/api/gift");
    expect(JSON.parse(String(init?.body))).toEqual({
      sessionType: "portraits",
      kind: "deposit",
      buyerName: "Sam",
      buyerEmail: "sam@example.com",
      note: "For you",
    });
    expect(await screen.findByRole("button", { name: `Pay $${DEPOSITS.portraits}` })).toBeTruthy();
  });

  it("lets the buyer pick the session and a full gift, with the price line read from the catalog", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    const sent = buy(PRICES.digitals * 100);
    render(<GiftCard />);
    fireEvent.click(screen.getByRole("button", { name: "Give a session" }));
    // no weddings, no calls
    expect(
      ["Portraits", "Headshots", "Graduation", "Studio digitals", "Model test"].every((n) => screen.getByRole("button", { name: n })),
    ).toBe(true);
    expect(screen.queryByRole("button", { name: /wedding|consultation/i })).toBeNull();
    expect(screen.getByText(`Portraits, deposit only: $${DEPOSITS.portraits}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Full session" }));
    expect(screen.getByText(`Portraits, full session: $${SESSIONS.portraits.from}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Studio digitals" }));
    expect(screen.getByText(`Studio digitals, full session: $${SESSIONS["studio-digitals"].from}`)).toBeTruthy();
    fill();
    fireEvent.click(screen.getByRole("button", { name: `Continue to pay $${SESSIONS["studio-digitals"].from}` }));
    await waitFor(() => expect(sent).toHaveBeenCalled());
    expect(JSON.parse(String(sent.mock.calls[0][1]?.body))).toMatchObject({ sessionType: "digitals", kind: "full" });
    // the Pay button reads the amount the server priced
    expect(await screen.findByRole("button", { name: `Pay $${PRICES.digitals}` })).toBeTruthy();
  });

  it("offers a model test in full now that it has a price, or as its deposit", () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    render(<GiftCard />);
    fireEvent.click(screen.getByRole("button", { name: "Give a session" }));
    fireEvent.click(screen.getByRole("button", { name: "Full session" }));
    fireEvent.click(screen.getByRole("button", { name: "Model test" }));
    expect(screen.getByText(`Model test, full session: $${PRICES["model-test"]}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Deposit only" }));
    expect(screen.getByText(`Model test, deposit only: $${DEPOSITS["model-test"]}`)).toBeTruthy();
  });

  it("shows the server's words when the gift cannot start", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "Gifts are off." }, { status: 503 })),
    );
    render(<GiftCard />);
    fireEvent.click(screen.getByRole("button", { name: "Give a session" }));
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Sam" } });
    fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "sam@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: `Continue to pay $${DEPOSITS.portraits}` }));
    expect((await screen.findByRole("alert")).textContent).toBe("Gifts are off.");
  });
});

describe("a gift code at the deposit step (on)", () => {
  it("a valid code books with no card and no Payment Element", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    const confirm = stripe();
    const fetched = vi.fn<typeof fetch>(async (u) =>
      String(u).startsWith("/api/gift/")
        ? Response.json({
            valid: true,
            cents: DEPOSITS.portraits * 100,
            expires: "2027-12-01T00:00:00Z",
            sessionType: "portraits",
            kind: "deposit",
            label: "Portraits",
          })
        : Response.json({ gift: true, status: "booked", booking: { uid: "b1", start: body.start }, amount: 0, currency: "usd" }),
    );
    vi.stubGlobal("fetch", fetched);
    const onBooked = vi.fn();
    step(onBooked);
    fireEvent.click(screen.getByText("Have a gift code?"));
    fireEvent.change(screen.getByLabelText("Gift code"), { target: { value: "jg-abcd-efgh" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("Gift code JG-ABCD-EFGH: Portraits, deposit covered.")).toBeTruthy();
    expect(String(fetched.mock.calls[0][0])).toBe("/api/gift/JG-ABCD-EFGH");
    fireEvent.click(screen.getByRole("button", { name: "Book with gift code" }));
    await waitFor(() => expect(onBooked).toHaveBeenCalledWith({ gift: "deposit", id: "b1" }));
    const [url, init] = fetched.mock.calls[1];
    expect(url).toBe("/api/deposit");
    expect(JSON.parse(String(init?.body))).toMatchObject({ slug: "portraits", gift: "JG-ABCD-EFGH" });
    expect(JSON.parse(String(init?.body)).hold).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
    expect(fetched.mock.calls.filter(([u]) => String(u) === "/api/deposit")).toHaveLength(1);
  });

  it.each([
    ["deposit", PRICES.portraits + EXTRAS.rush - DEPOSITS.portraits],
    ["full", EXTRAS.rush],
  ] as const)("a %s gift with an extra on: covered, and the bill says what the booking will owe", async (kind, due) => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    stripe();
    const total = PRICES.portraits + EXTRAS.rush;
    const worth = kind === "full" ? PRICES.portraits : DEPOSITS.portraits;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ valid: true, cents: worth * 100, kind, label: "Portraits" })));
    render(
      <DepositStep
        shell={shell}
        body={{ ...body, extras: "rush" }}
        rows={[["Total", `$${total}`], [LEFT_ROW, `$${total - half(total)}`]]}
        wall={{ head: "Hold", sub: "", extras: EXTRAS.rush, total }}
        onBooked={() => {}}
        onTaken={() => {}}
        onBack={() => {}}
      />,
    );
    const left = () => screen.getByText(LEFT_ROW).nextElementSibling!.textContent;
    expect(left()).toBe(`$${total - half(total)}`);
    fireEvent.click(screen.getByText("Have a gift code?"));
    fireEvent.change(screen.getByLabelText("Gift code"), { target: { value: "JG-ABCD-EFGH" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await screen.findByRole("button", { name: "Book with gift code" });
    expect(left()).toBe(`$${due}`);
  });

  it("says why a code does not work", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    stripe();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ valid: false, reason: "used" })),
    );
    step();
    fireEvent.click(screen.getByText("Have a gift code?"));
    fireEvent.change(screen.getByLabelText("Gift code"), { target: { value: "JG-ABCD-EFGH" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("That code has been used.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Book with gift code" })).toBeNull();
  });

  it("shows the server's words on a 409", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    stripe();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) =>
        String(u).startsWith("/api/gift/")
          ? Response.json({ valid: true, cents: DEPOSITS.portraits * 100, expires: "x" })
          : Response.json({ error: "That gift has expired.", code: "gift" }, { status: 409 }),
      ),
    );
    const onBooked = vi.fn();
    step(onBooked);
    fireEvent.click(screen.getByText("Have a gift code?"));
    fireEvent.change(screen.getByLabelText("Gift code"), { target: { value: "JG-ABCD-EFGH" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    fireEvent.click(await screen.findByRole("button", { name: "Book with gift code" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That gift has expired.");
    expect(onBooked).not.toHaveBeenCalled();
  });

  it("says what a full gift covers and tells the booked screen it was full", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    stripe();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) =>
        String(u).startsWith("/api/gift/")
          ? Response.json({ valid: true, cents: 65000, expires: "x", sessionType: "portraits", kind: "full", label: "Portraits" })
          : Response.json({ gift: true, status: "booked", booking: { uid: "b1", start: body.start }, amount: 0, currency: "usd" }),
      ),
    );
    const onBooked = vi.fn();
    step(onBooked);
    fireEvent.click(screen.getByText("Have a gift code?"));
    fireEvent.change(screen.getByLabelText("Gift code"), { target: { value: "JG-ABCD-EFGH" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("Gift code JG-ABCD-EFGH: Portraits, full session, nothing to pay.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Book with gift code" }));
    await waitFor(() => expect(onBooked).toHaveBeenCalledWith({ gift: "full", id: "b1" }));
  });

  it("shows the gift_session text as the server gave it", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    stripe();
    const says = "That gift is for a portrait session. Pick that session to use it.";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) =>
        String(u).startsWith("/api/gift/")
          ? Response.json({ valid: true, cents: DEPOSITS.portraits * 100, expires: "x", sessionType: "portraits", kind: "deposit", label: "Portraits" })
          : Response.json({ error: says, code: "gift_session" }, { status: 409 }),
      ),
    );
    const onBooked = vi.fn();
    step(onBooked);
    fireEvent.click(screen.getByText("Have a gift code?"));
    fireEvent.change(screen.getByLabelText("Gift code"), { target: { value: "JG-ABCD-EFGH" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    fireEvent.click(await screen.findByRole("button", { name: "Book with gift code" }));
    expect((await screen.findByRole("alert")).textContent).toBe(says);
    expect(onBooked).not.toHaveBeenCalled();
  });
});

describe("cancelling a gift booking", () => {
  it("says the code works again instead of a card refund", async () => {
    const start = new Date(Date.now() + 5 * 864e5).toISOString();
    const booking: Managed = {
      id: "b1",
      slug: "portraits",
      session: "Portraits",
      start,
      end: start,
      firstStart: undefined,
      where: undefined,
      fee: undefined,
      moves: 0,
      paid: true,
      deposit: 250,
      cancelled: false,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          record: { id: "b1", session: "Portraits", start, cancelled: true },
          refunded: null,
          back: 0,
          restored: { code: "JG-ABCD-EFGH", cents: 25000 },
        }),
      ),
    );
    render(<ManageBooking booking={booking} token="t" open="cancel" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    expect(await screen.findByText(/Your gift code JG-ABCD-EFGH works again\./)).toBeTruthy();
    expect(screen.queryByText(/back to your card/)).toBeNull();
  });
});
