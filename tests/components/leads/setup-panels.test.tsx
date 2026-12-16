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

  it("shows why the list did not load", () => {
    render(<TemplatesDesk templates={[]} saved={() => {}} error="Templates did not load. Saving now would replace them." />);
    expect(screen.getByText("Templates did not load. Saving now would replace them.")).toBeTruthy();
  });
});

describe("DeviceDesk haptic test", () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("sets the variant and plays the switch tick inside the tap", () => {
    vi.stubGlobal("navigator", {});
    const clicks = vi.spyOn(HTMLLabelElement.prototype, "click");
    render(<DeviceDesk reload={() => {}} signOut={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "2" }));
    expect(localStorage.getItem("jg-haptic")).toBe("2");
    expect(clicks).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Try" }));
    expect(clicks).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Which tick the peek plays on this phone. 1 on touch, 2 on lift, 3 both, 4 the switch here, 5 a soft click sound.")).toBeTruthy();
  });

  it("shows the variant before any tap, then a readout line after each", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)", userActivation: { isActive: true } });
    render(<DeviceDesk reload={() => {}} signOut={() => {}} />);
    expect(screen.getByText("variant 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    const line = screen.getByText(/^variant 3 · switch yes/).textContent!;
    expect(line).toMatch(/^variant 3 · switch yes · click sent · flipped yes · vibrate no · iOS 18\.2 · switch attr (yes|no) · activation yes$/);
    fireEvent.click(screen.getByRole("button", { name: "Try" }));
    expect(screen.getByText(/^variant 3 · switch yes/)).toBeTruthy();
  });

  it("reports vibrate and no iOS on Android", () => {
    vi.stubGlobal("navigator", { vibrate: vi.fn(() => true), userAgent: "Android" });
    render(<DeviceDesk reload={() => {}} signOut={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "1" }));
    expect(screen.getByText(/^variant 1 · vibrate yes · iOS no · /)).toBeTruthy();
  });

  it("renders a visible native switch, 44 px tall, that selects variant 4 and updates the readout", () => {
    vi.stubGlobal("navigator", { userAgent: "x" });
    render(<DeviceDesk reload={() => {}} signOut={() => {}} />);
    const sw = screen.getByRole("checkbox") as HTMLInputElement;
    expect(sw.hasAttribute("switch")).toBe(true);
    expect(sw.closest("label")!.style.minHeight).toBe("44px");
    expect(screen.getByText("4 native switch")).toBeTruthy();
    fireEvent.click(sw);
    expect(localStorage.getItem("jg-haptic")).toBe("4");
    expect(screen.getByText(/^variant 4 · native switch on · vibrate no/)).toBeTruthy();
    fireEvent.click(sw);
    expect(screen.getByText(/native switch off/)).toBeTruthy();
  });

  it("5 plays the audio click at once and says whether the context was unlocked", () => {
    vi.stubGlobal("navigator", {});
    const o = { frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    const g = { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
    vi.stubGlobal("AudioContext", function () {
      return { state: "running", currentTime: 0, destination: {}, resume: vi.fn(), createOscillator: () => o, createGain: () => g };
    });
    render(<DeviceDesk reload={() => {}} signOut={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "5" }));
    expect(localStorage.getItem("jg-haptic")).toBe("5");
    expect(o.start).toHaveBeenCalled();
    expect(screen.getByText(/^variant 5 · audio running · vibrate no/)).toBeTruthy();
  });

  it("vibrates instead where navigator.vibrate exists", () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal("navigator", { vibrate });
    render(<DeviceDesk reload={() => {}} signOut={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "1" }));
    expect(vibrate).toHaveBeenCalledWith(10);
    expect(localStorage.getItem("jg-haptic")).toBe("1");
  });
});
