import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Waitlist, waitsFor } from "@/components/booking/waitlist";

type Call = [string, RequestInit | undefined];
const answer = (r: () => Response | Promise<Response>) => vi.stubGlobal("fetch", vi.fn(async () => r()));
const calls = () => (fetch as unknown as { mock: { calls: Call[] } }).mock.calls;
const send = (email = "ana@example.com") => {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.click(screen.getByRole("button", { name: "Notify me" }));
};

afterEach(() => vi.unstubAllGlobals());

describe("Waitlist (review A2)", () => {
  it("takes the five paid sessions only, never a call or a mini", () => {
    expect(["portraits", "headshots", "graduation", "digitals", "model-test"].every(waitsFor)).toBe(true);
    expect(waitsFor("call")).toBe(false);
    expect(waitsFor("valentines-minis-2027")).toBe(false);
  });

  it("sends the address, the session and the month, then confirms", async () => {
    answer(() => Response.json({ ok: true }));
    render(<Waitlist slug="portraits" month="2026-12" />);
    send(" ana@example.com ");
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Thanks. I’ll email you once when a time opens.");
    const [url, init] = calls()[0];
    expect(url).toBe("/api/waitlist");
    expect(JSON.parse(String(init?.body))).toEqual({ email: "ana@example.com", slug: "portraits", month: "2026-12" });
  });

  it("sends no month when it has none", async () => {
    answer(() => Response.json({ ok: true }));
    render(<Waitlist slug="headshots" />);
    send();
    await screen.findByRole("status");
    expect(JSON.parse(String(calls()[0][1]?.body))).toEqual({ email: "ana@example.com", slug: "headshots" });
  });

  it("checks the address before sending", () => {
    answer(() => Response.json({ ok: true }));
    render(<Waitlist slug="portraits" />);
    send("ana@");
    expect(screen.getByRole("alert").textContent).toBe("That email does not look right");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows the route's own line on a 400", async () => {
    answer(() => Response.json({ error: "Pick a month from now on." }, { status: 400 }));
    render(<Waitlist slug="portraits" month="2026-12" />);
    send();
    expect((await screen.findByRole("alert")).textContent).toBe("Pick a month from now on.");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says too many tries on a 429", async () => {
    answer(() => Response.json({ error: "Rate limited." }, { status: 429 }));
    render(<Waitlist slug="portraits" />);
    send();
    expect((await screen.findByRole("alert")).textContent).toBe("Too many tries. Wait a minute.");
  });

  it.each([
    ["a 502", () => new Response("", { status: 502 })],
    ["a 404", () => new Response("", { status: 404 })],
    ["a network error", () => Promise.reject(new Error("offline"))],
  ])("fails quietly on %s: no promise, no error, and Notify me works again", async (_, res) => {
    answer(res);
    render(<Waitlist slug="portraits" />);
    send();
    await waitFor(() => expect(calls()).toHaveLength(1));
    await waitFor(() => expect((screen.getByRole("button", { name: "Notify me" }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
