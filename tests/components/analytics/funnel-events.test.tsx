import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { endView, takeEvents } from "@/lib/analytics/track";

/* The funnel steps fire from where they happen, each once per page view:
   the picker's book, time, pay and paid, and the enquiry's contact and sent. */

const slots = vi.hoisted(() => ({ paid: true }));
vi.mock("@/components/booking/picker/use-slots", () => ({
  forgetTimes: () => {},
  useSlots: () => ({
    length: 60,
    needsWhere: false,
    session: "",
    days: null,
    state: "ready",
    paid: slots.paid,
    load: async () => {},
  }),
}));
vi.mock("@/lib/leads/enquiry-action", () => ({ submitEnquiry: vi.fn() }));

import { usePicker } from "@/components/booking/picker/use-picker";
import { useEnquiry } from "@/components/enquiry/flow";

beforeEach(() => {
  endView();
  takeEvents();
  slots.paid = true;
});
afterEach(() => history.replaceState(null, "", "/"));

const picker = (extra: object = {}) =>
  renderHook(() => usePicker({ path: "juliangigola/portraits", title: "Pick a time", fallback: null, ...extra }));

describe("picker funnel events", () => {
  it("fires book, time, pay and paid once each as the steps are reached, however often they redraw", () => {
    const { result, rerender } = picker();
    rerender();
    expect(takeEvents()).toEqual([["book", "portraits"]]);
    for (const step of ["form", "pay", "form", "pay", "done"] as const) act(() => result.current.setStep(step));
    rerender();
    expect(takeEvents()).toEqual([
      ["time", "portraits"],
      ["pay", "portraits"],
      ["paid", "portraits"],
    ]);
  });

  it("counts nothing for a free session or a reschedule", () => {
    slots.paid = false;
    const free = picker();
    act(() => free.result.current.setStep("done"));
    slots.paid = true;
    const resched = picker({ onPicked: () => {} });
    act(() => resched.result.current.setStep("pay"));
    expect(takeEvents()).toEqual([]);
  });
});

function Form() {
  const { state } = useEnquiry();
  return (
    <form>
      <input type="hidden" name="context" />
      <input aria-label="Name" />
      <p>{state.status}</p>
    </form>
  );
}

describe("enquiry funnel events", () => {
  it("fires contact on the first input only", () => {
    render(<Form />);
    const name = screen.getByLabelText("Name");
    fireEvent.input(name, { target: { value: "A" } });
    fireEvent.input(name, { target: { value: "An" } });
    expect(takeEvents()).toEqual([["contact", ""]]);
  });

  it("ignores inputs outside an enquiry form", () => {
    render(
      <>
        <Form />
        <input aria-label="Search" />
      </>,
    );
    fireEvent.input(screen.getByLabelText("Search"), { target: { value: "x" } });
    expect(takeEvents()).toEqual([]);
  });
});
