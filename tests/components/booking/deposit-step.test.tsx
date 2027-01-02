import type * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { DepositStep, type DepositBody } from "@/components/booking/deposit-step";
import { DEPOSITS, EXTRAS, half as halfOf, PRICES, TOGETHER } from "@/tests/prices";

vi.stubGlobal(
  "fetch",
  vi.fn(() => Promise.reject(new Error("no network"))),
);
afterEach(() => {
  delete window.Stripe;
  // jsdom never loads Stripe.js: fail a load left pending, so the module drops it and the next test starts fresh.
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
const rows: [string, string][] = [
  ["Session", "Portraits"],
  ["Deposit today", `$${DEPOSITS.portraits}`],
];
/* The V3 stepper's shell, drawn plain. */
const shell = (p: { head: string; sub?: string; body: React.ReactNode; bar: React.ReactNode }) => (
  <div>
    <h2>{p.head}</h2>
    {p.body}
    {p.bar}
  </div>
);

describe("DepositStep", () => {
  it("says so when Stripe fails to start", async () => {
    window.Stripe = () => {
      throw new Error("bad key");
    };
    render(<DepositStep shell={shell} body={body} rows={rows} onBooked={() => {}} onTaken={() => {}} onBack={() => {}} />);
    expect(await screen.findByText("The payment form did not load.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit details" })).toBeTruthy();
  });

  it("names the deposit the server charges when Portraits are added", () => {
    const both = { ...body, slug: "digitals", extras: "editorial" };
    render(<DepositStep shell={shell} body={both} rows={rows} onBooked={() => {}} onTaken={() => {}} onBack={() => {}} />);
    expect(screen.getByRole("button", { name: `Pay $${TOGETHER / 2} deposit` })).toBeTruthy();
  });

  it("shows the bill and holds Pay while the card fields load", () => {
    // Stripe.js never arrives in jsdom (no script loading): the stage stays loading.
    const onBack = vi.fn();
    render(<DepositStep shell={shell} body={body} rows={rows} onBooked={() => {}} onTaken={() => {}} onBack={onBack} />);
    expect(screen.getByRole("region", { name: "Deposit" })).toBeTruthy();
    expect(screen.getByText("Portraits")).toBeTruthy();
    expect((screen.getByRole("button", { name: `Pay $${DEPOSITS.portraits} deposit` }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("states the deposit terms for a session, and the mini's own line for a mini", () => {
    const { container, unmount } = render(
      <DepositStep shell={shell} body={body} rows={rows} onBooked={() => {}} onTaken={() => {}} onBack={() => {}} />,
    );
    expect(container.textContent).toContain(
      "90% refund up to 48 hours before the shoot, 70% up to 24 hours. Reschedule up to two times, until 24 hours before. Card payment through Stripe.",
    );
    unmount();
    const mini = render(
      <DepositStep shell={shell} body={body} rows={rows} price={150} onBooked={() => {}} onTaken={() => {}} onBack={() => {}} />,
    );
    expect(mini.container.textContent).toContain(
      "Refundable up to 7 days before. After that, move your time once or send someone in your place. Card payment through Stripe.",
    );
    expect(mini.container.textContent).not.toMatch(/90%|48 hours/);
  });

  it("gives each wallet the browser has its own outlined place over the card, and none to one it lacks", async () => {
    let ink = 0;
    let pays: () => Promise<object> = async () => ({});
    const confirms: ((ev: object) => void)[] = [];
    const wallet: Record<string, (ev: object) => void> = {};
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillRect() {},
      getImageData: () => ({ data: [ink, ink, ink, 255] }),
    } as never);
    const walls: { paymentMethods: Record<string, string>; buttonTheme: Record<string, string> }[] = [];
    let destroyed = 0;
    const create = (type: string, o: (typeof walls)[number]) => {
      if (type === "expressCheckout") walls.push(o);
      const has = type === "expressCheckout" && o.paymentMethods.googlePay === "always";
      const gone = type === "expressCheckout" && !has;
      return {
        mount() {},
        on: (e: string, f: (ev: object) => void) => {
          if (e === "confirm" && has) confirms.push(f);
          if (has) wallet[e] = f;
          if (e === "ready") setTimeout(() => f({ availablePaymentMethods: has ? { googlePay: true } : undefined }));
        },
        update() {
          if (type === "expressCheckout") throw new Error("Stripe takes no new color here");
        },
        destroy() {
          if (gone) throw new Error("destroyed");
          if (has) destroyed++;
        },
      };
    };
    window.Stripe = (() => ({ elements: () => ({ create }), confirmPayment: () => pays() })) as never;
    vi.resetModules();
    const { DepositStep: Fresh } = await import("@/components/booking/deposit-step");
    const { container } = render(
      <Fresh
        shell={shell}
        body={body}
        rows={rows}
        after="After you pay, I email you."
        onBooked={() => {}}
        onTaken={() => {}}
        onBack={() => {}}
      />,
    );
    await vi.waitFor(() => expect(container.querySelectorAll(".f-wal > [data-on]")).toHaveLength(1));
    const [apple, google] = container.querySelectorAll(".f-wal > div");
    await vi.waitFor(() => expect(apple.className).toBe("hidden"));
    expect(google.className).toBe("");
    expect(walls.map((w) => Object.keys(w.paymentMethods).filter((k) => w.paymentMethods[k] === "always"))).toEqual([
      ["applePay"],
      ["googlePay"],
    ]);
    // Light and dark: the button is made again in the other color, once, and the missing one is left alone
    expect(walls[1].buttonTheme.googlePay).toBe("white");
    ink = 255;
    document.documentElement.setAttribute("data-theme", "dark");
    await vi.waitFor(() => expect(walls).toHaveLength(3));
    expect(walls[2].paymentMethods.googlePay).toBe("always");
    expect(walls[2].buttonTheme.googlePay).toBe("black");
    expect(destroyed).toBe(1);
    // a change that keeps the color builds nothing
    document.documentElement.classList.add("x");
    await new Promise((go) => setTimeout(go, 60));
    expect(walls).toHaveLength(3);
    const theme = async (to: "light" | "dark") => {
      ink = to === "dark" ? 255 : 0;
      document.documentElement.setAttribute("data-theme", to);
      await new Promise((go) => setTimeout(go, 60));
    };
    // under an open sheet the button stays; the click is let through at once, and a cancel takes the new color
    const resolve = vi.fn();
    wallet.click({ resolve });
    expect(resolve).toHaveBeenCalledTimes(1);
    await theme("light");
    expect(walls).toHaveLength(3);
    wallet.cancel({});
    expect(walls).toHaveLength(4);
    expect(walls[3].buttonTheme.googlePay).toBe("white");
    await theme("dark");
    expect(walls).toHaveLength(5);
    // while a payment is on its way the button stays, and takes the new color once the payment is over
    let fail = (_: object) => {};
    vi.stubGlobal("fetch", async () => Response.json({ clientSecret: "pi_1_secret_x", intentId: "pi_1" }));
    pays = () => new Promise((go) => (fail = go));
    wallet.click({ resolve });
    confirms.at(-1)!({});
    await theme("light");
    // some browsers say cancel after confirm: the payment still holds the button
    wallet.cancel({});
    expect(walls).toHaveLength(5);
    fail({ error: { type: "card_error", message: "Declined." } });
    await vi.waitFor(() => expect(walls).toHaveLength(6));
    expect(walls[5].buttonTheme.googlePay).toBe("white");
    expect(container.querySelectorAll(".f-wal > [data-on]")).toHaveLength(1);
    // read in this order: what follows, the wallets, the card
    const after = screen.getByText("After you pay, I email you.");
    expect(after.compareDocumentPosition(apple) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(apple.compareDocumentPosition(screen.getByText("Card")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // an end screen has no wallets: light and dark there builds nothing and throws nothing
    const errors: unknown[] = [];
    const caught = (e: ErrorEvent) => (e.preventDefault(), errors.push(e.error));
    window.addEventListener("error", caught);
    vi.stubGlobal("fetch", async () => Response.json({ error: "Taken.", code: "taken" }, { status: 409 }));
    confirms.at(-1)!({});
    await vi.waitFor(() => expect(container.querySelector(".f-wal")).toBeNull());
    await theme("dark");
    window.removeEventListener("error", caught);
    expect(errors).toEqual([]);
    expect(walls).toHaveLength(6);
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.classList.remove("x");
  });

  it("confirms the same intent again on Try again, never a second one", async () => {
    // jsdom has no canvas: the colour probe (`rgb`) reads one black pixel.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillRect() {},
      getImageData: () => ({ data: [0, 0, 0, 255] }),
    } as never);
    // each card field says it is ready and, a tick later, complete
    const field = () => ({
      mount() {},
      on: (e: string, f: (ev: object) => void) => (e === "ready" || e === "change") && setTimeout(() => f({ complete: true })),
      update() {},
      destroy() {},
    });
    const secrets: string[] = [];
    window.Stripe = (() => ({
      elements: () => ({ create: field }),
      confirmCardPayment: async (secret: string) => (secrets.push(secret), { error: { type: "api_connection_error" } }),
      confirmPayment: async () => ({}),
    })) as never;
    const made = vi.fn(async (_url: string) => Response.json({ clientSecret: "pi_1_secret_x", intentId: "pi_1" }));
    vi.stubGlobal("fetch", made);
    // A fresh module: the earlier tests leave its Stripe.js load behind.
    vi.resetModules();
    const { DepositStep: Fresh } = await import("@/components/booking/deposit-step");
    render(<Fresh shell={shell} body={body} rows={rows} onBooked={() => {}} onTaken={() => {}} onBack={() => {}} />);
    const pay = screen.getByRole("button", { name: `Pay $${DEPOSITS.portraits} deposit` }) as HTMLButtonElement;
    await vi.waitFor(() => expect(pay.disabled).toBe(false), { timeout: 3000 });
    fireEvent.click(pay);
    fireEvent.click(await screen.findByRole("button", { name: `Try again · $${DEPOSITS.portraits}` }));
    await screen.findByRole("button", { name: `Try again · $${DEPOSITS.portraits}` });
    await vi.waitFor(() => expect(secrets).toHaveLength(2));
    expect(made.mock.calls.filter(([u]) => String(u) === "/api/deposit")).toHaveLength(1);
    expect(secrets).toEqual(["pi_1_secret_x", "pi_1_secret_x"]);
  });

  it("charges nothing when the server's amount is not the button's", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillRect() {},
      getImageData: () => ({ data: [0, 0, 0, 255] }),
    } as never);
    const field = () => ({
      mount() {},
      on: (e: string, f: (ev: object) => void) => (e === "ready" || e === "change") && setTimeout(() => f({ complete: true })),
      update() {},
      destroy() {},
    });
    const confirm = vi.fn(async () => ({ error: { type: "api_connection_error" } }));
    window.Stripe = (() => ({ elements: () => ({ create: field }), confirmCardPayment: confirm, confirmPayment: confirm })) as never;
    let amount = DEPOSITS.digitals * 100;
    vi.stubGlobal("fetch", async () => Response.json({ clientSecret: "pi_1_secret_x", intentId: "pi_1", amount }));
    vi.resetModules();
    const { DepositStep: Fresh } = await import("@/components/booking/deposit-step");
    const both = { ...body, slug: "digitals", extras: "editorial" };
    const half = TOGETHER / 2;
    render(<Fresh shell={shell} body={both} rows={rows} onBooked={() => {}} onTaken={() => {}} onBack={() => {}} />);
    const pay = screen.getByRole("button", { name: `Pay $${half} deposit` }) as HTMLButtonElement;
    await vi.waitFor(() => expect(pay.disabled).toBe(false), { timeout: 3000 });
    fireEvent.click(pay);
    const again = await screen.findByRole("button", { name: `Try again · $${half}` });
    expect(confirm).not.toHaveBeenCalled();
    amount = half * 100;
    fireEvent.click(again);
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  });

  it("an extra taken off after the card loaded: the next Pay says and charges the smaller deposit, on an intent of its own", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) } as never);
    const field = () => ({
      mount() {},
      on: (e: string, f: (ev: object) => void) => (e === "ready" || e === "change") && setTimeout(() => f({ complete: true })),
      update() {},
      destroy() {},
    });
    const confirm = vi.fn(async (_secret: string) => ({ error: { type: "api_connection_error" } }));
    window.Stripe = (() => ({ elements: () => ({ create: field }), confirmCardPayment: confirm, confirmPayment: confirm })) as never;
    const asked: { shown: number; extras?: string }[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body));
      asked.push(b);
      return Response.json({ clientSecret: `secret_${asked.length}`, intentId: `pi_${asked.length}`, amount: b.shown * 100 });
    });
    vi.resetModules();
    const { DepositStep: Fresh } = await import("@/components/booking/deposit-step");
    const step = (extras?: string) => <Fresh shell={shell} body={{ ...body, extras }} rows={rows} onBooked={() => {}} onTaken={() => {}} onBack={() => {}} />;
    const { rerender } = render(step("tether"));
    const more = halfOf(PRICES.portraits + EXTRAS.tether);
    const press = async (name: string) => {
      const b = (await screen.findByRole("button", { name })) as HTMLButtonElement;
      await vi.waitFor(() => expect(b.disabled).toBe(false), { timeout: 3000 });
      fireEvent.click(b);
    };
    await press(`Pay $${more} deposit`);
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    await screen.findByRole("button", { name: `Try again · $${more}` });
    rerender(step());
    await press(`Try again · $${DEPOSITS.portraits}`);
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    expect(asked.map((a) => [a.shown, a.extras])).toEqual([[more, "tether"], [DEPOSITS.portraits, undefined]]);
    expect(confirm.mock.calls.map(([s]) => s)).toEqual(["secret_1", "secret_2"]);
  });

  it("holds Pay until the card number, expiry and CVC are all complete, and makes no intent before", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillRect() {},
      getImageData: () => ({ data: [0, 0, 0, 255] }),
    } as never);
    // the three fields in Stripe's create order: number, expiry, CVC
    const changes: ((ev: { complete: boolean }) => void)[] = [];
    let ready: (() => void) | null = null;
    const field = () => ({
      mount() {},
      on: (e: string, f: (ev: { complete: boolean }) => void) => {
        if (e === "change") changes.push(f);
        // the card number's, not the wallet's after it
        if (e === "ready") ready ??= () => f({ complete: false });
      },
      update() {},
      destroy() {},
    });
    window.Stripe = (() => ({
      elements: () => ({ create: field }),
      confirmCardPayment: async () => ({}),
      confirmPayment: async () => ({}),
    })) as never;
    const made = vi.fn<(url: string) => Promise<Response>>(async () => Response.json({}));
    vi.stubGlobal("fetch", made);
    vi.resetModules();
    const { DepositStep: Fresh } = await import("@/components/booking/deposit-step");
    render(<Fresh shell={shell} body={body} rows={rows} onBooked={() => {}} onTaken={() => {}} onBack={() => {}} />);
    await vi.waitFor(() => expect(changes).toHaveLength(3));
    act(() => ready!());
    const pay = () => screen.getByRole("button", { name: /pay|card/i }) as HTMLButtonElement;
    expect(pay().textContent).toBe("Enter your card to pay");
    expect(pay().disabled).toBe(true);
    act(() => changes[0]({ complete: true }));
    act(() => changes[1]({ complete: true }));
    expect(pay().disabled).toBe(true);
    fireEvent.click(pay());
    act(() => changes[2]({ complete: true }));
    expect(pay().textContent).toBe(`Pay $${DEPOSITS.portraits} deposit`);
    expect(pay().disabled).toBe(false);
    // a field emptied again holds it once more
    act(() => changes[2]({ complete: false }));
    expect(pay().disabled).toBe(true);
    expect(made.mock.calls.filter(([u]) => String(u) === "/api/deposit")).toHaveLength(0);
  });
});
