import type * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DepositStep, type DepositBody } from "@/components/booking/deposit-step";
import { GiftCard } from "@/components/booking/gift-card";
import { PageFoot } from "@/components/site/foot";
import { giftsOn } from "@/lib/flags/gifts";

vi.mock("next/navigation", () => ({ usePathname: () => "/book", useRouter: () => ({ push() {}, back() {} }), useSearchParams: () => new URLSearchParams() }));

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
const rows: [string, string][] = [["Deposit today", "$250"]];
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
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) } as never);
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

  it("posts the buyer's details to /api/gift", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    const sent = vi.fn<typeof fetch>(async () => Response.json({ clientSecret: "pi_1_secret_x", intentId: "pi_1", amount: 25000, currency: "usd" }));
    vi.stubGlobal("fetch", sent);
    render(<GiftCard />);
    fireEvent.click(screen.getByRole("button", { name: "Give a session" }));
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Sam" } });
    fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "sam@example.com" } });
    fireEvent.change(screen.getByLabelText("A note (optional)"), { target: { value: "For you" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to pay $250" }));
    await waitFor(() => expect(sent).toHaveBeenCalled());
    const [url, init] = sent.mock.calls[0];
    expect(url).toBe("/api/gift");
    expect(JSON.parse(String(init?.body))).toEqual({ buyerName: "Sam", buyerEmail: "sam@example.com", note: "For you" });
    expect(await screen.findByRole("button", { name: "Pay $250" })).toBeTruthy();
  });

  it("shows the server's words when the gift cannot start", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Gifts are off." }, { status: 503 })));
    render(<GiftCard />);
    fireEvent.click(screen.getByRole("button", { name: "Give a session" }));
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Sam" } });
    fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "sam@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to pay $250" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Gifts are off.");
  });
});

describe("a gift code at the deposit step (on)", () => {
  it("a valid code books with no card and no Payment Element", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    const confirm = stripe();
    const fetched = vi.fn<typeof fetch>(async (u) =>
      String(u).startsWith("/api/gift/")
        ? Response.json({ valid: true, cents: 25000, expires: "2027-12-01T00:00:00Z" })
        : Response.json({ gift: true, status: "booked", booking: { uid: "b1", start: body.start }, amount: 0, currency: "usd" }),
    );
    vi.stubGlobal("fetch", fetched);
    const onBooked = vi.fn();
    step(onBooked);
    fireEvent.click(screen.getByText("Have a gift code?"));
    fireEvent.change(screen.getByLabelText("Gift code"), { target: { value: "jg-abcd-efgh" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("Gift code JG-ABCD-EFGH covers the deposit.")).toBeTruthy();
    expect(String(fetched.mock.calls[0][0])).toBe("/api/gift/JG-ABCD-EFGH");
    fireEvent.click(screen.getByRole("button", { name: "Book with gift code" }));
    await waitFor(() => expect(onBooked).toHaveBeenCalledWith({ gift: true }));
    const [url, init] = fetched.mock.calls[1];
    expect(url).toBe("/api/deposit");
    expect(JSON.parse(String(init?.body))).toMatchObject({ slug: "portraits", gift: "JG-ABCD-EFGH" });
    expect(JSON.parse(String(init?.body)).hold).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
    expect(fetched.mock.calls.filter(([u]) => String(u) === "/api/deposit")).toHaveLength(1);
  });

  it("says why a code does not work", async () => {
    vi.stubEnv("NEXT_PUBLIC_GIFTS", "1");
    stripe();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ valid: false, reason: "used" })));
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
          ? Response.json({ valid: true, cents: 25000, expires: "x" })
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
});
