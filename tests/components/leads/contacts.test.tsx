import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LeadsDesk } from "@/components/leads/desk";
import { ContactsDesk } from "@/components/leads/contacts";
import type { Contact } from "@/lib/leads/reply/contacts";

afterEach(() => vi.unstubAllGlobals());

const T = Date.now();
const mk = (o: Partial<Contact>): Contact => ({
  person: "p",
  role: "model",
  roleBy: "you",
  first: T - 90 * 864e5,
  last: T - 2 * 864e5,
  mail: 3,
  lastIn: true,
  hidden: false,
  lead: null,
  name: "Someone",
  email: "someone@x.com",
  links: [],
  city: "",
  what: "",
  notes: "",
  tags: [],
  ...o,
});
const people = [
  mk({ person: "a", name: "Maya Reyes", role: "model", city: "San Francisco", links: ["@maya.mov"], lead: "lead-a" }),
  mk({ person: "b", name: "Jun Park", role: "mua", roleBy: "ai", city: "Oakland", links: ["junpark.studio"], last: T - 9 * 864e5 }),
  mk({ person: "c", name: "Ghost Person", role: "model", city: "Oakland", hidden: true }),
];

function Harness({ list = people }: { list?: Contact[] }) {
  const [cs, set] = React.useState<Contact[] | null>(list);
  return (
    <ContactsDesk contacts={cs!} setContacts={set} size="wide" open={() => undefined} />
  );
}

describe("ContactsDesk", () => {
  it("leaves hidden people out, filters by role chip, city and search", () => {
    render(<Harness />);
    expect(screen.getAllByText("Maya Reyes").length).toBeGreaterThan(0);
    expect(screen.queryByText("Ghost Person")).toBeNull();
    // role chip
    fireEvent.click(screen.getByRole("button", { name: "Hair and makeup 1" }));
    expect(screen.queryAllByText("Maya Reyes")).toHaveLength(0);
    expect(screen.getAllByText("Jun Park").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Everyone 2" }));
    // search
    fireEvent.change(screen.getByRole("textbox", { name: "Search contacts" }), { target: { value: "junpark" } });
    expect(screen.queryAllByText("Maya Reyes")).toHaveLength(0);
    fireEvent.change(screen.getByRole("textbox", { name: "Search contacts" }), { target: { value: "nobody" } });
    expect(screen.getByText("No one fits. Try another role or city.")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Search contacts" }), { target: { value: "" } });
    // hidden toggle
    fireEvent.click(screen.getByRole("button", { name: "Show hidden" }));
    expect(screen.getAllByText("Ghost Person").length).toBeGreaterThan(0);
  });

  it("filters by city", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("combobox", { name: "City" }));
    fireEvent.click(screen.getByRole("option", { name: "Oakland" }));
    expect(screen.queryAllByText("Maya Reyes")).toHaveLength(0);
    expect(screen.getAllByText("Jun Park").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Everyone 1" })).toBeTruthy();
  });

  it("posts {person, role} from the role select and swaps in the returned row", async () => {
    const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve(Response.json({ contact: { ...people[0], ...JSON.parse(String(init?.body)), roleBy: "you" } })),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<Harness />);
    fireEvent.click(screen.getByRole("combobox", { name: "Role" }));
    fireEvent.click(screen.getByRole("option", { name: "Stylist" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe("/api/leads/contacts");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]!.body))).toEqual({ person: "a", role: "stylist" });
    expect(await screen.findByRole("button", { name: "Stylist 1" })).toBeTruthy();
  });

  it("says so when a save fails", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ error: "Down." }, { status: 500 }))));
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(await screen.findByText(/Down/)).toBeTruthy();
  });
});

describe("Contacts tab", () => {
  const desk = (contactsStatus: number) => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          url.startsWith("/api/leads/contacts")
            ? contactsStatus === 200
              ? Response.json({ contacts: people })
              : Response.json({ error: "Off." }, { status: contactsStatus })
            : url.includes("templates")
              ? Response.json({ templates: [] })
              : url === "/api/leads"
                ? Response.json({ leads: [] })
                : Response.json({ error: "No." }, { status: 404 }),
        ),
      ),
    );
    render(<LeadsDesk />);
  };

  it("shows when the contacts load", async () => {
    desk(200);
    fireEvent.click((await screen.findAllByText("Leads"))[0]);
    expect(await screen.findByRole("radio", { name: "Contacts" })).toBeTruthy();
  });

  it("hides on 404", async () => {
    desk(404);
    fireEvent.click((await screen.findAllByText("Leads"))[0]);
    await screen.findByRole("heading", { level: 1, name: "Leads" });
    expect(screen.queryByRole("radio", { name: "Contacts" })).toBeNull();
  });
});
