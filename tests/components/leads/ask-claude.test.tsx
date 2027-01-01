import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AskClaude } from "@/components/leads/ask-claude";
import type { Answer } from "@/lib/leads/ask";

/* The lead page's Ask Claude with the route faked: `posts` holds every request the page made. */

const DRAFT: Answer = {
  step: "Send a short nudge on the quote.",
  why: "Three days with no reply.",
  move: "reply",
  draft: { subject: "Re: Portraits on the 10th", text: "Hi Maya,\n\nChecking in on the quote.\n\nBest," },
  saw: ["4 messages", "Quote Q-114, sent", "No deposit yet"],
};
let posts: { url: string; body: Record<string, unknown> }[];
const route = (answer: Answer | { error: string; status: number }) =>
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    posts.push({ url, body });
    if (url === "/api/leads/draft") return Response.json({ draft: { id: "d1" } }, { status: 201 });
    return "error" in answer ? Response.json({ error: answer.error }, { status: answer.status }) : Response.json({ answer });
  });
afterEach(() => vi.unstubAllGlobals());

const page = (o: Partial<Parameters<typeof AskClaude>[0]> = {}) => {
  const p = { id: "lead1", to: "maya@example.com", replyTo: "m-in", onWait: vi.fn(), onPaper: vi.fn(), onSaved: vi.fn(), ...o };
  render(<AskClaude {...p} />);
  return p;
};

describe("Ask Claude", () => {
  it("asks for this lead, shows the step and what it read, and saves the draft as Claude's, in their thread", async () => {
    posts = [];
    route(DRAFT);
    const p = page();
    fireEvent.click(screen.getByRole("button", { name: "Ask Claude" }));
    expect(await screen.findByText(DRAFT.step)).toBeTruthy();
    expect(posts[0]).toEqual({ url: "/api/leads/ask", body: { id: "lead1" } });
    expect(screen.getByRole("list", { name: "What Claude read" }).textContent).toContain("No deposit yet");
    fireEvent.change(screen.getByRole("textbox", { name: "Draft reply" }), { target: { value: "Hi Maya,\n\nEdited.\n\nBest," } });
    fireEvent.click(screen.getByRole("button", { name: "Save to Gmail drafts" }));
    await screen.findByText(/In Gmail drafts/);
    expect(posts[1]).toEqual({
      url: "/api/leads/draft",
      body: { to: "maya@example.com", subject: DRAFT.draft!.subject, text: "Hi Maya,\n\nEdited.\n\nBest,", replyTo: "m-in", by: "claude" },
    });
    expect(p.onSaved).toHaveBeenCalledOnce();
  });

  it("after a save, Ask again and save update the same Gmail draft", async () => {
    posts = [];
    route(DRAFT);
    page();
    fireEvent.click(screen.getByRole("button", { name: "Ask Claude" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save to Gmail drafts" }));
    await screen.findByText(/In Gmail drafts/);
    fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save to Gmail drafts" }));
    await screen.findByText(/In Gmail drafts/);
    expect(posts.filter((p) => p.url === "/api/leads/draft").map((p) => p.body.id)).toEqual([undefined, "d1"]);
  });

  it("keeps the draft and says why when the save fails", async () => {
    posts = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      posts.push({ url, body: JSON.parse(String(init.body)) });
      return url === "/api/leads/draft" ? Response.json({ error: "Gmail is not connected." }, { status: 502 }) : Response.json({ answer: DRAFT });
    });
    page();
    fireEvent.click(screen.getByRole("button", { name: "Ask Claude" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save to Gmail drafts" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Gmail is not connected.");
    expect(screen.getByText(DRAFT.why)).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Draft reply" }) as HTMLTextAreaElement).value).toBe(DRAFT.draft!.text);
  });

  it("offers no save without an address that takes mail", async () => {
    posts = [];
    route(DRAFT);
    page({ to: null });
    fireEvent.click(screen.getByRole("button", { name: "Ask Claude" }));
    await screen.findByText(DRAFT.step);
    expect(screen.queryByRole("button", { name: "Save to Gmail drafts" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Draft reply" })).toBeNull();
  });

  it("turns a wait into Back on that day", async () => {
    posts = [];
    route({ step: "Wait until Friday.", why: "", move: "wait", until: "2027-01-08", saw: [] });
    const p = page();
    fireEvent.click(screen.getByRole("button", { name: "Ask Claude" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back on Jan 8" }));
    expect(p.onWait).toHaveBeenCalledWith("2027-01-08");
  });

  it("says what went wrong, and tries again", async () => {
    posts = [];
    route({ error: "Ask Claude is not set up yet.", status: 503 });
    page();
    fireEvent.click(screen.getByRole("button", { name: "Ask Claude" }));
    expect(await screen.findByText("Ask Claude is not set up yet.")).toBeTruthy();
    route(DRAFT);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(DRAFT.step)).toBeTruthy());
  });
});
