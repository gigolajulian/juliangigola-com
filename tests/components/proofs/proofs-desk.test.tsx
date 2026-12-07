import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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
});
