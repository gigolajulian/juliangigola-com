import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useLeadHistory } from "@/components/leads/swipe-back";

/* ?swipeback=1: an open lead is one history entry, so a browser back closes it and a close in the page takes it off. */
describe("useLeadHistory", () => {
  it("pushes one entry per open lead, and back closes it", () => {
    const push = vi.spyOn(history, "pushState");
    const close = vi.fn();
    const { rerender } = renderHook(({ open }) => useLeadHistory(true, open, close), { initialProps: { open: null as string | null } });
    rerender({ open: "a" });
    rerender({ open: "b" }); // another lead from the palette: still one entry
    expect(push).toHaveBeenCalledTimes(1);
    act(() => void dispatchEvent(new PopStateEvent("popstate")));
    expect(close).toHaveBeenCalledTimes(1);
    push.mockRestore();
  });

  it("takes its entry off when the lead closes in the page, without a second close", () => {
    const back = vi.spyOn(history, "back").mockImplementation(() => dispatchEvent(new PopStateEvent("popstate")));
    const close = vi.fn();
    const { rerender } = renderHook(({ open }) => useLeadHistory(true, open, close), { initialProps: { open: "a" as string | null } });
    rerender({ open: null });
    expect(back).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    back.mockRestore();
  });

  it("does nothing without the flag", () => {
    const push = vi.spyOn(history, "pushState");
    renderHook(() => useLeadHistory(false, "a", vi.fn()));
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });
});
