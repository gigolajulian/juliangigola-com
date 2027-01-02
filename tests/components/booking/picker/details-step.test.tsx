import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/components/splash/jg-load", () => ({
  JgLoad: ({ done, onDone }: { done: boolean; onDone: () => void }) => {
    React.useEffect(() => void (done && onDone()), [done, onDone]);
    return null;
  },
}));
vi.mock("@/components/booking/deposit-step", async (orig) => ({
  ...(await orig<typeof import("@/components/booking/deposit-step")>()),
  DepositStep: ({ rows }: { rows: [string, string][] }) => <div data-testid="deposit">{rows.map((r) => r.join(": ")).join(" | ")}</div>,
}));
vi.mock("@/components/reference-picks", () => ({ ReferencePicks: () => null }));

import { usePicker, type CardCtx, type Props } from "@/components/booking/picker/use-picker";
import { BookSteps, useStepsLayout } from "@/components/booking/picker/steps";
import { JgLoad } from "@/components/splash/jg-load";
import { clock, fromIso, LIGHTS_NOTE, PHONE_BAD, STUDIO_NOTE, type StepsSkin } from "@/components/booking/picker/parts";
import { SETUP_NOTE, TRAVEL_NOTE } from "@/lib/booking/travel";
import { forgetAllTimes } from "@/components/booking/picker/use-slots";
import { ADDED, DEPOSITS, EXTRAS, half, PRICES, TEST_ADDED, TEST_PHOTOS, TEST_TOGETHER, TOGETHER, TRAVEL } from "@/tests/prices";

/* The details step's two silent stops (site audit, 2026-12-27): a wrong phone says so at its own field, and a place outside
   the studio says what travel costs before the deposit. */

const answer = {
  title: "Session",
  length: 60,
  where: true,
  slots: { "2026-11-19": ["2026-11-19T11:00:00-08:00", "2026-11-19T12:00:00-08:00"] },
};

function Card(props: Props) {
  const c = usePicker(props);
  const steps = useStepsLayout(c);
  if (c.state === "fallback") return <>{props.fallback}</>;
  if (!c.days || !c.pick || c.held)
    return (
      <p role="status">
        Loading
        <JgLoad done={c.state === "ready" && !!c.days} onDone={c.unhold} />
      </p>
    );
  const [t, ap] = clock(c.pick.min);
  const [until] = clock(c.pick.min + c.length);
  const ctx: CardCtx = { ...c, pick: c.pick, days: c.days, t, ap, until, date: fromIso(c.pick.date), sum: "" };
  return <BookSteps c={{ ...ctx, skin: props.skin! }} l={steps} />;
}
const skin: StepsSkin = {
  name: "Portraits",
  from: 650,
  shell: ({ head, body, bar }) => (
    <section>
      <h1>{head}</h1>
      {body}
      <footer>{bar}</footer>
    </section>
  ),
};

async function openDetails(path = "julian/portraits") {
  const ui = render(<Card path={path} title="Pick a time" fallback={null} skin={skin} />);
  fireEvent.click(await screen.findByRole("button", { name: "11:00 AM" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your details");
  return ui;
}
/** Beside the photos (`wall`), on a day where 12 PM has no room for 30 more minutes. */
async function openWall(at: string) {
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).startsWith("/api/slots") ? Response.json({ ...answer, tight: ["2026-11-19T12:00:00-08:00"] }) : Response.json({ ok: true }),
  );
  const g = { ...skin, wall: true };
  render(<Card path="julian/portraits" title="Pick a time" fallback={null} skin={g} />);
  fireEvent.click(await screen.findByRole("button", { name: at }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}
const type = (label: RegExp, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 18, 12));
  vi.stubEnv("NEXT_PUBLIC_STRIPE_PK", "pk_test_x");
  forgetAllTimes();
  history.replaceState(null, "");
  const mm = window.matchMedia;
  vi.spyOn(window, "matchMedia").mockImplementation((q) => ({ ...mm(q), matches: q.includes("prefers-reduced-motion") }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => (url.startsWith("/api/slots") ? Response.json(answer) : Response.json({ ok: true }))),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const go = () => fireEvent.click(screen.getByRole("button", { name: /^Continue to/ }));
const fill = () => {
  type(/^Name/, "Ana Lee");
  type(/^Email/, "ana@example.com");
};

describe("the extras", () => {
  const total = () => document.querySelector(".bx-total output")!.textContent;
  it("add to the total as they are picked, with no photos among them", async () => {
    await openWall("11:00 AM");
    expect(total()).toBe("$650");
    expect(screen.queryByText(/extra retouched photo/i)).toBeNull();
    const time = screen.getByRole("button", { name: "30 more minutes, a third look" });
    fireEvent.click(time);
    expect(time.getAttribute("aria-pressed")).toBe("true");
    expect(total()).toBe(`$${650 + EXTRAS.time}`);
    fireEvent.click(time);
    expect(total()).toBe("$650");
  });

  it("offer the backdrop at the client's place only, off again with another place, and the deposit with it", async () => {
    await openWall("11:00 AM");
    const row = () => screen.queryByRole("button", { name: "Studio backdrop on location" });
    const at = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    const bar = document.querySelector("footer")!.textContent;
    expect(row()).toBeNull();
    at("Outdoor");
    expect(row()).toBeNull();
    expect(screen.queryByText(/backdrop/i)).toBeNull();
    at("Your location");
    expect(row()!.closest(".bx-row")!.textContent).toContain(`$${EXTRAS.backdrop}, needs a large room or rented studio`);
    fireEvent.click(row()!);
    expect(total()).toBe(`$${650 + EXTRAS.backdrop}`);
    expect(document.querySelector("footer")!.textContent).toBe(`Continue $${half(PRICES.portraits + EXTRAS.backdrop)} deposit`);
    at("Outdoor");
    expect(total()).toBe("$650");
    expect(document.querySelector("footer")!.textContent).toBe(bar);
    expect(screen.queryByText(/^Half holds the date/)).toBeNull();
    at("Your location");
    expect(row()!.getAttribute("aria-pressed")).toBe("false");
    expect(total()).toBe("$650");
  });

  it("leave the half hour out where the next one is taken", async () => {
    await openWall("12:00 PM");
    expect(screen.queryByRole("button", { name: /30 more minutes/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Photos in 48 hours" })).toBeTruthy();
  });
});

describe("Portraits with digitals", () => {
  const digitals = { ...skin, name: "Studio digitals", from: PRICES.digitals, wall: true, turnaround: "2 business days" };
  const TOTAL = TOGETHER;
  const open = async (at: string, tight = ["2026-11-19T12:00:00-08:00"]) => {
    vi.mocked(fetch).mockImplementation(async (url) =>
      String(url).startsWith("/api/slots") ? Response.json({ ...answer, length: 45, tight }) : Response.json({ ok: true }),
    );
    render(<Card path="julian/digitals" title="Pick a time" fallback={null} skin={digitals} />);
    fireEvent.click(await screen.findByRole("button", { name: at }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  };
  const add = () => screen.getByRole("button", { name: "Portraits, same visit" });
  const bar = () => document.querySelector("footer")!.textContent;
  const halfLine = `Half holds the date. The other $${TOTAL / 2} is due after the shoot.`;

  it("raises the deposit to half when picked, and puts it back", async () => {
    await open("11:00 AM");
    expect(bar()).toBe(`Continue $${DEPOSITS.digitals} deposit`);
    const row = add().closest(".bx-row")!;
    expect(row.querySelector("del")!.textContent).toBe(`$${PRICES.portraits}`);
    expect(row.querySelector(".sr-only")!.textContent).toBe(`$${ADDED} with digitals, $${PRICES.portraits} on its own. `);
    expect(row.textContent).toContain("90 more minutes, two looks, 15 retouched photos");
    fireEvent.click(add());
    expect(document.querySelector(".bx-total output")!.textContent).toBe(`$${TOTAL}`);
    expect(bar()).toBe(`Continue $${TOTAL / 2} deposit`);
    expect(screen.getByText(halfLine)).toBeTruthy();
    fireEvent.click(add());
    expect(bar()).toBe(`Continue $${DEPOSITS.digitals} deposit`);
    expect(screen.queryByText(halfLine)).toBeNull();
  });

  it("is not offered at a time with room for the digitals alone", async () => {
    await open("12:00 PM");
    expect(screen.queryByRole("button", { name: "Portraits, same visit" })).toBeNull();
  });

  it("opens already on from Book both, with only the times that have room", async () => {
    history.replaceState(null, "", "?add=editorial");
    await open("11:00 AM");
    expect(add().getAttribute("aria-pressed")).toBe("true");
    expect(bar()).toBe(`Continue $${TOTAL / 2} deposit`);
    history.replaceState(null, "", location.pathname);
  });

  it("leaves out a time without room while it is on", async () => {
    history.replaceState(null, "", "?add=editorial");
    vi.mocked(fetch).mockImplementation(async () => Response.json({ ...answer, length: 45, tight: ["2026-11-19T12:00:00-08:00"] }));
    render(<Card path="julian/digitals" title="Pick a time" fallback={null} skin={digitals} />);
    expect(await screen.findByRole("button", { name: "11:00 AM" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "12:00 PM" })).toBeNull();
    history.replaceState(null, "", location.pathname);
  });
});

describe("A model test with digitals", () => {
  const digitals = { ...skin, name: "Studio digitals", from: PRICES.digitals, wall: true, turnaround: "2 business days" };
  const open = async (at: string) => {
    vi.mocked(fetch).mockImplementation(async (url) =>
      String(url).startsWith("/api/slots")
        ? Response.json({ ...answer, length: 45, tight: ["2026-11-19T12:00:00-08:00"] })
        : Response.json({ ok: true }),
    );
    render(<Card path="julian/digitals" title="Pick a time" fallback={null} skin={digitals} />);
    fireEvent.click(await screen.findByRole("button", { name: at }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  };
  const test = () => screen.getByRole("button", { name: "Model test, same visit" });
  const portraits = () => screen.getByRole("button", { name: "Portraits, same visit" });
  const bar = () => document.querySelector("footer")!.textContent;

  it("adds the model test at the pair price, with a deposit of half", async () => {
    await open("11:00 AM");
    const row = test().closest(".bx-row")!;
    expect(row.querySelector("del")!.textContent).toBe(`$${PRICES["model-test"]}`);
    expect(row.querySelector(".sr-only")!.textContent).toBe(`$${TEST_ADDED} with digitals, $${PRICES["model-test"]} on its own. `);
    expect(row.textContent).toContain(`One more hour, one styled look, ${TEST_PHOTOS} retouched photos`);
    fireEvent.click(test());
    expect(document.querySelector(".bx-total output")!.textContent).toBe(`$${TEST_TOGETHER}`);
    expect(bar()).toBe(`Continue $${TEST_TOGETHER / 2} deposit`);
    expect(screen.getByText(`Half holds the date. The other $${TEST_TOGETHER / 2} is due after the shoot.`)).toBeTruthy();
  });

  it("takes the portraits off when the model test goes on, and the other way", async () => {
    await open("11:00 AM");
    fireEvent.click(portraits());
    fireEvent.click(test());
    expect(test().getAttribute("aria-pressed")).toBe("true");
    expect(portraits().getAttribute("aria-pressed")).toBe("false");
    expect(bar()).toBe(`Continue $${TEST_TOGETHER / 2} deposit`);
    fireEvent.click(portraits());
    expect(test().getAttribute("aria-pressed")).toBe("false");
    expect(bar()).toBe(`Continue $${TOGETHER / 2} deposit`);
  });

  it("opens already on from ?add=modeltest", async () => {
    history.replaceState(null, "", "?add=modeltest");
    await open("11:00 AM");
    expect(test().getAttribute("aria-pressed")).toBe("true");
    expect(bar()).toBe(`Continue $${TEST_TOGETHER / 2} deposit`);
    history.replaceState(null, "", location.pathname);
  });
});

describe("Book both with no room for both", () => {
  it.each([[undefined], [[...new Set(Object.values(answer.slots).flat())] as string[]]])("says the portraits are left out (%#)", async (tight) => {
    history.replaceState(null, "", "?add=editorial");
    vi.mocked(fetch).mockImplementation(async () => Response.json({ ...answer, length: 45, tight }));
    document.documentElement.dataset.daypick = "";
    render(<Card path="julian/digitals" title="Pick a time" fallback={null} skin={{ ...skin, name: "Studio digitals", wall: true }} />);
    expect(await screen.findByText(/No open time fits the portraits too\. This books digitals alone\./)).toBeTruthy();
    delete document.documentElement.dataset.daypick;
    history.replaceState(null, "", location.pathname);
  });
});

describe("the details step", () => {
  it("puts a wrong phone's error on the phone, with the focus, and goes on once it is fixed or empty", async () => {
    await openDetails();
    fill();
    type(/^Phone/, "555-01");
    go();
    const phone = screen.getByLabelText(/^Phone/);
    expect(document.activeElement).toBe(phone);
    expect(phone.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(phone.getAttribute("aria-describedby")!)!.textContent).toBe(PHONE_BAD);
    expect(screen.queryByTestId("deposit")).toBeNull();
    type(/^Phone/, "");
    expect(screen.queryByText(PHONE_BAD)).toBeNull();
    go();
    expect(await screen.findByTestId("deposit")).toBeTruthy();
  });

  it("says nothing on leaving the field: the page would move under the next tap", async () => {
    await openDetails();
    type(/^Phone/, "555-01");
    fireEvent.blur(screen.getByLabelText(/^Phone/));
    expect(screen.queryByText(PHONE_BAD)).toBeNull();
  });

  it("says what travel costs for a place outside the studio, and on its bill", async () => {
    await openDetails();
    fill();
    expect(screen.queryByText(/Travel from downtown/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Your location" }));
    const place = screen.getByLabelText(/^Where\?/);
    expect(document.getElementById(place.getAttribute("aria-describedby")!)!.textContent).toBe(
      `${LIGHTS_NOTE} ${TRAVEL_NOTE}Up to ${TRAVEL.free} miles IncludedUp to ${TRAVEL.nearMiles} miles, like Palo Alto or Fremont $${TRAVEL.near}Up to ${TRAVEL.farMiles} miles, like San Francisco or Oakland $${TRAVEL.far}${SETUP_NOTE}`,
    );
    expect(screen.queryByText(STUDIO_NOTE)).toBeNull();
    type(/^Where\?/, "Palo Alto");
    go();
    expect((await screen.findByTestId("deposit")).textContent).toContain(
      `Travel past ${TRAVEL.free} miles: Adds $${TRAVEL.near} or $${TRAVEL.far}`,
    );
  });

  it("says the studio is at my home before the deposit, and nothing of travel", async () => {
    await openDetails();
    expect(screen.getByText(STUDIO_NOTE)).toBeTruthy();
    fill();
    go();
    expect((await screen.findByTestId("deposit")).textContent).not.toContain("Travel");
  });
});
