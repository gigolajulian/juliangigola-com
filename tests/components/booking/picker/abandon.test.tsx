import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/components/splash/jg-load", () => ({
  JgLoad: ({ done, onDone }: { done: boolean; onDone: () => void }) => {
    React.useEffect(() => void (done && onDone()), [done, onDone]);
    return null;
  },
}));
vi.mock("@/components/booking/deposit-step", async (orig) => ({
  ...(await orig<typeof import("@/components/booking/deposit-step")>()),
  DepositStep: () => <div data-testid="deposit" />,
}));
vi.mock("@/components/reference-picks", () => ({ ReferencePicks: () => null }));

import { usePicker, type CardCtx, type Props } from "@/components/booking/picker/use-picker";
import { BookSteps, useStepsLayout } from "@/components/booking/picker/steps";
import { JgLoad } from "@/components/splash/jg-load";
import { clock, fromIso, type StepsSkin } from "@/components/booking/picker/parts";
import { forgetAllTimes } from "@/components/booking/picker/use-slots";
import { DEPOSITS } from "@/tests/prices";

/* "If you leave before paying, I keep your email" (`use-abandon.ts`): one beacon, from the details step of a paid session
   with a valid email typed, and never from the deposit step. No request leaves the test: sendBeacon and fetch are stubs. */

const answer = {
  title: "Session",
  length: 60,
  where: false,
  slots: { "2026-11-19": ["2026-11-19T11:00:00-08:00", "2026-11-19T12:00:00-08:00"] },
};
const LINE = "If you leave before paying, I keep your email to send you the link back.";

function Card(props: Props) {
  const c = usePicker(props);
  const steps = useStepsLayout(c);
  if (c.state === "fallback") return <>{props.fallback}</>;
  if (!c.days || !c.pick || c.held)
    return (
      <p role="status">
        Loading
        <JgLoad done={c.state === "ready" && !!c.days} onDone={c.unhold} />
      </p>
    );
  const [t, ap] = clock(c.pick.min);
  const [until] = clock(c.pick.min + c.length);
  const ctx: CardCtx = { ...c, pick: c.pick, days: c.days, t, ap, until, date: fromIso(c.pick.date), sum: "" };
  return <BookSteps c={{ ...ctx, skin: props.skin! }} l={steps} />;
}
const skin: StepsSkin = {
  name: "Portraits",
  from: 650,
  shell: ({ head, body, bar }) => (
    <section>
      <h1>{head}</h1>
      {body}
      <footer>{bar}</footer>
    </section>
  ),
};

let beacon: ReturnType<typeof vi.fn>;
const sent = () => beacon.mock.calls.map(([url, body]) => [url, JSON.parse(String(body))] as const);
const leave = () => window.dispatchEvent(new Event("pagehide"));
const hide = () => {
  Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
};

async function openDetails(path = "julian/portraits") {
  const ui = render(<Card path={path} title="Pick a time" fallback={null} skin={skin} />);
  fireEvent.click(await screen.findByRole("button", { name: "11:00 AM" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your details");
  return ui;
}
const type = (label: RegExp, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 18, 12));
  vi.stubEnv("NEXT_PUBLIC_STRIPE_PK", "pk_test_x");
  forgetAllTimes();
  history.replaceState(null, "");
  const mm = window.matchMedia;
  vi.spyOn(window, "matchMedia").mockImplementation((q) => ({ ...mm(q), matches: q.includes("prefers-reduced-motion") }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => (url.startsWith("/api/slots") ? Response.json(answer) : Response.json({ ok: true }))),
  );
  beacon = vi.fn(() => true);
  Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("leaving the details step", () => {
  it("says what it keeps, under the email, on a paid session only", async () => {
    const { unmount } = await openDetails();
    expect(screen.getByText(LINE)).toBeTruthy();
    unmount();
    await openDetails("julian/call");
    expect(screen.queryByText(LINE)).toBeNull();
  });

  it("sends one beacon with the session, the time and what was typed, and only once for that address", async () => {
    await openDetails();
    type(/^Name/, "Ana Lee");
    type(/^Email/, "ana@example.com");
    type(/^Phone/, "(415) 555-0123");
    leave();
    hide();
    leave();
    expect(sent()).toEqual([
      [
        "/api/book/abandon",
        { slug: "portraits", email: "ana@example.com", name: "Ana Lee", phone: "+14155550123", slot: "2026-11-19T19:00:00.000Z" },
      ],
    ]);
    // a different address is a new person to keep
    type(/^Email/, "ana2@example.com");
    leave();
    expect(sent()).toHaveLength(2);
  });

  it("sends nothing until the email is a real one", async () => {
    await openDetails();
    type(/^Name/, "Ana Lee");
    leave();
    type(/^Email/, "ana@");
    leave();
    expect(beacon).not.toHaveBeenCalled();
  });

  it("falls back to fetch with keepalive when the browser will not queue a beacon", async () => {
    beacon.mockReturnValue(false);
    await openDetails();
    type(/^Email/, "ana@example.com");
    leave();
    const post = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.find(([u]) => u === "/api/book/abandon")!;
    expect(post[1]).toMatchObject({ method: "POST", keepalive: true });
  });

  it("sends once when the picker goes away on a route change", async () => {
    const { unmount } = await openDetails();
    type(/^Email/, "ana@example.com");
    unmount();
    await waitFor(() => expect(beacon).toHaveBeenCalledTimes(1));
  });

  it("sends nothing from the deposit step: continuing is not leaving", async () => {
    await openDetails();
    type(/^Name/, "Ana Lee");
    type(/^Email/, "ana@example.com");
    fireEvent.click(screen.getByRole("button", { name: `Continue to $${DEPOSITS.portraits} deposit` }));
    await screen.findByTestId("deposit");
    leave();
    hide();
    expect(beacon).not.toHaveBeenCalled();
  });

  it("sends nothing for the free call, which has no deposit to leave", async () => {
    await openDetails("julian/call");
    type(/^Email/, "ana@example.com");
    leave();
    expect(beacon).not.toHaveBeenCalled();
  });

  it("sends nothing where the visitor said Do Not Track", async () => {
    Object.defineProperty(navigator, "doNotTrack", { value: "1", configurable: true });
    try {
      await openDetails();
      type(/^Email/, "ana@example.com");
      leave();
      expect(beacon).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(navigator, "doNotTrack", { value: null, configurable: true });
    }
  });
});

it("the details step opens with the name and email typed on /contact (lib/booking/handoff.ts)", async () => {
  sessionStorage.setItem("jg-you", JSON.stringify({ name: "Noor Vale", email: "noor@example.com" }));
  await openDetails();
  expect(screen.getByLabelText<HTMLInputElement>(/email/i).value).toBe("noor@example.com");
  expect(screen.getByLabelText<HTMLInputElement>(/name/i).value).toBe("Noor Vale");
  expect(sessionStorage.getItem("jg-you")).toBeNull();
});
