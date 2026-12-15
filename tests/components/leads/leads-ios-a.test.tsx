import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

/* lib/flags/leadsios.ts, flipped per test. */
const ios = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/flags/leadsios", () => ({
  get LEADS_IOS() {
    return ios.on;
  },
}));

import { LeadsDesk } from "@/components/leads/desk";
import { cutWords, LeadRow } from "@/components/leads/lead-row";
import { LeadSheets, type SheetReq } from "@/components/leads/sheets";
import { TodayDesk } from "@/components/leads/today";
import { lead } from "./leads-fixtures";

// jsdom has no modal dialogs (a bottom sheet is one).
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  ios.on = true;
});

const phoneQuery = () => {
  const mm = window.matchMedia;
  window.matchMedia = ((q: string) => ({ ...mm(q), matches: q.includes("max-width: 760px") })) as typeof window.matchMedia;
  return () => void (window.matchMedia = mm);
};

const answer = (leads: unknown[], extra: (url: string) => unknown = () => undefined) =>
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      Promise.resolve(
        Response.json(
          extra(url) ?? (url.includes("templates") ? { templates: [] } : url.includes("traffic") ? { visits: 0, days: [] } : { leads }),
        ),
      ),
    ),
  );

describe("cutWords", () => {
  const fitsIn = (n: number) => (s: string) => s.length <= n;
  it("keeps what fits", () => expect(cutWords("Ana Ruiz", fitsIn(20))).toBe("Ana Ruiz"));
  it("cuts on a whole word and adds an ellipsis", () => {
    const out = cutWords("Marisol Kowalczyk-Delacroix and Devendra Ramanathan", fitsIn(30));
    expect(out).toBe("Marisol Kowalczyk-Delacroix…");
    expect(out.length).toBeLessThanOrEqual(30);
  });
  it("drops a comma before the ellipsis", () => expect(cutWords("Hello, there friend", fitsIn(8))).toBe("Hello…"));
  it("falls back to the first word when even that is too long", () => expect(cutWords("Supercalifragilistic one", fitsIn(3))).toBe("Supercalifragilistic…"));
});

describe("LeadRow", () => {
  it("is the phone row: the name, the stage, the next step as one teal line, and it opens the lead", () => {
    const open = vi.fn();
    const l = lead("ana", { name: "Ana Ruiz", kind: "portrait", stage: "Inquiry", unread: true });
    render(<LeadRow l={l} open={open} />);
    expect(screen.getByText("Ana Ruiz")).toBeTruthy();
    expect(screen.getByText("Reply")).toBeTruthy();
    fireEvent.click(screen.getByText("Ana Ruiz"));
    expect(open).toHaveBeenCalledWith(l);
  });
});

describe("Today's rows on a phone", () => {
  const draw = () => {
    answer([]);
    render(<TodayDesk leads={[lead("ana", { name: "Ana Ruiz", unread: true })]} size="phone" open={() => {}} show={() => {}} />);
  };
  it("with the flag on is one row with no button of its own", () => {
    draw();
    expect(screen.getByText("Ana Ruiz")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
  });
  it("with the flag off keeps the row's button", () => {
    ios.on = false;
    draw();
    expect(screen.getByRole("button", { name: /Reply/ })).toBeTruthy();
  });
});

describe("LeadsDesk on a phone", () => {
  const ana = lead("a", { name: "Ana", unread: true });
  const tabs = async () => within(await screen.findByRole("navigation", { name: "Desk" }));

  it("with the flag on, Money is a tab of its own and leaves More", async () => {
    const off = phoneQuery();
    try {
      answer([ana]);
      render(<LeadsDesk />);
      const bar = await tabs();
      expect(bar.getByRole("button", { name: /Money$/ })).toBeTruthy();
      fireEvent.click(bar.getByRole("button", { name: /More$/ }));
      await screen.findByText("Numbers");
      expect(screen.getAllByText("Money")).toHaveLength(1); // the tab's own label, not a row of More
      // Money's own page, with its Stripe, Invoices and Licences tab row, is not pushed over More
      fireEvent.click(bar.getByRole("button", { name: /Money$/ }));
      expect((await screen.findAllByText("Invoices")).length).toBeGreaterThan(0);
    } finally {
      off();
    }
  });

  it("with the flag off draws the earlier tab bar", async () => {
    ios.on = false;
    const off = phoneQuery();
    try {
      answer([ana]);
      render(<LeadsDesk />);
      const bar = await tabs();
      expect(bar.queryByRole("button", { name: /Money$/ })).toBeNull();
      expect(bar.getAllByRole("button")).toHaveLength(4);
    } finally {
      off();
    }
  });

  it("New lead opens a sheet over the page, not a page of its own", async () => {
    const off = phoneQuery();
    try {
      answer([ana]);
      render(<LeadsDesk />);
      fireEvent.click(await screen.findByRole("button", { name: "Leads" }));
      fireEvent.click(await screen.findByRole("button", { name: "New lead" }));
      const sheet = await screen.findByRole("dialog", { name: "New lead" });
      expect(within(sheet).getByRole("button", { name: "Cancel" })).toBeTruthy();
      // the lists are still behind it
      expect(screen.getAllByText("Ana").length).toBeGreaterThan(0);
    } finally {
      off();
    }
  });
});

describe("LeadSheets", () => {
  const ana = lead("a", { name: "Ana Ruiz", stage: "Inquiry" });
  const host = (req: SheetReq, extra: Partial<React.ComponentProps<typeof LeadSheets>> = {}) => {
    const close = vi.fn();
    const move = vi.fn();
    render(
      <LeadSheets
        req={req}
        close={close}
        leads={[ana]}
        templates={[]}
        draftOf={() => null}
        openDraft={vi.fn()}
        move={move}
        added={vi.fn()}
        openLead={vi.fn()}
        {...extra}
      />,
    );
    return { close, move };
  };

  it("Move stage lists the stages and sends the one tapped", async () => {
    const { close, move } = host({ kind: "move", lead: ana });
    const sheet = await screen.findByRole("dialog", { name: "Move stage" });
    fireEvent.click(within(sheet).getByText("Quoted"));
    expect(move).toHaveBeenCalledWith(ana, "Quoted");
    expect(close).toHaveBeenCalled();
  });

  it("Move stage on the stage it is already in changes nothing", async () => {
    const { move } = host({ kind: "move", lead: ana });
    const sheet = await screen.findByRole("dialog", { name: "Move stage" });
    fireEvent.click(within(sheet).getByText("Inquiry"));
    expect(move).not.toHaveBeenCalled();
  });

  it("Call offers the number from the full lead", async () => {
    answer([], (url) => (url.includes("?id=a") ? { lead: { ...ana, phone: "(408) 555-0142", events: [] } } : undefined));
    host({ kind: "call", lead: ana });
    const sheet = await screen.findByRole("dialog", { name: "Call Ana" });
    await waitFor(() => expect(within(sheet).getByText("(408) 555-0142")).toBeTruthy());
    expect(within(sheet).getByText("(408) 555-0142").closest("a")?.getAttribute("href")).toBe("tel:4085550142");
  });

  it("Reply opens the compose sheet once the lead is in", async () => {
    answer([], (url) => (url.includes("?id=a") ? { lead: { ...ana, events: [] } } : undefined));
    host({ kind: "reply", lead: ana });
    const sheet = await screen.findByRole("dialog", { name: "Reply to Ana" });
    expect(within(sheet).getByRole("button", { name: "Send" })).toBeTruthy();
  });

  it("Reply goes to the Mail draft when the reply desk holds one", async () => {
    answer([], () => ({ lead: { ...ana, events: [] } }));
    const openDraft = vi.fn();
    const { close } = host({ kind: "reply", lead: ana }, { draftOf: () => ({ id: "d1" }) as never, openDraft });
    await waitFor(() => expect(openDraft).toHaveBeenCalledWith("d1"));
    expect(close).toHaveBeenCalled();
  });
});
