import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TodayDesk } from "@/components/leads/today";
import { lead } from "./leads-fixtures";

afterEach(() => vi.unstubAllGlobals());

/* Today's rows and money tile (`components/leads/today.tsx`): the whole row opens the lead, its button is the quick action,
   and the money tile is what is owed, with the Stripe balance under it. */

const stub = () =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(
        url.includes("/stats")
          ? { ledger: { outstanding: 90 } }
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
});
