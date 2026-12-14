import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/components/site/foot", () => ({ PageFoot: () => null }));
const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);
vi.mock("next/navigation", () => ({ notFound, useRouter: () => ({ replace: vi.fn() }) }));

import { giftsUi } from "@/lib/flags/gifts";
import { DepositStep, type DepositBody } from "@/components/booking/deposit-step";
import { GiftCode, usd } from "@/components/booking/gift-code";
import { GiftBuy } from "@/components/booking/gift";
import { Packages } from "@/components/booking/packages";
import GiftPage from "@/app/book/gift/page";

type Call = [string, RequestInit | undefined];
const calls = () => (fetch as unknown as { mock: { calls: Call[] } }).mock.calls;
/** fetch answered per path prefix; anything else fails as offline. */
const routes = (r: Record<string, () => Response>) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const hit = Object.keys(r).find((k) => String(url).startsWith(k));
      if (!hit) throw new Error("offline");
      return r[hit]();
    }),
  );
const on = () => {
  vi.stubEnv("NEXT_PUBLIC_GIFTS_ON", "1");
  vi.stubEnv("NEXT_PUBLIC_STRIPE_PK", "pk_test_x");
};

beforeEach(() => routes({}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete window.Stripe;
  document.querySelectorAll<HTMLScriptElement>('script[src*="js.stripe.com"]').forEach((s) => {
    s.onerror?.(new Event("error"));
    s.remove();
  });
});

describe("gifts flag (review A3)", () => {
  it("is off unless the build turns it on with a Stripe test key", () => {
    expect(giftsUi()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_GIFTS_ON", "1");
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PK", "pk_live_x");
    expect(giftsUi()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PK", "pk_test_x");
    expect(giftsUi()).toBe(true);
  });

  it("hides every surface while off: no /book card, no page, no code field", () => {
    render(<Packages />);
    expect(screen.queryByRole("link", { name: "Give a session" })).toBeNull();
    expect(() => GiftPage()).toThrow("NEXT_NOT_FOUND");
    render(<DepositStep shell={shell} body={body} rows={rows} onBooked={() => {}} onTaken={() => {}} onBack={() => {}} />);
    expect(screen.queryByLabelText("Gift code")).toBeNull();
  });

  it("shows the /book card with no figure on it while on", () => {
    on();
    render(<Packages />);
    const link = screen.getByRole("link", { name: "Give a session" });
    expect(link.getAttribute("href")).toBe("/book/gift");
    expect(link.closest("li")!.textContent).not.toMatch(/\$/);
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

describe("GiftCode", () => {
  const apply = (code = "jg-7kqm-4wtx") => {
    fireEvent.change(screen.getByLabelText("Gift code"), { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  };

  it("applies a good code with the API's own figure and date", async () => {
    routes({ "/api/gift/": () => Response.json({ valid: true, cents: 25000, expires: "2027-12-13T20:00:00.000Z" }) });
    const onGift = vi.fn();
    render(<GiftCode gift={null} onGift={onGift} />);
    apply();
    await waitFor(() => expect(onGift).toHaveBeenCalledWith({ code: "JG-7KQM-4WTX", cents: 25000, expires: "2027-12-13T20:00:00.000Z" }));
    expect(calls()[0][0]).toBe("/api/gift/JG-7KQM-4WTX");
    render(<GiftCode gift={onGift.mock.calls[0][0]} onGift={onGift} />);
    expect(screen.getByRole("status").textContent).toBe("Gift code JG-7KQM-4WTX: $250, good until December 13, 2027");
    expect(usd(12550)).toBe("$125.50");
  });

  it.each([
    ["used", "That gift has already been used."],
    ["expired", "That gift has expired."],
    ["none", "That code is not right. Check it and try again."],
  ])("says why a %s code is refused", async (reason, line) => {
    routes({ "/api/gift/": () => Response.json({ valid: false, reason }) });
    render(<GiftCode gift={null} onGift={vi.fn()} />);
    apply();
    expect((await screen.findByRole("alert")).textContent).toBe(line);
  });

  it("says so when the check is rate limited, off or unreachable", async () => {
    routes({ "/api/gift/": () => Response.json({ error: "Slow down." }, { status: 429 }) });
    const { unmount } = render(<GiftCode gift={null} onGift={vi.fn()} />);
    apply();
    expect((await screen.findByRole("alert")).textContent).toBe("Too many tries. Wait a minute.");
    unmount();
    routes({ "/api/gift/": () => new Response("", { status: 404 }) });
    render(<GiftCode gift={null} onGift={vi.fn()} />);
    apply();
    expect((await screen.findByRole("alert")).textContent).toBe("Could not check the code. Try again.");
  });
});

describe("DepositStep with a gift code", () => {
  it("books with the code alone: no card, no poll, no reference upload", async () => {
    on();
    routes({
      "/api/gift/": () => Response.json({ valid: true, cents: 25000, expires: "2027-12-13T20:00:00.000Z" }),
      "/api/deposit": () => Response.json({ gift: true, status: "booked", booking: { uid: "b1", start: body.start }, amount: 0 }),
    });
    const onBooked = vi.fn();
    const refs = new FormData();
    refs.append("picks", "x");
    render(<DepositStep shell={shell} body={body} rows={rows} refs={refs} onBooked={onBooked} onTaken={() => {}} onBack={() => {}} />);
    fireEvent.change(screen.getByLabelText("Gift code"), { target: { value: "JG-7KQM-4WTX" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    const book = await screen.findByRole("button", { name: "Book with gift code" });
    // the card fields are put away under the gift
    expect(document.querySelector(".f-card")!.closest(".hidden")).toBeTruthy();
    fireEvent.click(book);
    await waitFor(() => expect(onBooked).toHaveBeenCalled());
    const posts = calls().filter(([u]) => u.startsWith("/api/deposit"));
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(posts[0][1]?.body))).toMatchObject({ ...body, gift: "JG-7KQM-4WTX" });
  });

  it("shows the route's line when the code is refused at booking, and the card comes back without it", async () => {
    on();
    routes({
      "/api/gift/": () => Response.json({ valid: true, cents: 25000, expires: "" }),
      "/api/deposit": () => Response.json({ error: "That gift has already been used.", code: "gift" }, { status: 409 }),
    });
    render(<DepositStep shell={shell} body={body} rows={rows} onBooked={() => {}} onTaken={() => {}} onBack={() => {}} />);
    fireEvent.change(screen.getByLabelText("Gift code"), { target: { value: "JG-7KQM-4WTX" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    fireEvent.click(await screen.findByRole("button", { name: "Book with gift code" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That gift has already been used.");
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(document.querySelector(".f-card")!.closest(".hidden")).toBeNull();
    expect(screen.getByRole("button", { name: "Enter your card to pay" })).toBeTruthy();
  });

  it("goes to the taken screen when the time went", async () => {
    on();
    routes({
      "/api/gift/": () => Response.json({ valid: true, cents: 25000, expires: "" }),
      "/api/deposit": () => Response.json({ error: "Taken.", code: "taken" }, { status: 409 }),
    });
    render(<DepositStep shell={shell} body={body} rows={rows} onBooked={() => {}} onTaken={() => {}} onBack={() => {}} />);
    fireEvent.change(screen.getByLabelText("Gift code"), { target: { value: "JG-7KQM-4WTX" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    fireEvent.click(await screen.findByRole("button", { name: "Book with gift code" }));
    expect(await screen.findByRole("heading", { name: "Time taken." })).toBeTruthy();
  });
});

describe("GiftBuy", () => {
  const fill = () => {
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: " Sam Buyer " } });
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: "sam@example.com" } });
    fireEvent.change(screen.getByLabelText("Their name"), { target: { value: "Ana" } });
  };

  it("checks the buyer before asking for an intent", () => {
    render(<GiftBuy />);
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual(["Add your name", "That email does not look right"]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends the details, then asks for the card at the API's amount", async () => {
    routes({ "/api/gift": () => Response.json({ clientSecret: "pi_g_secret", intentId: "pi_g", amount: 25000, currency: "usd" }) });
    render(<GiftBuy />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    expect(await screen.findByRole("heading", { name: "$250" })).toBeTruthy();
    const [url, init] = calls()[0];
    expect(url).toBe("/api/gift");
    expect(JSON.parse(String(init?.body))).toEqual({ buyerName: "Sam Buyer", buyerEmail: "sam@example.com", toName: "Ana" });
    expect(screen.getByRole("region", { name: "Payment" })).toBeTruthy();
  });

  it.each([
    [400, { error: "Their email does not look right." }, "Their email does not look right."],
    [429, {}, "Too many tries. Wait a minute."],
    [503, { error: "Gifts are off." }, "That did not go through. Try again, or write to hello@juliangigola.com."],
  ])("shows one line on a %s", async (status, json, line) => {
    routes({ "/api/gift": () => Response.json(json, { status }) });
    render(<GiftBuy />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    expect((await screen.findByRole("alert")).textContent).toBe(line);
  });
});
