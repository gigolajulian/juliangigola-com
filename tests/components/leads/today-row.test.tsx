import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TodayDesk } from "@/components/leads/today";
import { lead } from "./leads-fixtures";

/* lib/flags/leadsios.ts, flipped per test: these tests are the earlier phone layout, so it starts off. */
const ios = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/flags/leadsios", () => ({
  get LEADS_IOS() {
    return ios.on;
  },
}));

afterEach(() => vi.unstubAllGlobals());

/* Today's rows and money tile (`components/leads/today.tsx`): the whole row opens the lead, its button is the quick action,
   and the money tile is what is owed, with the Stripe balance under it. */

const view = (events: { kind: string; id?: string }[]) => ({
  first: "2026-12-14T10:00:00.000Z",
  last: "2026-12-14T10:00:00.000Z",
  visits: 1,
  seconds: 0,
  devices: [],
  places: [],
  picks: [],
  looks: {},
  events: events.map((e, i) => ({ at: `2026-12-14T10:0${i}:00.000Z`, ...e })),
});
// Ana viewed two galleries: one file per event used to be one Today row each.
const proofs = [
  { token: "A", name: "Ana portraits", viewers: { "ana@x.com": { ...view([{ kind: "open" }, { kind: "open" }, { kind: "pick", id: "1" }, { kind: "pick", id: "2" }]), name: "Ana Ruiz" } } },
  {
    token: "B",
    name: "Ana finals",
    finals: [{ id: "f", file: "A1.jpg" }],
    viewers: { "ana@x.com": { ...view([{ kind: "open" }, { kind: "download", id: "f" }, { kind: "download", id: "all" }]), name: "Ana Ruiz" } },
  },
];

const stub = () =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(
        url.includes("/stats")
          ? { ledger: { outstanding: 90 } }
          : url.includes("/api/proof/list")
            ? { proofs }
            : url.includes("/api/money")
            ? { available: 24188, pending: 6087, txns: [], more: false }
            : url.includes("/api/traffic")
              ? { visits: 12, days: [] }
              : {},
      ),
    ),
  );

const draw = (open = vi.fn()) => {
  stub();
  render(<TodayDesk leads={[lead("ana", { name: "Ana Ruiz", unread: true })]} size="wide" open={open} show={() => {}} />);
  return open;
};

describe("TodayDesk", () => {
  it("opens the lead when its name is clicked", () => {
    const open = draw();
    fireEvent.click(screen.getByText("Ana Ruiz"));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0].id).toBe("ana");
  });

  it("opens the lead once from the row's button, not twice", () => {
    const open = draw();
    fireEvent.click(screen.getByRole("button", { name: /Reply/ }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("shows what is owed, with the Stripe balance as the small line", async () => {
    draw();
    expect(await screen.findByText("$90")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("owed · $241.88 in Stripe")).toBeTruthy());
  });

  it("shows gallery activity as one row per client, with a summary, and opens the lead", async () => {
    const open = draw();
    const summary = await screen.findByText(/opened 3, picked 2, downloaded 2/);
    // one row for Ana in the activity list, not one per event or per gallery
    expect(screen.getAllByText(/opened \d/).length).toBe(1);
    fireEvent.click(summary);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0].id).toBe("ana");
  });

  /* A phone's Your move with long content: the name clamps to two lines, the age stays one line, and a long next step
     clips inside a capped box, so a row never grows wider than the screen (Julian, iPhone: "the UI starts breaking"). */
  it("clamps a long name and a long next step instead of widening the row", () => {
    stub();
    const name = "Alexandria Montgomery-Fitzgerald-Van Der Westhuizen III";
    const step = "Call back about the venue walkthrough, the second shooter contract and the deposit invoice before Friday noon";
    const past = new Date(Date.now() - 3600e3).toISOString();
    render(<TodayDesk leads={[lead("al", { name, stage: "Quoted", due: past, dueText: step })]} size="phone" open={() => {}} show={() => {}} />);
    expect(screen.getByText(name).style.webkitLineClamp).toBe("2");
    const btn = screen.getByRole("button", { name: new RegExp(step.slice(0, 20)) });
    expect(btn.parentElement?.style.maxWidth).toBe("8rem");
    expect(btn.style.minWidth).toBe("0px");
  });
});

describe("TodayDesk numbers while refreshing", () => {
  it("shows the last traffic answer on a second mount before the fetch resolves", async () => {
    stub();
    const first = render(<TodayDesk leads={[]} size="wide" open={() => {}} show={() => {}} />);
    await waitFor(() => expect(screen.getByText("12")).toBeTruthy());
    first.unmount();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<TodayDesk leads={[]} size="wide" open={() => {}} show={() => {}} />);
    expect(screen.getByText("12")).toBeTruthy();
  });
});
