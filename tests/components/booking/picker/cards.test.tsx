import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

// J and G let go of the picker as soon as the times are in.
vi.mock("@/components/splash/jg-load", () => ({
  JgLoad: ({ done, onDone }: { done: boolean; onDone: () => void }) => {
    React.useEffect(() => void (done && onDone()), [done, onDone]);
    return null;
  },
}));
// Stripe never loads in jsdom: the deposit step shows what it was handed.
vi.mock("@/components/booking/deposit-step", async (orig) => ({
  ...(await orig<typeof import("@/components/booking/deposit-step")>()),
  DepositStep: ({ body, rows, head }: { body: object; rows: [string, string][]; head?: React.ReactNode }) => (
    <div data-testid="deposit" data-body={JSON.stringify(body)}>
      {head}
      {rows.map(([k, v]) => (
        <p key={k}>{`${k}: ${v}`}</p>
      ))}
    </div>
  ),
}));
vi.mock("@/components/reference-picks", () => ({ ReferencePicks: () => null }));

import { usePicker, type CardCtx, type Props } from "@/components/booking/picker/use-picker";
import { EditorialCard } from "@/components/booking/picker/editorial";
import { BookSteps, useStepsLayout } from "@/components/booking/picker/steps";
import { JgLoad } from "@/components/splash/jg-load";
import { clock, DAYS, fromIso, MONTHS, type StepsSkin } from "@/components/booking/picker/parts";
import { forgetAllTimes } from "@/components/booking/picker/use-slots";
import { TimePicker } from "@/components/booking/picker/time-picker";

const slots = {
  "2026-11-19": ["10:00", "11:00", "12:00"],
  "2026-11-20": [],
  "2026-11-23": ["14:00"],
};
const answer = (length = 60) => ({
  title: "Session",
  length,
  where: false,
  slots: Object.fromEntries(Object.entries(slots).map(([d, ts]) => [d, ts.map((t) => `${d}T${t}:00-08:00`)])),
});

type Call = [string, RequestInit | undefined];
const calls = () => (fetch as unknown as { mock: { calls: Call[] } }).mock.calls;
function stubFetch(book: () => Response = () => Response.json({ id: "b1" })) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => (url.startsWith("/api/slots") ? Response.json(answer()) : book())),
  );
}

/* The same wiring as TimePicker: the hook, then the card for the time on show. */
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
  const date = fromIso(c.pick.date);
  const sum = `${DAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()].slice(0, 3)} · ${t} ${ap}`;
  const ctx: CardCtx = { ...c, pick: c.pick, days: c.days, t, ap, until, date, sum };
  return props.skin ? <BookSteps c={{ ...ctx, skin: props.skin }} l={steps} /> : <EditorialCard c={ctx} />;
}

const skin: StepsSkin = {
  name: "Call",
  from: null,
  shell: ({ head, ok, body, bar }) => (
    <section>
      <h1>{head}</h1>
      {ok ? <p>{ok}</p> : null}
      {body}
      <footer>{bar}</footer>
    </section>
  ),
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 18, 12)); // Wed 18 Nov 2026, noon
  forgetAllTimes();
  // Reduced motion: the steps land at once instead of sliding in hidden (GSAP).
  const mm = window.matchMedia;
  vi.spyOn(window, "matchMedia").mockImplementation((q) => ({ ...mm(q), matches: q.includes("prefers-reduced-motion") }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const day = (name: string) => screen.getByRole("button", { name });

describe("usePicker", () => {
  it("falls back when the times cannot be read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ status: "error" })),
    );
    const { result } = renderHook(() => usePicker({ path: "julian/call", title: "Pick", fallback: null }));
    await waitFor(() => expect(result.current.state).toBe("fallback"));
  });

  it("falls back on a paid session when the build has no Stripe key", async () => {
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PK", "");
    stubFetch();
    const { result } = renderHook(() => usePicker({ path: "julian/portraits", title: "Pick", fallback: null }));
    await waitFor(() => expect(result.current.state).toBe("fallback"));
  });

  it("opens on the first open time and keeps a picked time only where the day has it", async () => {
    stubFetch();
    const { result } = renderHook(() => usePicker({ path: "julian/call", title: "Pick", fallback: null }));
    await waitFor(() => expect(result.current.pick).toEqual({ date: "2026-11-19", min: 600, start: "2026-11-19T10:00:00-08:00" }));
    expect(result.current.chosen).toBe(false);
    expect(calls()[0][0]).toMatch(/^\/api\/slots\?slug=call&start=2026-11-18&end=/);

    act(() => result.current.choose("2026-11-19", 660, true));
    expect(result.current.pick?.min).toBe(660);
    expect(result.current.chosen).toBe("time");

    // A day without 11:00 takes its first time, and the time is to pick again.
    act(() => result.current.choose("2026-11-23", 660, false));
    expect(result.current.pick).toMatchObject({ date: "2026-11-23", min: 840 });
    expect(result.current.chosen).toBe("day");

    // A closed day is not a pick.
    act(() => result.current.choose("2026-11-20", 600, false));
    expect(result.current.pick?.date).toBe("2026-11-23");
  });
});

describe("EditorialCard", () => {
  it("shows the default pick with Continue held until a time is picked", async () => {
    stubFetch();
    // the month's Earlier arrow is what this checks; the picker opens on the week since 2026-12-13
    render(<Card path="julian/call" title="Pick a time" fallback={null} startView="month" />);
    await screen.findByRole("region", { name: "Pick a time" });
    expect(screen.getByText("Pick a day, then a time")).toBeTruthy();
    expect(day("Thursday, November 19").getAttribute("aria-pressed")).toBe("true");
    expect((day("Friday, November 20") as HTMLButtonElement).disabled).toBe(true);
    expect((day("Earlier") as HTMLButtonElement).disabled).toBe(true);
    expect((day("Continue") as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(day("Monday, November 23"));
    expect(day("Monday, November 23").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("button", { name: /^\d+:\d\d [AP]M$/ }).map((b) => b.textContent)).toEqual(["2:00 PM"]);
    expect((day("Continue") as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(day("2:00 PM"));
    expect(day("2:00 PM").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Then your details")).toBeTruthy();
    expect((day("Continue") as HTMLButtonElement).disabled).toBe(false);
  });

  it("hands the picked time to the reschedule on Continue, with no form of its own", async () => {
    stubFetch();
    const onPicked = vi.fn();
    render(<Card path="julian/call" title="Pick a time" fallback={null} onPicked={onPicked} />);
    fireEvent.click(await screen.findByRole("button", { name: "11:00 AM" }));
    fireEvent.click(day("Continue"));
    await waitFor(() => expect(onPicked).toHaveBeenCalledWith("2026-11-19T19:00:00.000Z"), { timeout: 3000 });
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("BookSteps", () => {
  it("steps the time with the arrows and keys, within the day's open times", async () => {
    stubFetch();
    render(<Card path="julian/call" title="Pick a time" fallback={null} skin={skin} />);
    const time = await screen.findByRole("spinbutton", { name: "Time" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Book a call");
    expect(time.getAttribute("aria-valuetext")).toBe("10:00 AM");
    expect((day("Earlier time") as HTMLButtonElement).disabled).toBe(true);
    expect((day("Fri, Nov 20") as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(day("Later time"));
    expect(time.getAttribute("aria-valuetext")).toBe("11:00 AM");
    fireEvent.keyDown(time, { key: "ArrowRight" });
    expect(time.getAttribute("aria-valuetext")).toBe("12:00 PM");
    expect((day("Later time") as HTMLButtonElement).disabled).toBe(true);
    expect(day("12:00 PM").getAttribute("aria-pressed")).toBe("true");
  });

  it("holds Continue until a time is picked", async () => {
    stubFetch();
    render(<Card path="julian/call" title="Pick a time" fallback={null} skin={skin} />);
    await screen.findByRole("spinbutton", { name: "Time" });
    expect((day("Continue") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(day("11:00 AM"));
    expect((day("Continue") as HTMLButtonElement).disabled).toBe(false);
  });

  it("checks the details, then books the call", async () => {
    stubFetch();
    render(<Card path="julian/call" title="Pick a time" fallback={null} skin={skin} />);
    fireEvent.click(await screen.findByRole("button", { name: "11:00 AM" }));
    fireEvent.click(day("Continue"));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your details");

    fireEvent.click(day("Book the call"));
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual(["Add your name", "Add your email"]);
    expect(calls().some(([u]) => u === "/api/book")).toBe(false);

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Ana Lee" } });
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: "ana@example.com" } });
    fireEvent.click(day("Book the call"));

    await screen.findByRole("heading", { name: "Ana, you’re in." });
    await screen.findByText("Booked");
    const [, init] = calls().find(([u]) => u === "/api/book")!;
    // no link came back: the page does not promise one in the mail
    expect(screen.getByText("Video call. I email you the link before the call.")).toBeTruthy();
    // The phone is optional on V3.
    expect(JSON.parse(String(init?.body))).toMatchObject({ slug: "call", name: "Ana Lee", phone: "", start: "2026-11-19T19:00:00.000Z" });
    // The visit's first touch goes with the booking (`lib/analytics/source.ts`): no utm, no referrer here, so direct.
    expect(JSON.parse(String(init?.body)).source).toBe("direct");
  });

  it("asks for the number only when I am the one to ring, and says how the call goes", async () => {
    stubFetch();
    render(<Card path="julian/call" title="Pick a time" fallback={null} skin={skin} />);
    fireEvent.click(await screen.findByRole("button", { name: "11:00 AM" }));
    fireEvent.click(day("Continue"));
    expect(day("Video").getAttribute("aria-pressed")).toBe("true");
    fireEvent.input(screen.getByLabelText(/^Name/), { target: { value: "Ana Lee" } });
    fireEvent.input(screen.getByLabelText(/^Email/), { target: { value: "ana@example.com" } });
    fireEvent.click(day("Phone"));
    fireEvent.click(day("Book the call"));
    expect(screen.getByRole("alert").textContent).toBe("Add the number to call");
    expect(document.activeElement).toBe(screen.getByLabelText(/^Phone/));
    expect(calls().some(([u]) => u === "/api/book")).toBe(false);
    fireEvent.input(screen.getByLabelText(/^Phone/), { target: { value: "408 555 0123" } });
    fireEvent.click(day("Book the call"));
    await screen.findByText(/^I call \+?1?.*408/);
    expect(JSON.parse(String(calls().find(([u]) => u === "/api/book")![1]?.body))).toMatchObject({ via: "Phone" });
  });

  it("adds one history entry per step: the browser's Back steps back inside the flow and keeps what was typed", async () => {
    stubFetch();
    history.replaceState(null, "");
    render(<Card path="julian/call" title="Pick a time" fallback={null} skin={skin} />);
    fireEvent.click(await screen.findByRole("button", { name: "11:00 AM" }));
    fireEvent.click(day("Continue"));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your details");
    expect(history.state).toMatchObject({ bk: "form" });
    // the new step's heading has the focus (F15)
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));

    const name = screen.getByLabelText(/^Name/) as HTMLInputElement;
    fireEvent.input(name, { target: { value: "Ana Lee" } });
    act(() => history.back());
    await screen.findByRole("heading", { name: "Book a call" });
    expect(day("11:00 AM").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(day("Continue"));
    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe("Ana Lee");
    // the step's own Back takes the same entry back, so the two Backs never drift apart
    fireEvent.input(screen.getByLabelText(/^Email/), { target: { value: "ana@example.com" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Back" })[0]);
    await screen.findByRole("heading", { name: "Book a call" });
    await waitFor(() => expect(history.state?.bk).toBeUndefined());
    fireEvent.click(day("Continue"));
    expect((screen.getByLabelText(/^Email/) as HTMLInputElement).value).toBe("ana@example.com");
  });

  it("starts on the times on a fresh load, whatever entry the browser kept, and its Back still steps back", async () => {
    stubFetch();
    // the details entry an earlier load left (a reload there, or a visit back to it)
    history.replaceState({ bk: "form", bf: "before" }, "");
    render(<Card path="julian/call" title="Pick a time" fallback={null} skin={skin} />);
    await screen.findByRole("spinbutton", { name: "Time" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Book a call");
    fireEvent.click(day("11:00 AM"));
    fireEvent.click(day("Continue"));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your details");
    fireEvent.click(screen.getAllByRole("button", { name: "Back" })[0]);
    // one Back lands on the old entry, which is the times for this picker
    await screen.findByRole("heading", { name: "Book a call" });
    history.replaceState(null, "");
  });

  it("lists an in-person session's times in Pacific, whatever the visitor's zone, and says so on the details", async () => {
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PK", "pk_test_x");
    stubFetch();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ timeZone: "America/New_York" } as never);
    render(<Card path="julian/portraits" title="Pick a time" fallback={null} skin={{ ...skin, name: "Portraits", from: 650 }} />);
    await screen.findByRole("spinbutton", { name: "Time" });
    expect(calls()[0][0]).toContain(`timeZone=${encodeURIComponent("America/Los_Angeles")}`);
    fireEvent.click(day("11:00 AM"));
    fireEvent.click(day("Continue"));
    expect(screen.getByText(/11:00 AM PST · Portraits/)).toBeTruthy();
  });

  it("books a mini session as paid in full: Pacific times, Payment in the steps, the full price on every line (review A4)", async () => {
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PK", "pk_test_x");
    stubFetch();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ timeZone: "America/New_York" } as never);
    const steps: string[][] = [];
    const mini: StepsSkin = { ...skin, name: "Valentine's minis", from: 150, shell: (p) => (steps.push(p.steps), skin.shell(p)) };
    render(
      <Card
        path="juliangigola/valentines-minis-2027"
        title="Pick a time"
        fallback={null}
        skin={mini}
        full={{ price: 150, place: "Studio in San Jose." }}
      />,
    );
    await screen.findByRole("spinbutton", { name: "Time" });
    // the client's deposit list does not know the slug: `full` makes it paid, and Pacific
    expect(calls()[0][0]).toContain("slug=valentines-minis-2027");
    expect(calls()[0][0]).toContain(`timeZone=${encodeURIComponent("America/Los_Angeles")}`);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Pick a time");
    expect(steps.at(-1)).toEqual(["Time", "You", "Payment", "Booked"]);
    fireEvent.click(day("11:00 AM"));
    fireEvent.click(day("Continue"));
    expect(screen.queryByText(/balance is due/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Ana Lee" } });
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: "ana@example.com" } });
    fireEvent.click(day("Continue to $150 payment"));
    const pay = await screen.findByTestId("deposit");
    expect(JSON.parse(pay.dataset.body!)).toMatchObject({
      slug: "valentines-minis-2027",
      start: "2026-11-19T19:00:00.000Z",
      source: "direct",
    });
    expect(screen.getByText("Paid in full: $150")).toBeTruthy();
    expect(screen.getByText("Valentine's minis · 60 minutes · Studio in San Jose")).toBeTruthy();
    expect(screen.queryByText(/Deposit today|Balance/)).toBeNull();
    // no booking without the card: a mini never posts to /api/book
    expect(calls().some(([u]) => u === "/api/book")).toBe(false);
  });
  it("offers the waitlist for a month on show with no open day, with that month (review A2)", async () => {
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PK", "pk_test_x");
    stubFetch();
    render(
      <Card
        path="julian/portraits"
        title="Pick a time"
        fallback={null}
        skin={{ ...skin, name: "Portraits", from: 650 }}
        startView="month"
      />,
    );
    await screen.findByRole("spinbutton", { name: "Time" });
    expect(screen.queryByText("Tell me when a date opens")).toBeNull();
    fireEvent.click(day("Later"));
    expect(screen.getByText("No open times this month.")).toBeTruthy();
    expect(screen.queryByRole("spinbutton", { name: "Time" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ana@example.com" } });
    fireEvent.click(day("Notify me"));
    await screen.findByRole("status");
    const [, init] = calls().find(([u]) => u === "/api/waitlist")!;
    expect(JSON.parse(String(init?.body))).toEqual({ email: "ana@example.com", slug: "portraits", month: "2026-12" });
  });

  it("never offers the waitlist for a call", async () => {
    stubFetch();
    render(<Card path="julian/call" title="Pick a time" fallback={null} skin={skin} startView="month" />);
    await screen.findByRole("spinbutton", { name: "Time" });
    fireEvent.click(day("Later"));
    expect(screen.queryByText("Tell me when a date opens")).toBeNull();
  });

  it("offers the waitlist, with no month, when a paid session has no times at all", async () => {
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PK", "pk_test_x");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ title: "Portraits", length: 60, where: true, slots: {} })),
    );
    render(<TimePicker path="julian/portraits" title="Pick a time" fallback={null} skin={{ ...skin, name: "Portraits", from: 650 }} />);
    expect(await screen.findByText("Tell me when a date opens")).toBeTruthy();
    expect(screen.getByText(/No open times in the next few months/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Inquire" })).toBeTruthy();
  });
});
