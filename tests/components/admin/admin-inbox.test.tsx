import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { AdminInbox, unreadCount } from "@/components/admin/admin-inbox";
import { References } from "@/components/desk/references";
import type { Enquiry } from "@/lib/leads/enquiry";

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const rows = [
  { key: "m1", id: "1", at: new Date().toISOString(), type: "portraits", name: "Ana", email: "a@x.com", read: false },
  { key: "m2", id: "2", at: new Date().toISOString(), type: "booking", name: "Bo", email: "b@x.com", read: true, detail: "Portraits" },
];
const answer = (body: unknown, ok: boolean | number = true) => {
  const f = vi.fn(async () => new Response(JSON.stringify(body), { status: ok === true ? 200 : ok === false ? 401 : ok }));
  vi.stubGlobal("fetch", f);
  return f;
};

describe("unreadCount", () => {
  it("is null when the route refuses (nothing kept and no Access sign-in)", async () => {
    answer({ error: "Not authorized." }, false);
    expect(await unreadCount()).toBeNull();
  });

  it("counts unread rows", async () => {
    answer({ rows });
    expect(await unreadCount()).toBe(1);
  });
});

describe("AdminInbox", () => {
  it("shows sign-in again when the route refuses, with no key box", async () => {
    answer({ error: "Not authorized." }, false);
    render(<AdminInbox />);
    expect(screen.getByRole("heading", { name: /Inquiries/ })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Sign in again" })).toBeTruthy();
    expect(screen.queryByPlaceholderText("INBOX_KEY")).toBeNull();
  });

  it("opens on the Access sign-in alone, lists rows, and keeps nothing in the browser", async () => {
    const f = answer({ rows });
    const onUnread = vi.fn();
    render(<AdminInbox onUnread={onUnread} />);
    expect(await screen.findByText("Ana")).toBeTruthy();
    expect(screen.getByText(/2 total · 1 unread/)).toBeTruthy();
    await waitFor(() => expect(onUnread).toHaveBeenCalledWith(1));
    expect(window.localStorage.length).toBe(0);
    const headers = (f.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>;
    expect(Object.keys(headers)).toEqual(["content-type"]);
  });

  it("shows the server error", async () => {
    answer({ error: "Inbox is down" }, 500);
    render(<AdminInbox />);
    expect(await screen.findByText("Inbox is down")).toBeTruthy();
  });
});

describe("References", () => {
  it("renders nothing with no files or picks", () => {
    vi.stubGlobal("fetch", vi.fn());
    const { container } = render(<References msgKey="m1" enquiry={{} as Enquiry} />);
    expect(container.innerHTML).toBe("");
  });

  it("links his own picked frames", () => {
    vi.stubGlobal("fetch", vi.fn());
    render(<References msgKey="m1" enquiry={{ picks: ["/work/x/01.jpg"] } as unknown as Enquiry} />);
    expect(screen.getByText("Picked from my work")).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe("/work/x/01.jpg");
  });
});
