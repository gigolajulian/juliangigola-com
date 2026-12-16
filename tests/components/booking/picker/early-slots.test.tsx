import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { earlySlotsScript } from "@/components/booking/picker/early-slots";
import { forgetAllTimes, useSlots } from "@/components/booking/picker/use-slots";

const answer = { title: "Portraits", length: 60, where: true, slots: { "2026-12-20": ["2026-12-20T10:00:00-08:00"] } };
const ok = () => new Response(JSON.stringify(answer));
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const run = (cal: string) => new Function(earlySlotsScript(cal))();
const key = `juliangigola/consultation/${tz}`;

beforeEach(() => forgetAllTimes());
afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as Record<string, unknown>).__jgSlots;
});

describe("early times", () => {
  it("the picker takes over the request the page started, and asks once", async () => {
    const fetch = vi.fn(async () => ok());
    vi.stubGlobal("fetch", fetch);
    run("juliangigola/consultation");
    expect(fetch).toHaveBeenCalledTimes(1);
    const { result } = renderHook(() => useSlots("juliangigola", "consultation", tz));
    await act(() => result.current.load());
    expect(result.current.state).toBe("ready");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("asks for the same URL the picker would", async () => {
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () => ok());
    vi.stubGlobal("fetch", fetch);
    run("juliangigola/consultation");
    const early = fetch.mock.calls[0][0];
    delete (window as unknown as Record<string, unknown>).__jgSlots;
    const { result } = renderHook(() => useSlots("juliangigola", "consultation", tz));
    await act(() => result.current.load());
    expect(fetch.mock.calls[1][0]).toBe(early);
  });

  it("asks again when the early request got no answer", async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error("timeout")).mockImplementation(async () => ok());
    vi.stubGlobal("fetch", fetch);
    run("juliangigola/consultation");
    expect((window as unknown as Record<string, Record<string, unknown>>).__jgSlots[key]).toBeTruthy();
    const { result } = renderHook(() => useSlots("juliangigola", "consultation", tz));
    await act(() => result.current.load());
    expect(result.current.state).toBe("ready");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("lists a deposit session in Pacific, as the picker does", () => {
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () => ok());
    vi.stubGlobal("fetch", fetch);
    run("juliangigola/portraits");
    expect(String(fetch.mock.calls[0]?.[0])).toContain("timeZone=America%2FLos_Angeles");
  });
});
