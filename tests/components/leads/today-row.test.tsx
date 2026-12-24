import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TodayDesk } from "@/components/leads/today";
import { lead } from "./leads-fixtures";
import { callOrShoot } from "@/components/leads/today";

/* lib/flags/leadsios.ts, flipped per test: these tests are the earlier phone layout, so it starts off. */
const ios = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/flags/leadsios", () => ({
  get LEADS_IOS() {
    return ios.on;
  },
}));

afterEach(() => vi.unstubAllGlobals());

/* Today's rows and glance (`components/leads/today.tsx`): the whole row opens the lead, its button is the quick action,
   the cards count replies owed, late and new, and Next up today names what is still to come. */

const stub = () =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(
        url.includes("/stats")
          ? { ledger: { outstanding: 90 } }
          : url.includes("/api/traffic")
            ? { visits: 12, days: [] }
            : {},
      ),
    ),
  );

const NOW_ISO = "2026-12-15T17:30:00.000Z";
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

  it("shows what is owed and the week's visits on one quiet line, and no gallery activity", async () => {
    draw();
    expect(await screen.findByText(/Owed \$90 · Visits, 7 d 12/)).toBeTruthy();
    expect(screen.queryByText("GALLERY ACTIVITY")).toBeNull();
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

describe("TodayDesk glance", () => {
  const NOW = Date.parse("2026-12-15T18:00:00Z"); // 10:00 Pacific
  const old = "2026-12-12T18:00:00.000Z";
  afterEach(() => vi.useRealTimers());
  const glance = (leads: ReturnType<typeof lead>[], size: "wide" | "phone" = "wide") => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    stub();
    return render(<TodayDesk leads={leads} size={size} open={() => {}} show={() => {}} />);
  };

  it("counts replies owed, late and new, with the oldest wait named", () => {
    glance([
      lead("a", { name: "Theo Marsh", stage: "Replied", stageAt: NOW_ISO, lastAt: old, mail: { in: true, at: old }, unread: true }),
      lead("b", { name: "Ana Ruiz", stage: "Replied", stageAt: NOW_ISO, lastAt: NOW_ISO, mail: { in: true, at: NOW_ISO } }),
      lead("c", { name: "Bo Lee", stage: "Inquiry", stageAt: old, lastAt: old, unread: true }),
    ]);
    expect(screen.getByRole("button", { name: "2 replies owed" }).parentElement!.textContent).toContain("oldest 3 d, Theo");
    expect(screen.getByRole("button", { name: "1 late" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "2 new" })).toBeTruthy();
  });

  it("names the next booking still to come today, and what follows", () => {
    glance([
      lead("a", { name: "Samir Haddad", stage: "Confirmed", when: "2026-12-16T00:30:00Z", contract: "Signed", release: "Signed" }),
      lead("b", { name: "Remy Okafor", stage: "Call booked", when: "2026-12-16T02:00:00Z" }),
      lead("c", { name: "Done Already", stage: "Confirmed", when: "2026-12-15T17:00:00Z", contract: "Signed", release: "Signed" }),
    ]);
    const card = screen.getByText("Next up today").closest("div")!.parentElement!;
    expect(card.textContent).toContain("4:30 pm");
    expect(card.textContent).toContain("Samir Haddad · Shoot");
    expect(card.textContent).toContain("then a call at 6 pm");
    expect(card.textContent).not.toContain("Done Already");
  });

  it("says Nothing booked when today is done, and points at the next day with something", () => {
    glance([
      lead("c", { name: "Done Already", stage: "Confirmed", when: "2026-12-15T17:00:00Z", contract: "Signed", release: "Signed" }),
      lead("d", { name: "Priya Nair", stage: "Call booked", when: "2026-12-17T20:00:00Z" }),
    ]);
    const card = screen.getByText("Next up today").closest("div")!.parentElement!;
    expect(card.textContent).toContain("Nothing booked");
    expect(card.textContent).toContain(`Thu: Priya Nair · ${callOrShoot(lead("d", { stage: "Call booked" }))}`);
  });
});

describe("TodayDesk numbers while refreshing", () => {
  it("shows the last traffic answer on a second mount before the fetch resolves", async () => {
    stub();
    const first = render(<TodayDesk leads={[]} size="wide" open={() => {}} show={() => {}} />);
    await waitFor(() => expect(screen.getByText(/Visits, 7 d 12/)).toBeTruthy());
    first.unmount();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<TodayDesk leads={[]} size="wide" open={() => {}} show={() => {}} />);
    expect(screen.getByText(/Visits, 7 d 12/)).toBeTruthy();
  });
});

describe("Gone quiet", () => {
  // stageAt is NOW_ISO, so the desk's clock must read NOW_ISO too.
  beforeEach(() => vi.useFakeTimers({ now: Date.parse(NOW_ISO), toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());
  const quietLead = (id: string, name: string, days: number) =>
    lead(id, { name, stage: "Replied", stageAt: NOW_ISO, mail: { in: false, at: new Date(Date.now() - days * 86400e3).toISOString() } });

  it("lists leads he wrote last 3 d ago or more, longest silence first, in the shared row with the days at its end", () => {
    stub();
    const open = vi.fn();
    render(<TodayDesk leads={[quietLead("a", "Old Ana", 9), quietLead("b", "New Bo", 4), quietLead("c", "Fresh Cy", 1)]} size="phone" open={open} show={() => {}} />);
    expect(screen.getByText("Gone quiet")).toBeTruthy();
    const names = screen.getAllByText(/Old Ana|New Bo|Fresh Cy/).map((n) => n.textContent);
    expect(names).toEqual(["Old Ana", "New Bo"]);
    expect(screen.getByText("4 d")).toBeTruthy();
    expect(screen.getByText("9 d")).toBeTruthy();
    fireEvent.click(screen.getByText("New Bo"));
    expect(open.mock.calls[0][0].id).toBe("b");
  });

  it("shows a quiet lead once at desktop size, not again under Waiting on them", () => {
    stub();
    render(<TodayDesk leads={[quietLead("a", "Old Ana", 9)]} size="wide" open={() => {}} show={() => {}} />);
    expect(screen.getByText("Gone quiet")).toBeTruthy();
    expect(screen.getAllByText("Old Ana")).toHaveLength(1);
  });

  it("hides the section when nobody has gone quiet", () => {
    stub();
    render(<TodayDesk leads={[quietLead("c", "Fresh Cy", 1)]} size="phone" open={() => {}} show={() => {}} />);
    expect(screen.queryByText("Gone quiet")).toBeNull();
  });
});
