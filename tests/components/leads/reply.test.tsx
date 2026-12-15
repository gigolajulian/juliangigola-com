import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { draftFor, MailDesk, splitMarks, type DeskMail } from "@/components/leads/reply";
import { UNDO_S } from "@/components/leads/compose";
import { deskCall } from "@/lib/leads/lead-desk";

vi.mock("@/lib/leads/lead-desk", async (actual) => ({ ...(await actual<typeof import("@/lib/leads/lead-desk")>()), deskCall: vi.fn() }));
const call = deskCall as unknown as Mock;

const MAIL: DeskMail[] = [
  {
    id: "g1",
    thread: "t1",
    category: "portrait",
    state: "new",
    received: Date.now() - 60_000,
    body: { from: "sam@example.com", name: "Sam Lee", subject: "A portrait session", text: "Could we shoot in March?" },
  },
];
const DRAFT = "Hi Sam,\n\nThe session is [[$900]] and runs [[2 hours]].\n\nBest,";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  call.mockReset();
});

describe("draftFor", () => {
  const m = (state: DeskMail["state"], from: string) => ({ ...MAIL[0], id: `${state}${from}`, state, body: { ...MAIL[0].body, from } });
  it("finds the newest drafted mail from the lead's address, else null", () => {
    const list = [m("new", "sam@example.com"), m("drafted", "Sam@Example.com"), m("drafted", "other@example.com")];
    expect(draftFor(list, "sam@example.com")?.id).toBe("draftedSam@Example.com");
    expect(draftFor([m("new", "sam@example.com")], "sam@example.com")).toBeNull();
    expect(draftFor(null, "sam@example.com")).toBeNull();
  });
});

describe("splitMarks", () => {
  it("splits marked facts from plain text, brackets dropped", () => {
    expect(splitMarks("a [[$9]] b")).toEqual([
      { text: "a ", mark: false },
      { text: "$9", mark: true },
      { text: " b", mark: false },
    ]);
    expect(splitMarks("plain")).toEqual([{ text: "plain", mark: false }]);
  });
});

async function opened() {
  call.mockResolvedValue({ draft: { text: DRAFT, template: false }, learned: [] });
  render(<MailDesk mail={MAIL} reload={() => {}} size="wide" />);
  return screen.findByRole("textbox", { name: "Reply text" });
}

describe("MailDesk", () => {
  it("opens the first email and shows its marks as highlights, as text", async () => {
    const box = await opened();
    expect(call.mock.calls[0][0]).toMatchObject({ path: "/desk", method: "POST", body: JSON.stringify({ id: "g1", do: "open" }) });
    expect([...box.querySelectorAll("mark")].map((m) => m.textContent)).toEqual(["$900", "2 hours"]);
    expect(box.textContent).not.toContain("[[");
    expect(screen.getByText("Marked lines are facts. Check them.")).toBeTruthy();
  });

  it("Undo inside the 20 s sends nothing", async () => {
    await opened();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByText(`Sending to Sam in ${UNDO_S} s`)).toBeTruthy();
    act(() => void vi.advanceTimersByTime(10_000));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    act(() => void vi.advanceTimersByTime(30_000));
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText("Not sent. The draft is still here.")).toBeTruthy();
  });

  it("sends the text he saw once the 20 s run out", async () => {
    await opened();
    const fetch = vi.fn(async () => Response.json({ status: "sent" }));
    vi.stubGlobal("fetch", fetch);
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    act(() => void vi.advanceTimersByTime(UNDO_S * 1000 - 500));
    expect(fetch).not.toHaveBeenCalled();
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/leads/desk");
    expect(JSON.parse(String(init.body))).toMatchObject({ id: "g1", do: "send", text: "Hi Sam,\n\nThe session is $900 and runs 2 hours.\n\nBest," });
  });
});
