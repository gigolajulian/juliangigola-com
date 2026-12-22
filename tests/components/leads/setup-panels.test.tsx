import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DeviceDesk, TemplatesDesk } from "@/components/leads/setup-panels";
import { deskCall } from "@/lib/leads/lead-desk";

vi.mock("@/lib/leads/lead-desk", async (actual) => ({ ...(await actual<typeof import("@/lib/leads/lead-desk")>()), deskCall: vi.fn() }));
// The desk fetch, faked per test.
const call = deskCall as unknown as Mock;

describe("TemplatesDesk", () => {
  it("saves the edited list with a PUT to /templates", async () => {
    call.mockImplementation(async (o: { body?: string }) => JSON.parse(o.body!));
    const saved = vi.fn();
    render(<TemplatesDesk templates={[]} saved={saved} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a template" }));
    fireEvent.click(screen.getByRole("button", { name: "Save templates" }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    expect(saved.mock.calls[0][0][0]).toMatchObject({ name: "New template" });
    expect(call.mock.calls[0][0]).toMatchObject({ path: "/templates", method: "PUT" });
  });

  it("posts the waitlist test to /waitlist-test with no address, and says where it went", async () => {
    call.mockReset();
    call.mockResolvedValue({ ok: true });
    render(<TemplatesDesk templates={[]} saved={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Send test" }));
    expect(screen.getByText("Sending…")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Sent to hello@")).toBeTruthy());
    expect(call).toHaveBeenCalledTimes(1);
    expect(call.mock.calls[0][0]).toEqual({ path: "/waitlist-test", method: "POST" });
  });

  it("shows the error when the test mail fails", async () => {
    call.mockReset();
    call.mockRejectedValue(new Error("The mail was refused."));
    render(<TemplatesDesk templates={[]} saved={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Send test" }));
    await waitFor(() => expect(screen.getByText("The mail was refused.")).toBeTruthy());
  });

  it("cannot save, or add, before the list is in: a save replaces every saved reply", () => {
    call.mockReset();
    const retry = vi.fn();
    render(<TemplatesDesk templates={[]} saved={() => {}} ready={false} error="Saved replies did not load." retry={retry} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a template" }));
    fireEvent.click(screen.getByRole("button", { name: "Save templates" }));
    expect(call).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("shows why the list did not load", () => {
    render(<TemplatesDesk templates={[]} saved={() => {}} error="Templates did not load. Saving now would replace them." />);
    expect(screen.getByText("Templates did not load. Saving now would replace them.")).toBeTruthy();
  });
});

describe("DeviceDesk haptic test", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("has one Try button, no variant buttons and no native switch", () => {
    vi.stubGlobal("navigator", {});
    render(<DeviceDesk reload={() => {}} signOut={() => {}} />);
    expect(screen.getByRole("button", { name: "Try" })).toBeTruthy();
    for (const n of ["1", "2", "3", "5"]) expect(screen.queryByRole("button", { name: n })).toBeNull();
    expect(screen.queryByText("4 native switch")).toBeNull();
    expect(screen.getByText("Plays the tick the peek uses, and shows what this phone did.")).toBeTruthy();
  });

  it("Try plays the switch tick inside the tap and shows the readout", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)", userActivation: { isActive: true } });
    const clicks = vi.spyOn(HTMLLabelElement.prototype, "click");
    render(<DeviceDesk reload={() => {}} signOut={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Try" }));
    expect(clicks).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/^switch yes · click sent · flipped yes · vibrate no · iOS 18\.2 · switch attr (yes|no) · activation yes$/)).toBeTruthy();
  });

  it("vibrates instead where navigator.vibrate exists", () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal("navigator", { vibrate });
    render(<DeviceDesk reload={() => {}} signOut={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Try" }));
    expect(vibrate).toHaveBeenCalledWith(10);
    expect(screen.getByText(/^vibrate yes/)).toBeTruthy();
  });
});
