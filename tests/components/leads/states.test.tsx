import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LeadsDesk } from "@/components/leads/desk";
import { InvoicesDesk } from "@/components/leads/invoices";
import { MoneyDesk } from "@/components/leads/money";
import { StatsDesk } from "@/components/leads/numbers";
import { HoursDesk } from "@/components/leads/setup-panels";
import { CalendarDesk } from "@/components/leads/calendar";
import { OpenLeadPanel } from "@/components/leads/lead-panel";
import { lead } from "./leads-fixtures";

/* Loading, empty and failed on every desk screen that reads: a skeleton while it waits, one plain line when there is
   nothing, "Couldn't load X." with a Retry that reads again when it fails. */

afterEach(() => vi.unstubAllGlobals());

type Route = () => Promise<Response>;
const wait: Route = () => new Promise<Response>(() => {});
const down: Route = () => Promise.resolve(Response.json({ error: "Down." }, { status: 500 }));
const ok =
  (o: unknown): Route =>
  () =>
    Promise.resolve(Response.json(o));

/** fetch by URL part ("=" first: the whole URL), first match wins; anything else answers {}. */
function stub(routes: [string, Route][]) {
  const fetch = vi.fn((url: string) =>
    (routes.find(([k]) => (k[0] === "=" ? url === k.slice(1) : url.includes(k)))?.[1] ?? ok({}))(),
  );
  vi.stubGlobal("fetch", fetch);
  return (part: string) =>
    fetch.mock.calls.filter(([u]) => (part[0] === "=" ? String(u) === part.slice(1) : String(u).includes(part))).length;
}
const loading = () => screen.getByRole("status", { name: "Loading" });
const retry = () => fireEvent.click(screen.getByRole("button", { name: "Retry" }));

describe("desk states", () => {
  const desk: [string, Route][] = [
    ["/templates", ok({ templates: [] })],
    ["/contacts", ok({ contacts: [] })],
    ["/desk", ok({ mail: [] })],
    ["/track", ok({ leads: {} })],
    ["/api/traffic", ok({ visits: 0, days: [] })],
  ];
  const leads = (r: Route): [string, Route][] => [["=/api/leads", r], ...desk];
  const toLeads = () => fireEvent.click(screen.getAllByText("Leads")[0]);

  it("Leads: a skeleton while the list loads", async () => {
    stub(leads(wait));
    render(<LeadsDesk />);
    await screen.findByRole("heading", { level: 1, name: "Today" });
    toLeads();
    await waitFor(() => expect(screen.getAllByRole("status", { name: "Loading" }).length).toBe(2));
  });

  it("Leads: one line when there are none", async () => {
    stub(leads(ok({ leads: [] })));
    render(<LeadsDesk />);
    await screen.findByRole("heading", { level: 1, name: "Today" });
    toLeads();
    expect(await screen.findByText("No leads here yet.")).toBeTruthy();
  });

  it("Leads: Couldn't load leads, and Retry reads the list again", async () => {
    const n = stub(leads(down));
    render(<LeadsDesk />);
    expect(await screen.findByText("Couldn't load leads.")).toBeTruthy();
    expect(screen.queryByText("Down.")).toBeNull();
    retry();
    await waitFor(() => expect(n("=/api/leads")).toBe(2));
  });

  it.each(["Leads", "Money"])("%s: a failed list is never a zero", async (page) => {
    stub([["/invoices", ok({ invoices: [], quotes: [] })], ...leads(down)]);
    render(<LeadsDesk />);
    expect(await screen.findByRole("heading", { level: 1, name: "Today" })).toBeTruthy();
    expect(screen.getByText("Couldn't load leads.")).toBeTruthy();
    fireEvent.click(screen.getAllByText(page)[0]);
    if (page === "Money") fireEvent.click((await screen.findAllByText("Licences"))[0]);
    else expect(screen.getByRole("radio", { name: "Open \u2013" })).toBeTruthy();
    expect(await screen.findByText("Couldn't load leads.")).toBeTruthy();
    expect(screen.queryByText(/\b0 on/)).toBeNull();
  });

  it("Leads board: a failed list draws no empty columns", async () => {
    stub(leads(down));
    render(<LeadsDesk />);
    await screen.findByText("Couldn't load leads.");
    toLeads();
    const board = await screen.findByRole("radio", { name: "Board" });
    fireEvent.click(board);
    expect(screen.getByText("Couldn't load leads.")).toBeTruthy();
    expect(screen.queryByText("Drop here")).toBeNull();
    localStorage.clear();
  });

  it("Today: Couldn't load overdue invoices, and Retry reads them again", async () => {
    const n = stub([["/invoices", down], ...leads(ok({ leads: [lead("a", { name: "Ana" })] }))]);
    render(<LeadsDesk />);
    expect(await screen.findByText("Couldn't load overdue invoices.")).toBeTruthy();
    retry();
    await waitFor(() => expect(n("/invoices")).toBe(2));
  });

  it("Invoices: skeleton, line and Retry", async () => {
    const n = stub([["/invoices", wait]]);
    const { unmount } = render(<InvoicesDesk leads={[]} open={() => {}} changed={() => {}} />);
    expect(loading()).toBeTruthy();
    unmount();
    stub([["/invoices", ok({ invoices: [] })]]);
    const second = render(<InvoicesDesk leads={[]} open={() => {}} changed={() => {}} />);
    expect(await screen.findByText(/No invoices yet/)).toBeTruthy();
    second.unmount();
    const m = stub([["/invoices", down]]);
    render(<InvoicesDesk leads={[]} open={() => {}} changed={() => {}} />);
    expect(await screen.findByText("Couldn't load invoices.")).toBeTruthy();
    retry();
    await waitFor(() => expect(m("/invoices")).toBe(2));
    expect(n("/invoices")).toBe(1);
  });

  it("Numbers: skeleton, then Couldn't load the numbers and Retry", async () => {
    stub([["/stats", wait]]);
    const { unmount } = render(<StatsDesk />);
    expect(loading()).toBeTruthy();
    unmount();
    const n = stub([["/stats", down]]);
    render(<StatsDesk />);
    expect(await screen.findByText("Couldn't load the numbers.")).toBeTruthy();
    retry();
    await waitFor(() => expect(n("/stats")).toBe(2));
  });

  it("Money: skeletons, an empty transactions line, and Retry for payments and for Stripe", async () => {
    stub([
      ["/stats", wait],
      ["/api/money", wait],
    ]);
    const first = render(<MoneyDesk />);
    expect(screen.getAllByRole("status", { name: "Loading" }).length).toBe(2);
    first.unmount();

    stub([
      ["/stats", wait],
      ["/api/money", ok({ available: 0, pending: 0, txns: [], more: false })],
    ]);
    const second = render(<MoneyDesk />);
    expect(await screen.findByText("No transactions yet.")).toBeTruthy();
    second.unmount();

    const n = stub([
      ["/stats", down],
      ["/api/money", down],
    ]);
    render(<MoneyDesk />);
    expect(await screen.findByText("Couldn't load payments.")).toBeTruthy();
    expect(await screen.findByText("Couldn't load Stripe.")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Retry" })[0]);
    await waitFor(() => expect(n("/stats")).toBe(2));
    fireEvent.click(screen.getAllByRole("button", { name: "Retry" }).at(-1)!);
    await waitFor(() => expect(n("/api/money")).toBe(2));
  });

  it("Hours: skeleton, then Couldn't load your hours and Retry", async () => {
    stub([["/hours", wait]]);
    const { unmount } = render(<HoursDesk />);
    expect(loading()).toBeTruthy();
    unmount();
    const n = stub([["/hours", down]]);
    render(<HoursDesk />);
    expect(await screen.findByText("Couldn't load your hours.")).toBeTruthy();
    retry();
    await waitFor(() => expect(n("/hours")).toBe(2));
  });

  it("Calendar: skeleton, the empty blocked line, and Couldn't load the calendar with Retry", async () => {
    sessionStorage.setItem("jg-deskcal", "0"); // the old page; the new one's states are in desk-calendar.test.tsx
    const props = { leads: [], size: "mid" as const, open: () => {}, setTab: () => {} };
    stub([["/api/calendar", wait]]);
    const a = render(<CalendarDesk {...props} tab="bookings" />);
    expect(loading()).toBeTruthy();
    a.unmount();
    stub([["/api/calendar", ok({ events: [], busy: [], extras: [] })]]);
    const b = render(<CalendarDesk {...props} tab="availability" />);
    expect(await screen.findByText("Nothing blocked these two months.")).toBeTruthy();
    b.unmount();
    const n = stub([["/api/calendar", down]]);
    render(<CalendarDesk {...props} tab="bookings" />);
    expect(await screen.findByText("Couldn't load the calendar.")).toBeTruthy();
    retry();
    await waitFor(() => expect(n("/api/calendar")).toBe(2));
  });

  it("Open lead panel: skeleton while the conversation loads, then Couldn't load and Retry", async () => {
    const sel = lead("a", { name: "Ana" });
    const panel = <OpenLeadPanel sel={sel} waiting={false} open={() => {}} snooze={() => {}} />;
    stub([["/api/leads", wait]]);
    const a = render(panel);
    expect(loading()).toBeTruthy();
    a.unmount();
    const n = stub([["/api/leads", down]]);
    render(panel);
    expect(await screen.findByText("Couldn't load the conversation.")).toBeTruthy();
    retry();
    await waitFor(() => expect(n("/api/leads?id=a")).toBe(2));
  });
});
