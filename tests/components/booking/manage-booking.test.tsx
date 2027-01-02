import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ManageBooking, type Managed } from "@/components/booking/manage-booking";

// The picker fetches times on its own; it is not what is under test here.
vi.mock("@/components/booking/picker/time-picker", () => ({ TimePicker: () => <p>picker</p> }));

afterEach(() => vi.unstubAllGlobals());

const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
const booking: Managed = {
  id: "b1",
  slug: "portraits",
  session: "Portraits",
  start: inDays(5),
  end: inDays(5),
  firstStart: undefined,
  where: undefined,
  moves: 0,
  fee: undefined,
  paid: true,
  deposit: undefined,
  cancelled: false,
};

describe("ManageBooking", () => {
  const mini: Managed = { ...booking, slug: "minis", session: "Valentine's minis", deposit: 150, fee: 10, full: true };
  const noDepositRules = () => expect(document.body.textContent).not.toMatch(/deposit|48 hours|90%|70%|booking fee/i);

  it("a mini 8 days out: the whole payment back, no booking fee, and the policy line", () => {
    const { unmount } = render(<ManageBooking booking={{ ...mini, start: inDays(8) }} token="t" open="cancel" />);
    expect(screen.getByText("It’s 7 days or more before your session, so your $150 payment is refunded to your card.")).toBeTruthy();
    noDepositRules();
    unmount();
    render(<ManageBooking booking={{ ...mini, start: inDays(8) }} token="t" />);
    expect(
      screen.getByText(
        "Refundable up to 7 days before. After that, move your time once or send someone in your place. To send someone in your place, reply to your confirmation email with their name.",
      ),
    ).toBeTruthy();
    noDepositRules();
  });

  it("a mini 6 days out: nothing back, but one move or someone in its place", () => {
    const { unmount } = render(<ManageBooking booking={{ ...mini, start: inDays(6) }} token="t" open="cancel" />);
    expect(
      screen.getByText(
        "It’s under 7 days before your session, so the $150 payment is not refunded. You can move your time once instead. To send someone in your place, reply to your confirmation email with their name.",
      ),
    ).toBeTruthy();
    noDepositRules();
    unmount();
    render(<ManageBooking booking={{ ...mini, start: inDays(6) }} token="t" open="reschedule" />);
    expect(screen.getByText("picker")).toBeTruthy();
    expect(
      screen.getByText("Your $150 payment moves with it. A mini moves once, so the time you pick stays. It is no longer refundable."),
    ).toBeTruthy();
    noDepositRules();
  });

  it("a mini moved once: no second move, from the link or the page", () => {
    const moved: Managed = { ...mini, start: inDays(6), firstStart: inDays(6), moves: 1 };
    render(<ManageBooking booking={moved} token="t" open="reschedule" />);
    expect(screen.queryByText("picker")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reschedule" })).toBeNull();
    expect(screen.getByText(/This mini session has been moved once, so it can no longer be moved\./)).toBeTruthy();
    noDepositRules();
  });

  it("a normal session moved once can still move again", () => {
    render(<ManageBooking booking={{ ...booking, moves: 1 }} token="t" />);
    expect(screen.getByRole("button", { name: "Reschedule" })).toBeTruthy();
    expect(screen.getByText("You can move this booking one more time, until 24 hours before it.")).toBeTruthy();
  });

  it("cancels with the refund spelled out first", async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ record: { ...booking, cancelled: true }, refunded: true }), { status: 200 })),
    );
    vi.stubGlobal("fetch", fetch);
    render(<ManageBooking booking={booking} token="t" />);
    expect(screen.getByRole("heading", { name: "Portraits" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText(/48 hours or more before your session/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    expect(await screen.findByText(/deposit is on its way back/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Book another time" }).getAttribute("href")).toBe("/book");
    expect(fetch).toHaveBeenCalledWith("/api/booking/b1", expect.objectContaining({ method: "POST" }));
  });

  it("30 hours out: says 70% goes back before the cancel, and what the server sent after", async () => {
    const soon: Managed = { ...booking, start: new Date(Date.now() + 30 * 36e5).toISOString(), deposit: 200 };
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify({ record: { ...soon, cancelled: true }, refunded: true, back: 140 }), { status: 200 })),
      ),
    );
    render(<ManageBooking booking={soon} token="t" open="cancel" />);
    expect(screen.getByText(/\$140 of your \$200 deposit is refunded to your card and \$60 is kept/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    expect(await screen.findByText(/\$140 of your \$200 deposit is on its way back/)).toBeTruthy();
  });

  it("prints a refund's cents: 90% and 70% of a $375 deposit", () => {
    const { unmount } = render(<ManageBooking booking={{ ...booking, fee: 10, deposit: 375 }} token="t" open="cancel" />);
    expect(screen.getByText(/\$337\.50 of your \$375 deposit is refunded to your card\. \$37\.50 is kept as the booking fee/)).toBeTruthy();
    unmount();
    const soon = new Date(Date.now() + 30 * 36e5).toISOString();
    render(<ManageBooking booking={{ ...booking, start: soon, fee: 10, deposit: 375 }} token="t" open="cancel" />);
    expect(screen.getByText(/\$262\.50 of your \$375 deposit is refunded to your card and \$112\.50 is kept/)).toBeTruthy();
  });

  it("a gift booking: the code comes back, never a card, before the cancel and on the move", () => {
    const gift = { ...booking, gift: true, deposit: 250 } as Managed;
    const { unmount } = render(<ManageBooking booking={gift} token="t" open="cancel" />);
    expect(screen.getByText(/your gift code comes back in full and works again\. Nothing goes to a card/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/refunded to your card/);
    unmount();
    const r = render(
      <ManageBooking booking={{ ...gift, start: new Date(Date.now() + 10 * 36e5).toISOString() }} token="t" open="cancel" />,
    );
    expect(screen.getByText(/your gift code stays used/)).toBeTruthy();
    r.unmount();
    render(<ManageBooking booking={gift} token="t" open="reschedule" />);
    expect(screen.getByText(/Your gift code moves with it/)).toBeTruthy();
  });

  it("a booking with the fee: 90% back a week out, and no Reschedule inside the last day", () => {
    const { unmount } = render(<ManageBooking booking={{ ...booking, fee: 10, deposit: 250 }} token="t" open="cancel" />);
    expect(screen.getByText(/\$225 of your \$250 deposit is refunded to your card\. \$25 is kept as the booking fee/)).toBeTruthy();
    unmount();
    render(<ManageBooking booking={{ ...booking, start: new Date(Date.now() + 10 * 36e5).toISOString() }} token="t" open="reschedule" />);
    expect(screen.queryByText("picker")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reschedule" })).toBeNull();
    expect(screen.getByText(/Your session is less than 24 hours away, so it can no longer be moved/)).toBeTruthy();
  });

  it("says why a cancel was refused instead of calling every 409 a taken time", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: "This booking is already canceled." }), { status: 409 }))),
    );
    render(<ManageBooking booking={booking} token="t" open="cancel" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    expect(await screen.findByText("This booking is already canceled.")).toBeTruthy();
    expect(screen.queryByText(/just taken/)).toBeNull();
  });

  it("opens the picker from the reschedule link", () => {
    render(<ManageBooking booking={booking} token="t" open="reschedule" />);
    expect(screen.getByText("picker")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("button", { name: "Reschedule" })).toBeTruthy();
  });

  it("says a started session can no longer change", () => {
    render(<ManageBooking booking={{ ...booking, start: inDays(-1) }} token="t" />);
    expect(screen.getByText(/This session has started/)).toBeTruthy();
  });
});
