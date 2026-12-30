import { expect, it, vi, type Mock } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { InvoicesDesk } from "@/components/leads/invoices";
import { deskCall, sendLeadPatch } from "@/lib/leads/lead-desk";
import { HttpError } from "@/lib/http";
import { lead } from "./leads-fixtures";

vi.mock("@/lib/leads/lead-desk", async (actual) => ({
  ...(await actual<typeof import("@/lib/leads/lead-desk")>()),
  deskCall: vi.fn(),
  sendLeadPatch: vi.fn(),
}));
// The page's own save is what is tested: the picker and the sheet are a plain select and a Save button.
vi.mock("@astryxdesign/core/Selector", () => ({
  Selector: ({ onChange, options }: { onChange: (v: string) => void; options: { value: string; label: string }[] }) => (
    <select aria-label="Who is it for" onChange={(e) => onChange(e.target.value)}>
      <option />
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}));
vi.mock("@/components/leads/paper-sheet", async (actual) => ({
  ...(await actual<typeof import("@/components/leads/paper-sheet")>()),
  PaperSheet: ({ patch }: { patch: (b: object) => Promise<unknown> }) => <button onClick={() => patch({ invoice: {} }).catch(() => {})}>Save</button>,
}));

it("a save refused as out of date reads the lead again, so the next press goes through", async () => {
  let rev = 3;
  (deskCall as unknown as Mock).mockImplementation(async ({ path }: { path: string }) =>
    path === "/invoices" ? { invoices: [] } : { lead: { ...lead("a"), rev, events: [] } },
  );
  const send = sendLeadPatch as unknown as Mock;
  send.mockImplementation(async (_id: string, _body: object, sent: number) => {
    if (sent !== rev) throw new HttpError("This lead changed on another screen.", 409);
    return { ...lead("a"), rev: ++rev, events: [] };
  });
  const changed = vi.fn();
  render(<InvoicesDesk leads={[lead("a")]} open={() => {}} changed={changed} />);
  fireEvent.click(await screen.findByRole("button", { name: "New invoice" }));
  fireEvent.change(await screen.findByLabelText("Who is it for"), { target: { value: "a" } });
  const save = await screen.findByRole("button", { name: "Save" });
  rev = 4; // another screen saved
  fireEvent.click(save);
  await vi.waitFor(() => expect(changed).toHaveBeenCalledWith(expect.objectContaining({ rev: 4 })));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() => expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ rev: 5 })));
  expect(send.mock.calls.map((c) => c[2])).toEqual([3, 4]);
});
