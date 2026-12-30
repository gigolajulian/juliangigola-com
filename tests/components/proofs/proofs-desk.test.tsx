import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ProofsDesk } from "@/components/proofs/desk";

const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("ProofsDesk", () => {
  it("says nothing is waiting when there are no galleries", async () => {
    const fetchMock = reply({ proofs: [] });
    vi.stubGlobal("fetch", fetchMock);
    render(<ProofsDesk />);
    expect(await screen.findByRole("heading", { name: "Nothing waiting on clients" })).toBeTruthy();
    expect(screen.getByText(/No galleries yet/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/proof/list?all=1", expect.anything());
  });

  it("asks for the sign-in again when not signed in", async () => {
    vi.stubGlobal("fetch", reply({ error: "Not authorized." }, 401));
    render(<ProofsDesk />);
    expect(await screen.findByRole("button", { name: "Sign in again" })).toBeTruthy();
  });

  it.each([
    ["part paid by hand", { handPaid: [{ amount: 2500, at: "2026-11-05T20:00:00Z", how: "zelle", ref: "h1" }] }, "$25 unpaid"],
    ["nothing paid", {}, "$50 unpaid"],
    ["paid", { handPaid: [{ amount: 5000, at: "2026-11-05T20:00:00Z", how: "zelle", ref: "h1" }] }, null],
  ])("archiving a gallery asks once more while money is owed: %s", async (_name, paid, words) => {
    const frames = ["f1", "f2", "f3"].map((id) => ({ id, file: `${id}.jpg`, w: 100, h: 150 }));
    const p = { token: "tk1", name: "Ana portraits", email: "ana@example.com", included: 1, price: 25, days: 14, createdAt: "2026-11-01T20:00:00Z",
      sentAt: "2026-11-02T20:00:00Z", submittedAt: "2026-11-03T20:00:00Z", frames, selects: ["f1", "f2", "f3"], notes: {}, views: 1, url: "https://x.test/proof/tk1", ...paid };
    vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(JSON.stringify(String(u).includes("/list") ? { proofs: [p] } : { proof: p, ...p }))));
    const asked: string[] = [];
    vi.stubGlobal("confirm", (q: string) => (asked.push(q), asked.length === 1));
    render(<ProofsDesk />);
    fireEvent.click((await screen.findAllByText("Ana portraits"))[0]);
    fireEvent.click(await screen.findByRole("button", { name: /^Archive/ }));
    expect(asked[0]).toContain("Archive");
    if (words) expect(asked[1]).toContain(words);
    else expect(asked).toHaveLength(1);
  });
});
