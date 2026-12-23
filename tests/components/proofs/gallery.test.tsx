import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ProofGallery } from "@/components/proofs/gallery";
import { crc32 } from "@/lib/proofs/zip";
import type { PublicProof } from "@/lib/proofs/proof-model";

const proof = (over: Partial<PublicProof> = {}): PublicProof => ({
  frames: [
    { id: "a", w: 1200, h: 1800 },
    { id: "b", w: 1800, h: 1200 },
  ],
  selects: [],
  subhead: null,
  ordered: false,
  labels: false,
  included: 10,
  price: 25,
  balance: 0,
  closesAt: null,
  submitted: false,
  paid: 0,
  paidPending: false,
  submittedAt: null,
  mailed: false,
  ...over,
});

const fetchMock = vi.fn(async () => new Response(JSON.stringify({ picks: [] }), { status: 200 }));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockClear();
});

describe("ProofGallery", () => {
  // The grid wall gate is the default since #884; these cover the plain gate, kept behind ?proofwall=0.
  // The nine changes are the default since 2026-12-23; these cover the gallery from before, kept behind ?gallerynine=0.
  beforeEach(() => history.replaceState(null, "", "/?proofwall=0&gallerynine=0"));
  afterEach(() => {
    sessionStorage.clear();
    history.replaceState(null, "", "/");
  });

  it("opens on the email gate", () => {
    render(<ProofGallery token="t1" initial={proof()} />);
    expect(screen.getByRole("heading", { name: "Pick your proofs." })).toBeTruthy();
    expect(screen.getByText("Proofs · 2 frames")).toBeTruthy();
  });

  it("asks for a name first", () => {
    render(<ProofGallery token="t1" initial={proof()} />);
    fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "a@b.co" } });
    fireEvent.submit(screen.getByRole("button", { name: "Open proofs" }).closest("form")!);
    expect(screen.getByRole("alert").textContent).toBe("Add your name.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses an address that is not an email", () => {
    render(<ProofGallery token="t1" initial={proof()} />);
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Maya" } });
    fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "nope" } });
    fireEvent.submit(screen.getByRole("button", { name: "Open proofs" }).closest("form")!);
    expect(screen.getByRole("alert").textContent).toMatch(/does not look right/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a name and email log the open with the name, greet by first name, and keep nothing on the device", async () => {
    render(<ProofGallery token="t1" initial={proof()} />);
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: " Maya  Ross " } });
    fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "a@b.co" } });
    fireEvent.submit(screen.getByRole("button", { name: "Open proofs" }).closest("form")!);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/proof/t1/track", expect.objectContaining({ method: "POST" })));
    expect(JSON.parse((fetchMock.mock.calls as unknown as [string, RequestInit][])[0][1].body as string)).toMatchObject({
      kind: "open",
      email: "a@b.co",
      name: "Maya Ross",
    });
    expect(await screen.findByRole("heading", { name: "Hi Maya, pick your proofs below." })).toBeTruthy();
    expect(localStorage.getItem("proof-email")).toBeNull();
  });

  it("a tap on the photo opens it, the ring picks it, and frames run in shot order", async () => {
    render(
      <ProofGallery
        token="t1"
        initial={proof({
          frames: [
            { id: "a", w: 1, h: 1, t: 200 },
            { id: "b", w: 1, h: 1, t: 100 },
          ],
        })}
      />,
    );
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Maya" } });
    fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "a@b.co" } });
    fireEvent.submit(screen.getByRole("button", { name: "Open proofs" }).closest("form")!);
    // "b" was shot first, so it is frame 1
    const ring = await screen.findByRole("button", { name: "Select frame 1" });
    fireEvent.click(ring);
    expect(ring.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open frame 1" }));
    expect(screen.getByRole("dialog", { name: "Frame 1" }).querySelector("img")!.getAttribute("src")).toBe("/proof/t1/f/b");
    expect(screen.getByRole("button", { name: "Selected ✓" })).toBeTruthy();
  });

  it("a saved address from an older build does not skip the gate", () => {
    localStorage.setItem("proof-email", "a@b.co");
    render(<ProofGallery token="t1" initial={proof()} />);
    expect(screen.getByRole("button", { name: "Open proofs" })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(localStorage.getItem("proof-email")).toBeNull();
  });

  it("a sent gallery shows the walkthrough", () => {
    render(<ProofGallery token="t1" initial={proof({ submitted: true, selects: ["a"] })} />);
    expect(screen.getByRole("heading", { name: "Selects are in." })).toBeTruthy();
    expect(screen.getByRole("button", { name: /View your 1 select/ })).toBeTruthy();
  });

  it("the wall gate, the default, asks for a name as well as the email", () => {
    history.replaceState(null, "", "/");
    // reduced motion: the wall lies flat and nothing animates under jsdom
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    try {
      render(<ProofGallery token="t1" initial={proof()} />);
      fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "sam@email.com" } });
      fireEvent.click(screen.getByRole("button", { name: "Open proofs" }));
      expect(screen.getByRole("alert").textContent).toBe("Add your name.");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("dates the send from the record and claims the inbox copy only when it went out", () => {
    const { unmount } = render(
      <ProofGallery token="t1" initial={proof({ submitted: true, selects: ["a"], submittedAt: "2026-11-03T20:00:00Z", mailed: false })} />,
    );
    expect(screen.getByText(/Sent · Nov 3/)).toBeTruthy();
    expect(screen.queryByText(/in your inbox/)).toBeNull();
    unmount();
    render(
      <ProofGallery token="t1" initial={proof({ submitted: true, selects: ["a"], submittedAt: "2026-11-03T20:00:00Z", mailed: true })} />,
    );
    expect(screen.getByText(/A copy is in your inbox/)).toBeTruthy();
  });
});

describe("ProofGallery with ?gallerynine=1", () => {
  const three = {
    included: 2,
    frames: [
      { id: "a", w: 2, h: 3, t: 100 },
      { id: "b", w: 2, h: 3, t: 200 },
      { id: "c", w: 3, h: 2, t: 9000 },
    ],
  };
  const enter = async (over: Partial<PublicProof> = {}) => {
    render(<ProofGallery token="t1" initial={proof({ ...three, ...over })} />);
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Maya" } });
    fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "a@b.co" } });
    fireEvent.submit(screen.getByRole("button", { name: "Open proofs" }).closest("form")!);
    await screen.findByRole("button", { name: "Pick frame 1" });
  };
  const pick = (i: number) => fireEvent.click(screen.getByRole("button", { name: `Pick frame ${i}` }));

  beforeEach(() => history.replaceState(null, "", "/?proofwall=0&gallerynine=1"));
  afterEach(() => {
    sessionStorage.clear();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ picks: [] }), { status: 200 }));
    history.replaceState(null, "", "/");
  });

  it("counts what is left, then what an extra costs, and heads each look", async () => {
    await enter();
    expect(screen.getByText(/\$25 each after 2/)).toBeTruthy();
    expect(document.querySelector(".proof-meta")!.textContent).toBe("2 left");
    pick(1);
    pick(2);
    expect(document.querySelector(".proof-meta")!.textContent).toBe("All 2 picked");
    pick(3);
    expect(document.querySelector(".proof-meta")!.textContent).toBe("1 extra, $25");
    expect(screen.getAllByRole("navigation", { name: /^Look \d of 2/ })).toHaveLength(2);
    expect(screen.getByText("2 frames · 2 picked")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Selects first" })).toBeNull();
  });

  it("welcomes a client back with their picks, and takes them to the frame they stopped at", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ picks: ["b"] }), { status: 200 }));
    localStorage.setItem(`proof-at:t1:${crc32(new TextEncoder().encode("a@b.co")).toString(16)}`, "c");
    await enter();
    expect(screen.getByRole("heading", { name: "Welcome back, Maya. 1 picked, 1 left." })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Go to where you stopped, frame 003" })).toBeTruthy();
  });

  it("a pick taken out in Selects can go back, until they leave", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ picks: ["a", "b"] }), { status: 200 }));
    await enter();
    fireEvent.click(screen.getByRole("button", { name: /^Selects/ }));
    pick(1);
    expect(screen.getByRole("heading", { name: "1 picked, 1 left." })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put frame 1 back" }));
    expect(screen.getByRole("heading", { name: "All 2 picked." })).toBeTruthy();
    pick(1);
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    fireEvent.click(screen.getByRole("button", { name: /^Selects/ }));
    expect(screen.queryByRole("button", { name: "Put frame 1 back" })).toBeNull();
  });

  it("the review says what is still included before it locks, and sends the same picks as before", async () => {
    await enter();
    pick(1);
    fireEvent.click(screen.getByRole("button", { name: "Review 1 pick" }));
    expect(screen.getByText("You still have 1 included. Your picks lock when you send.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pick 1 more" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Review 1 pick" }));
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ done: true, paid: 0 }), { status: 200 }));
    fireEvent.click(screen.getByRole("button", { name: "Send 1" }));
    expect(await screen.findByRole("heading", { name: "Selects are in." })).toBeTruthy();
    const send = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([u]) => u.endsWith("/send"))!;
    expect(JSON.parse(send[1].body as string)).toEqual({ email: "a@b.co", selects: ["a"], method: "bank" });
  });

  it("sends an undo made while the pick was still on its way", async () => {
    await enter();
    const answers: (() => void)[] = [];
    const bodies = () =>
      (fetchMock.mock.calls as unknown as [string, RequestInit][])
        .filter(([, r]) => r.method === "PATCH")
        .map(([, r]) => JSON.parse(r.body as string).selects);
    fetchMock.mockImplementation(() => new Promise((done) => answers.push(() => done(new Response("{}", { status: 200 })))));
    pick(1);
    await waitFor(() => expect(bodies()).toEqual([["a"]]), { timeout: 2000 });
    pick(1);
    await waitFor(() => expect(bodies()).toEqual([["a"], []]), { timeout: 2000 });
    answers.forEach((a) => a());
    await waitFor(() => expect(screen.getByText("Saved")).toBeTruthy());
  });

  it("extras go to payment, with no free Send button", async () => {
    await enter();
    [1, 2, 3].forEach(pick);
    fireEvent.click(screen.getByRole("button", { name: "Review 3 picks" }));
    expect(screen.getByText("1 extra at $25")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Pay by bank/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Send/ })).toBeNull();
  });

  it("is on for everyone, with nothing in the address", () => {
    history.replaceState(null, "", "/?proofwall=0");
    render(<ProofGallery token="t1" initial={proof()} />);
    expect(document.querySelector("[data-nine]")).toBeTruthy();
  });

  it("?gallerynine=0 shows the gallery from before", () => {
    history.replaceState(null, "", "/?proofwall=0&gallerynine=0");
    render(<ProofGallery token="t1" initial={proof()} />);
    expect(document.querySelector("[data-nine]")).toBeNull();
  });
});
