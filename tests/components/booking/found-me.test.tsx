import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FoundMe } from "@/components/booking/found-me";

const chip = (name: string) => screen.getByRole("button", { name });
const on = (name: string) => chip(name).getAttribute("aria-pressed") === "true";
let ok = true;
const calls = () => vi.mocked(fetch).mock.calls.map(([u, o]) => [u, JSON.parse(String(o?.body))]);
beforeEach(() => {
  ok = true;
  vi.stubGlobal("fetch", vi.fn(async () => (ok ? Response.json({ ok: true }) : Response.json({ error: "x" }, { status: 502 }))));
});
afterEach(() => vi.unstubAllGlobals());

describe("How did you find me?", () => {
  it("saves a tap at once, says thanks, and a second tap takes it back", async () => {
    render(<FoundMe id="AbCdEfGh12345678" />);
    fireEvent.click(chip("A friend"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Thanks. That helps me."));
    expect(on("A friend")).toBe(true);
    fireEvent.click(chip("A friend"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(""));
    await waitFor(() => expect(on("A friend")).toBe(false));
    expect(calls()).toEqual([
      ["/api/booking/AbCdEfGh12345678/found", { found: "A friend or referral" }],
      ["/api/booking/AbCdEfGh12345678/found", { found: "" }],
    ]);
  });

  it("saves the last of two quick taps", async () => {
    render(<FoundMe id="AbCdEfGh12345678" />);
    fireEvent.click(chip("Google"));
    fireEvent.click(chip("Instagram"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Thanks. That helps me."));
    expect(on("Instagram")).toBe(true);
    expect(calls().map(([, b]) => b.found)).toEqual(["Google", "Instagram"]);
  });

  it("does not claim a tap that did not save", async () => {
    ok = false;
    render(<FoundMe id="AbCdEfGh12345678" />);
    fireEvent.click(chip("Google"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("That did not save. Tap it again."));
    expect(on("Google")).toBe(false);
  });
});
