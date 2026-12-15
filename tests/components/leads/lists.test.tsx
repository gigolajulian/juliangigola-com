import { describe, expect, it, vi, type Mock } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AsideDesk, LicencesDesk } from "@/components/leads/lists";
import { deskCall } from "@/lib/leads/lead-desk";
import { iso, lead } from "./leads-fixtures";

vi.mock("@/lib/leads/lead-desk", async (actual) => ({ ...(await actual<typeof import("@/lib/leads/lead-desk")>()), deskCall: vi.fn() }));
// The desk fetch, faked per test.
const call = deskCall as unknown as Mock;

describe("LicencesDesk", () => {
  it("lists leads with a licence, soonest end first", () => {
    render(
      <LicencesDesk
        leads={[
          lead("Late", { licence: { use: "Web", end: "2027-06-01" } } as never),
          lead("None"),
          lead("Soon", { licence: { use: "Print", end: "2027-01-01" } } as never),
        ]}
        open={() => {}}
      />,
    );
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    expect(names.indexOf("Soon")).toBeLessThan(names.indexOf("Late"));
    expect(screen.queryByText("None")).toBeNull();
  });
});

describe("AsideDesk", () => {
  it("empties the trash only after the second press", async () => {
    call.mockImplementation(async () => ({}));
    const done = vi.fn();
    render(<AsideDesk leads={[lead("Gone", { trashedAt: iso })]} open={() => {}} done={done} tab="trash" setTab={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Empty trash" }));
    expect(call).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(call.mock.calls[0][0]).toEqual({ method: "DELETE" });
  });

  it("opens on the first list that has leads, under the Leads head, until one is picked", () => {
    render(<AsideDesk leads={[lead("Gone", { trashedAt: iso })]} open={() => {}} done={() => {}} tab={null} setTab={() => {}} />);
    expect(screen.getByRole("heading", { level: 1, name: "Leads" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Gone" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Empty trash" })).toBeTruthy();
  });
});
